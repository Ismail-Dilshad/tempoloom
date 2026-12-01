#!/usr/bin/env node
// The desktop team: generates the sub-agents from team/ and keeps every agent in its own lane.
//
//   node scripts/team.mjs sync                 write .claude/agents/desktop-*.md and the director skill
//   node scripts/team.mjs check                fail if generated files are stale or team/ is inconsistent
//   node scripts/team.mjs owner PATH...        who owns these files (paths from the repository root)
//   node scripts/team.mjs lanes ROLE [BASE]    fail if the changes since BASE (default HEAD) leave ROLE's files
//
// Sources: team/team.json (roles, file ownership, contracts), team/roles/ROLE.md (each role's knowledge and
// plan), team/PROTOCOL.md (how every task runs), team/DIRECTOR.md (the director's playbook).
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(desktop, '..');
const read = rel => fs.readFileSync(path.join(desktop, rel), 'utf8').replace(/\r\n/g, '\n');
const notice = 'Generated from desktop/team/ by `pnpm team:sync` (run in desktop/). Edit the source, not this file.';

export function loadTeam() {
  return JSON.parse(read('team/team.json'));
}

/** A glob (`*` within a folder, `**` across folders) as a regular expression. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

/** The owner of a repository path: the last matching rule wins (as in CODEOWNERS); null if none. */
export function ownerOf(file, team = loadTeam()) {
  const rel = file.replace(/\\/g, '/').replace(/^\.\//, '');
  let owner = null;
  for (const [glob, who] of team.owners) if (globToRegExp(glob).test(rel)) owner = who;
  return owner;
}

/** Files ROLE may change: its own, and shared lockfiles. */
export function outOfLane(role, files, team = loadTeam()) {
  return files.map(f => ({file: f, owner: ownerOf(f, team)})).filter(x => x.owner !== role && x.owner !== 'any');
}

const fm = (name, description, extra) =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\nmodel: inherit\n${extra}---\n\n<!-- ${notice} -->\n\n`;

function filesSection(role, team) {
  const mine = team.owners.filter(([, who]) => who === role.id).map(([g]) => '`' + g + '`');
  const others = [...new Set(team.owners.map(([, who]) => who))].filter(w => w !== role.id && w !== 'any');
  if (role.readOnly) {
    return `## Your files\n\nNone. You read everything and change nothing. Your output is your report.\n`;
  }
  return `## Your files\n\nYou may change only these (when several rules match a file, the last one in \`team/team.json\` decides):\n\n${mine.map(m => '- ' + m).join('\n')}\n\n` +
    `Lockfiles (\`Cargo.lock\`, \`pnpm-lock.yaml\`, \`uv.lock\`) may change only as the side effect of a dependency your brief allows.\n` +
    `Every other file belongs to another role (${others.join(', ')}). If your job needs a change there, stop and put it under **Requests** in your report: say which file, what change and why. Never make it yourself.\n` +
    `Before reporting, run \`node scripts/team.mjs lanes ${role.id} BASE\` from \`desktop/\` with the brief's base commit; it must pass.\n`;
}

function seamsSection(role, team) {
  const seams = team.seams.filter(s => s.producer === role.id || s.consumers.includes(role.id));
  if (!seams.length) return '';
  return `## Contracts you touch\n\n${seams.map(s => `- **${s.name}** (${s.producer === role.id ? 'you produce it' : 'made by ' + s.producer + ', you use it'}): ${s.rule}`).join('\n')}\n\n` +
    `Changing a contract you produce: say so first in your report under **Contract changes**, with every consumer named.\n`;
}

