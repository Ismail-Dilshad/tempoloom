# 1. Stack: Tauri, a Rust engine, a TypeScript interface, Python for machine learning

Date: 2026-12-01 · Status: accepted

## Context

Tempoloom is moving from a browser page to a desktop app with the same features and design and a better
architecture. The web editor's limits were measured: frames drawn with Canvas 2D on the main thread, and
costly copies between 2D and WebGL canvases. The app must also host many AI tools (MCP) and stay free of
paid generation services.

## Decision

- **Shell:** Tauri 2 (small installer, system web view, Rust core).
- **Engine:** Rust crates: project model, command bus, agent tools, media (FFmpeg), compositor (wgpu).
- **Interface:** TypeScript + React + Vite, feature folders, a token-based design system.
- **Machine learning:** a Python helper process (uv), JSON-RPC over stdio.
- **Studio tools:** the existing Node engine as an MCP server and helper, moved to Rust only when measured.

## Alternatives

Electron (heavier, no gain in safety or speed for the engine), C++/Qt (fully native but slower to build
and less safe), Rust-native UI toolkits (younger, fewer widgets than the web).

## Consequences

Three main languages with clear boundaries; types generated from Rust for TypeScript; frames never cross
into the interface.
