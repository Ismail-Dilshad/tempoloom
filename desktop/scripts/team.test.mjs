// Tests for the team: ownership rules, lanes and the generated agents. Run: node --test scripts/
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {globToRegExp, loadTeam, outOfLane, ownerOf, problems, render} from './team.mjs';

const team = loadTeam();

test('globs match within and across folders', () => {
  assert.ok(globToRegExp('desktop/**').test('desktop/a/b/c.rs'));
  assert.ok(globToRegExp('desktop/apps/desktop/src/*').test('desktop/apps/desktop/src/main.tsx'));
  assert.ok(!globToRegExp('desktop/apps/desktop/src/*').test('desktop/apps/desktop/src/features/x.tsx'));
  assert.ok(globToRegExp('desktop/engine/*/tests/**').test('desktop/engine/tl-media/tests/seek.rs'));
});

test('the last matching rule decides the owner', () => {
  assert.equal(ownerOf('desktop/engine/tl-commands/src/lib.rs', team), 'core');
  assert.equal(ownerOf('desktop/engine/tl-commands/tests/undo.rs', team), 'qa');
  assert.equal(ownerOf('desktop/apps/desktop/src-tauri/src/commands.rs', team), 'shell');
  assert.equal(ownerOf('desktop/apps/desktop/src-tauri/tauri.conf.json', team), 'build');
  assert.equal(ownerOf('desktop/apps/desktop/src/lib/ipc.ts', team), 'shell');
  assert.equal(ownerOf('desktop/apps/desktop/src/features/timeline/Timeline.tsx', team), 'ui');
  assert.equal(ownerOf('desktop/sidecars/python/uv.lock', team), 'any');
  assert.equal(ownerOf('desktop/Cargo.toml', team), 'director');
  assert.equal(ownerOf('desktop/engine/tl-audio/src/lib.rs', team), 'audio');
  assert.equal(ownerOf('desktop/engine/tl-media/benches/seek.rs', team), 'perf');
  assert.equal(ownerOf('desktop/engine/tl-project/tests/security_paths.rs', team), 'security');
  assert.equal(ownerOf('desktop/docs/research/2026-12-01-ffmpeg.md', team), 'researcher');
  assert.equal(ownerOf('desktop/docs/design/timeline.md', team), 'designer');
  assert.equal(ownerOf('desktop/docs/adr/0004-x.md', team), 'architect');
  assert.equal(ownerOf('.github/workflows/desktop.yml', team), 'build');
  assert.equal(ownerOf('src/teach/ui/editor.js', team), null);
});

test('a change outside the role is caught, lockfiles are allowed', () => {
  const bad = outOfLane('ui', ['desktop/apps/desktop/src/features/player/Player.tsx', 'desktop/pnpm-lock.yaml', 'desktop/engine/tl-project/src/lib.rs'], team);
  assert.deepEqual(bad, [{file: 'desktop/engine/tl-project/src/lib.rs', owner: 'core'}]);
});

test('every role writes something except the reviewer, who may not edit', () => {
  const files = render(team);
  for (const r of team.roles) {
    const agent = files[`.claude/agents/desktop-${r.id}.md`];
    assert.match(agent, new RegExp(`^---\\nname: desktop-${r.id}\\n`));
    assert.match(agent, /## Report: /);
    assert.equal(/disallowedTools: .*Edit/.test(agent), r.readOnly, r.id);
  }
  assert.match(files['.claude/skills/desktop-director/SKILL.md'], /\| `desktop-core` \|/);
});

test('team/ is consistent and the generated files are current', () => {
  assert.deepEqual(problems(team), []);
});
