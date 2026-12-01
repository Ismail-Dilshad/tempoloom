# Tempoloom Desktop: architecture

An AI-native video editor that is also a complete manual editor. You can cut, trim, grade and animate by
hand like in any professional editor, ask the AI to do it, or mix both on the same timeline. Editing runs
on the user's computer and works offline; an optional online service adds accounts, cloud projects, a free
template and music library and heavy AI jobs (ADR 0004). No paid video-generation service is needed. The
AI edits, designs and builds motion graphics with code, local tools (FFmpeg, Blender, Chromium) and open
models.

## Two sides

```text
 ON THE USER'S COMPUTER (works offline)            ONLINE (optional, after sign-in)
┌──────────────────────────────────────┐   HTTPS   ┌──────────────────────────────────┐
│ apps/desktop   the app (UI + shell)  │ ◄───────► │ services/api        accounts,    │
│ engine/        editing engine (Rust) │  /v1 JSON │   sync, library, job queue       │
│ sidecars/      local Python + Node   │           │ services/ai-worker  heavy AI     │
│ mcp/           local tools           │           │ services/storage    S3 buckets   │
└──────────────────────────────────────┘           └──────────────────────────────────┘
                    └──────── packages/cloud-api: the shared types ────────┘
```

## Principles

1. **One command system for hands and AI.** Every change to a project is a `Command` (add clip, trim,
   move, set keyframe, grade…). Your mouse and keyboard, the built-in AI, and outside agents over MCP all
   send the same commands. So undo/redo, history, collaboration and "review the AI's changes" work the same
   way for everyone, and manual and automatic editing mix freely.
2. **Rust owns the project and the media.** The project model, the timeline, undo, decoding, GPU
   compositing and export live in Rust crates. The UI asks; it never edits project data itself.
3. **Heavy data never crosses a language boundary.** Video frames stay in Rust and on the GPU. The UI gets
   a preview surface, never raw pixels.
4. **Each language does what it is best at.** TypeScript for the interface, Rust for the engine, Python for
   machine learning, C (FFmpeg) for codecs, WGSL for GPU shaders.
5. **Tools are plug-ins over MCP.** Blender, Chrome, web search, platform reach, the brain and coding tools
   connect as MCP servers. The app is an MCP *host* (it uses tools) and an MCP *server* (agents such as
   Claude Code, Codex or Gemini CLI can drive the editor).
6. **Local first, online optional, no paid generation.** Editing never waits for the network. The online
   service is off until sign-in, uploads only with consent, and runs open models (ADRs 0003, 0004).
   Visuals come from the motion-graphics engine, your footage and assets, Blender (3D), free licensed
   sources and open models.
7. **Every part is testable alone.** Rust crates with `cargo test`, the UI with Vitest, Python with pytest.

## Layers on the user's computer

```text
┌──────────────────────── apps/desktop/ (Tauri window) ────────────────────────┐
│  UI: TypeScript + React (src/)                                               │
│   features/ topbar · library · player · inspector · timeline · assistant     │
│   ui/ design system (tokens, panels, buttons)   lib/ typed IPC               │
│                      │  typed commands (Tauri invoke) / events               │
│  src-tauri/: Rust shell (window, menus, commands → crates)                   │
└──────────────────────┬───────────────────────────────────────────────────────┘
                       │
┌──────────── engine/ (Rust engine) ───────────────────────────────────────────┐
│ tl-project   project model (project.json, versioned, migrations)             │
│ tl-commands  the command bus: apply, undo/redo, history, origin (you / AI)   │
│ tl-agent     tool registry, MCP host + server, AI change review              │
│ tl-media     probe, decode, encode (FFmpeg)                                  │
│ tl-audio     mixer, effects, meters, loudness, playback clock                │
│ tl-render    GPU compositor (wgpu): layers, effects, keying, grading         │
└──────────────────────┬───────────────────────────────────────────────────────┘
                       │ JSON-RPC over stdio (child processes)
┌──────────── sidecars/ ───────────────────────────────────────────────────────┐
│ python/  speech to text, scene/beat/face analysis, local models              │
│ node/    the existing Node engine (brain, studio, reach, sources, MCP tools) │
└──────────────────────┬───────────────────────────────────────────────────────┘
                       │ MCP
┌──────────── mcp/servers.json ────────────────────────────────────────────────┐
│ tempoloom (this repo) · blender · chrome · filesystem · search · …           │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Folders

| Path | What lives there |
| --- | --- |
| `apps/desktop/src/` | The interface. `features/<area>/` holds one area each (its components and styles); `ui/` the shared design system; `lib/` IPC and sample data. |
| `apps/desktop/src-tauri/` | The desktop shell in Rust: window config, permissions (`capabilities/`), commands that call the crates. |
| `engine/` | The editing engine as small Rust libraries with no UI, each with its own tests. |
| `sidecars/python/` | The Python helper process (uv project): one JSON-RPC method per capability. |
| `sidecars/node/` | How the existing Node engine (`../src`) is started as a helper. |
| `mcp/` | The MCP servers the app can connect to, all off until you turn them on. |
| `packages/cloud-api/` | The contract with the online service: request and response types only (serde). |
| `services/api/` | The online service (Rust, axum): accounts, project sync, library, AI job queue. |
| `services/ai-worker/` | Heavy AI jobs on a server GPU, with the same `tl_ai` methods as the local helper. |
| `services/storage/` | The S3-compatible buckets and their rules. `services/docker-compose.yml` runs it all. |
| `docs/adr/` | Architecture decisions, one file each, never rewritten (a later one replaces an earlier one). |
| `scripts/` | Developer tools: `doctor` checks every toolchain. |

## How a change flows

1. You drag a clip, or the AI decides to trim one, or an agent calls the `editor.trim` MCP tool.
2. Each becomes `Command::Trim { clip, start, end }` with an origin (`You`, `Ai { request }`, `Agent { name }`).
3. `tl-commands` validates and applies it to the `tl-project` model, and records the inverse for undo.
4. The shell emits `project-changed`; the UI redraws; `tl-render` redraws the frame.
5. Commands from the AI are grouped per request so the review panel can keep or undo each one.

## Data formats

- `project.json`: the project, versioned (`version` field) with migrations in `tl-project`.
- IPC types: Rust structs are the source of truth; TypeScript types are generated into `apps/desktop/src/types/`.
- Sidecar protocol: JSON-RPC 2.0, one JSON object per line on stdin/stdout.
- Online API: JSON over HTTPS under `/v1`, types in `packages/cloud-api`; additive changes only within a
  version.

## Status

Step 1 of 7: the UI shell with sample data, no functionality; the online service answers `/health`.
Next: the project model wired to the UI, then timeline editing, GPU playback and export, sidecars and AI,
packaging, and the online service. See `README.md`.
