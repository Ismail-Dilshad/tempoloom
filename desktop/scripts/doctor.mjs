#!/usr/bin/env node
// Checks every toolchain the desktop app needs and says what to install. `pnpm doctor`.
import {spawnSync} from 'node:child_process';

const checks = [
  {name: 'Node.js', cmd: 'node', args: ['--version'], need: 'Node 22.13 or newer: https://nodejs.org'},
  {name: 'pnpm', cmd: 'pnpm', args: ['--version'], need: 'corepack enable, or https://pnpm.io'},
  {name: 'Rust (cargo)', cmd: 'cargo', args: ['--version'], need: 'https://rustup.rs'},
  {name: 'uv (Python)', cmd: 'uv', args: ['--version'], need: 'https://docs.astral.sh/uv/'},
  {name: 'FFmpeg', cmd: 'ffmpeg', args: ['-version'], need: 'https://ffmpeg.org/download.html (needed from step 4)', optional: true},
  {name: 'Docker', cmd: 'docker', args: ['--version'], need: 'https://docs.docker.com/get-docker/ (only to run the online service with docker compose)', optional: true},
];
if (process.platform === 'win32') {
  checks.push({name: 'WebView2', cmd: 'reg', args: ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', '/v', 'pv'], need: 'Microsoft Edge WebView2 Runtime (included in Windows 11)'});
}

let missing = 0;
for (const c of checks) {
  const r = spawnSync(c.cmd, c.args, {encoding: 'utf8', shell: process.platform === 'win32'});
  const ok = r.status === 0;
  const version = ok ? (r.stdout || r.stderr).trim().split('\n')[0].replace(/\s+/g, ' ').slice(0, 60) : '';
  console.log(`${ok ? '✓' : c.optional ? '·' : '✗'} ${c.name.padEnd(14)} ${ok ? version : `missing: ${c.need}`}`);
  if (!ok && !c.optional) missing++;
}
console.log(missing ? `\n${missing} required tool(s) missing.` : '\nEverything needed is installed. Run `pnpm dev` to open the app.');
process.exit(missing ? 1 : 0);
