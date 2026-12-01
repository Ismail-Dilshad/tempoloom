# The desktop team

Tempoloom Desktop is built by a small team of specialist agents, run by a director. Each agent has one
job, owns a fixed set of files, follows a preset plan and reports in a fixed form. None of them does
another's job: a change outside its files becomes a request to the director.

```text
                                 you
                                  │  requests
                              DIRECTOR  (the main session, skill: desktop-director)
   briefs ┌──────────────┬────────┴──────┬──────────────┬───────────────┐  reports
   researcher        core · media     shell · ui      qa · perf      build · docs
   architect         audio · render   ai · ml         security       reviewer
                     backend
   designer
```

| Agent | Job | Owns |
| --- | --- | --- |
| `desktop-architect` | designs contracts, writes ADRs, no code | `ARCHITECTURE.md`, `docs/` (ADRs) |
| `desktop-researcher` | libraries, licences, prior art, local models | `docs/research/` |
| `desktop-designer` | flows, layouts, states, shortcuts | `docs/design/` |
| `desktop-core` | project model and command bus | `engine/tl-project`, `engine/tl-commands` |
| `desktop-media` | FFmpeg: probe, decode, encode | `engine/tl-media` |
| `desktop-audio` | mixer, effects, loudness, playback clock | `engine/tl-audio` |
| `desktop-render` | wgpu compositor, shaders, colour | `engine/tl-render` |
| `desktop-shell` | Tauri shell and the IPC bridge | `apps/desktop/src-tauri`, `apps/desktop/src/types`, `apps/desktop/src/lib/ipc.ts` |
| `desktop-ui` | the interface | `apps/desktop/src` (features, ui, app), app config |
| `desktop-ai` | MCP host and server, AI review | `engine/tl-agent`, `mcp/`, `sidecars/node` |
| `desktop-ml` | models: local helper and online AI worker (Python) | `sidecars/python`, `services/ai-worker` |
| `desktop-backend` | the online service and its contract | `services/` (api, storage, compose), `packages/` |
| `desktop-qa` | cross-part tests | `engine/*/tests`, `apps/desktop/src/test`, `e2e/` |
| `desktop-perf` | benchmarks, profiling, budgets | `engine/*/benches`, `benches/`, `docs/performance/` |
| `desktop-security` | threat model, audits, security tests, fuzzing | `docs/security/`, `engine/*/tests/security_*.rs`, `fuzz/` |
| `desktop-build` | toolchain, CI, packaging | toolchain files, `tauri.conf.json`, icons, CI workflow |
| `desktop-docs` | user guide, shortcuts, tool guides, release notes | `docs/user/`, `CHANGELOG.md` |
| `desktop-reviewer` | independent review, read only | nothing |

## Files

| Path | What |
| --- | --- |
| `team.json` | roles, file ownership (last matching rule wins), contracts between roles |
| `roles/ROLE.md` | each role's mission, knowledge, preset plan by roadmap step, and definition of done |
| `PROTOCOL.md` | how every task runs and the report form (added to every agent) |
| `DIRECTOR.md` | the director's playbook (becomes the `desktop-director` skill) |
| `templates/brief.md` | the brief the director writes for each agent |

The agents themselves are generated into the repository's `.claude/agents/desktop-*.md` and the director
into `.claude/skills/desktop-director/`, so Claude Code finds them from the repository root.

## Commands (from `desktop/`)

```bash
pnpm team:sync                       # regenerate agents and the director skill after editing team/
pnpm team:check                      # generated files current, every file has an owner, roles complete
node scripts/team.mjs owner PATH     # who owns a file (path from the repository root)
node scripts/team.mjs lanes ROLE BASE  # fail if changes since BASE leave ROLE's files
```

## Using it

Start a new Claude Code session at the repository root (agents load when a session starts), then ask for
desktop work, for example "Do roadmap step 2". The director skill splits it into briefs and runs the
agents in order. You can also call one agent directly: "Use desktop-core to add a split command".
