# Tempoloom Desktop

The desktop version of Tempoloom: an AI-native video editor that is also a full manual editor. Edit by hand,
ask the AI, or mix both on one timeline. The AI works with MCP tools (the Tempoloom engine and brain,
Blender, Chrome, web reading, files, Git) and never needs a paid video-generation service.

> **Status: step 1 of 6.** The interface is drawn with sample data and does nothing yet. The engine crates,
> the Python helper and the MCP catalog are set up and tested. See [ARCHITECTURE.md](ARCHITECTURE.md).

## Start

You need Node 22.13+, pnpm, Rust (rustup) and uv. On Windows, the WebView2 runtime (part of Windows 11) and
the Visual Studio C++ build tools. FFmpeg is needed from step 4.

```bash
cd desktop
pnpm doctor              # checks every tool
pnpm install
pnpm dev                 # opens the desktop app (first build of the Rust shell takes a few minutes)
pnpm dev:web             # the interface alone in a browser, for design work (http://localhost:1420)
```

## Check

```bash
pnpm test                # interface (Vitest), engine (cargo test), Python helper (pytest)
pnpm lint                # TypeScript types, clippy (warnings are errors), ruff
pnpm format              # rustfmt and ruff format
pnpm build               # an installer for this system
```

## Layout

```text
desktop/
├── ARCHITECTURE.md          how the parts fit, and the rules they follow
├── docs/adr/                decisions (stack, one command bus, local first)
├── app/                     the desktop app
│   ├── src/                 interface: React + TypeScript
│   │   ├── app/             window layout
│   │   ├── features/        topbar · library · player · inspector · timeline · assistant · statusbar
│   │   ├── ui/              design system: tokens, base styles, shared components
│   │   ├── lib/             typed bridge to Rust (ipc.ts), sample data
│   │   ├── types/           the project model in TypeScript (generated from Rust from step 2)
│   │   └── test/            interface tests
│   └── src-tauri/           Rust shell: window, permissions (capabilities/), commands, icons
├── crates/                  the engine, one Rust library per job
│   ├── tl-project/          project model and project.json
│   ├── tl-commands/         the command bus: changes by you, the AI or agents; undo, redo, history
│   ├── tl-agent/            MCP servers the AI can use; the editor's own tools for agents
│   ├── tl-media/            probe, decode, encode (FFmpeg, step 4)
│   ├── tl-audio/            mixer, effects, loudness, playback clock (step 4)
│   └── tl-render/           GPU compositor (wgpu, step 4)
├── sidecars/
│   ├── python/              speech, analysis, local models (uv, JSON-RPC on stdio)
│   └── engine/              how the existing Node engine is used
├── mcp/servers.json         the tool servers the AI can connect to (all off by default, all free)
├── team/                    the development team: one agent per job, file ownership, preset plans
└── scripts/                 doctor.mjs (toolchain check), team.mjs (agents and ownership)
```

## The team

The app is built by specialist agents run by a director. Each agent owns its own files and follows a
preset plan. See [team/README.md](team/README.md). After editing `team/`, run `pnpm team:sync`.

## The six steps

1. **Interface shell** with sample data. *(done)*
2. **Project model** wired to the interface: open, save, types generated from Rust.
3. **Manual editing** through the command bus: select, move, trim, split, keyframes, undo.
4. **Playback and export**: FFmpeg decoding on worker threads, wgpu compositor, encoder.
5. **AI and tools**: the assistant, MCP host and server, the Python and Node helpers, change review.
6. **Packaging**: installers, updates, signing.

Each step ends with something you can open and use, and its tests.