/** Every generated file: path from the repository root → content. */
export function render(team = loadTeam()) {
  const out = {};
  const protocol = read('team/PROTOCOL.md');
  for (const role of team.roles) {
    const body = read(`team/roles/${role.id}.md`).trim();
    const deny = role.readOnly ? 'disallowedTools: Agent, Edit, Write, NotebookEdit\n' : 'disallowedTools: Agent\n';
    out[`.claude/agents/desktop-${role.id}.md`] =
      fm(`desktop-${role.id}`, role.description, deny) +
      `${body}\n\n${filesSection(role, team)}\n${seamsSection(role, team)}\n${protocol.trim().replaceAll('ROLE', role.id).replaceAll('CHECK', role.check)}\n`;
  }
  const director = read('team/DIRECTOR.md').trim();
  const roster = team.roles.map(r => `| \`desktop-${r.id}\` | ${r.title} | \`${r.check}\` |`).join('\n');
  out['.claude/skills/desktop-director/SKILL.md'] =
    `---\nname: desktop-director\ndescription: ${JSON.stringify('Direct the Tempoloom Desktop development team: split a desktop-app request into briefs, give each to the one agent whose job it is, in the right order, then integrate and verify. Use for any work inside desktop/.')}\n---\n\n<!-- ${notice} -->\n\n` +
    director.replace('{{ROSTER}}', `| Agent | Job | Its check |\n| --- | --- | --- |\n${roster}`) + '\n';
  return out;
}

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'desktop', '.github/workflows/desktop.yml'], {cwd: repo, encoding: 'utf8'});
  return out.split('\n').filter(Boolean);
}

function changedFiles(base) {
  const diff = execFileSync('git', ['diff', '--name-only', base, '--', '.'], {cwd: repo, encoding: 'utf8'});
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {cwd: repo, encoding: 'utf8'});
  return [...new Set([...diff.split('\n'), ...untracked.split('\n')].filter(Boolean))];
}

/** Problems with team/ itself (empty when consistent). */
export function problems(team = loadTeam(), files = trackedFiles()) {
  const errs = [];
  const ids = team.roles.map(r => r.id);
  if (new Set(ids).size !== ids.length) errs.push('two roles share an id');
  for (const [glob, who] of team.owners) if (!ids.includes(who) && who !== 'director' && who !== 'any') errs.push(`owner rule ${glob} names unknown role ${who}`);
  for (const r of team.roles) {
    if (!fs.existsSync(path.join(desktop, `team/roles/${r.id}.md`))) { errs.push(`team/roles/${r.id}.md is missing`); continue; }
    const body = read(`team/roles/${r.id}.md`);
    for (const h of ['## Mission', '## What you know', '## Preset plan', '## Done means']) if (!body.includes(h)) errs.push(`team/roles/${r.id}.md has no "${h}" section`);
    if (!r.readOnly && !team.owners.some(([, who]) => who === r.id)) errs.push(`role ${r.id} owns no files`);
    if (r.description.length < 60) errs.push(`role ${r.id} needs a fuller description`);
  }
  for (const s of team.seams) for (const who of [s.producer, ...s.consumers]) if (!ids.includes(who)) errs.push(`contract "${s.name}" names unknown role ${who}`);
  for (const f of files) if (!ownerOf(f, team)) errs.push(`${f} has no owner`);
  for (const [file, want] of Object.entries(render(team))) {
    const abs = path.join(repo, file);
    const have = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : null;
    if (have !== want) errs.push(`${file} is stale (run pnpm team:sync)`);
  }
  return errs;
}

function main([cmd, ...args]) {
  const team = loadTeam();
  if (cmd === 'sync') {
    for (const [file, want] of Object.entries(render(team))) {
      const abs = path.join(repo, file);
      const have = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : null;
      if (have === want) continue;
      fs.mkdirSync(path.dirname(abs), {recursive: true});
      fs.writeFileSync(abs, want);
      console.log('Updated ' + file);
    }
    return 0;
  }
  if (cmd === 'check') {
    const errs = problems(team);
    for (const e of errs) console.error('✗ ' + e);
    if (!errs.length) console.log(`✓ team: ${team.roles.length} roles, every file has an owner, agents are current`);
    return errs.length ? 1 : 0;
  }
  if (cmd === 'owner') {
    for (const f of args) console.log(`${ownerOf(f, team) ?? '(nobody)'}\t${f}`);
    return 0;
  }
  if (cmd === 'lanes') {
    const [role, base = 'HEAD'] = args;
    if (!team.roles.some(r => r.id === role) && role !== 'director') { console.error(`unknown role: ${role}`); return 2; }
    if (role === 'director') { console.log('✓ the director may change any file'); return 0; }
    const bad = outOfLane(role, changedFiles(base), team);
    for (const b of bad) console.error(`✗ ${b.file} belongs to ${b.owner}`);
    if (!bad.length) console.log(`✓ every change since ${base} is in ${role}'s lane`);
    return bad.length ? 1 : 0;
  }
  console.error('usage: team.mjs sync | check | owner PATH... | lanes ROLE [BASE]');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
