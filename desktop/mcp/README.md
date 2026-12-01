# MCP servers

The app is an **MCP host**: it starts these servers (stdio) and gives their tools to the AI. It is also an
**MCP server** itself (step 5), so Claude Code, Codex or Gemini CLI can drive the editor with the tools in
`engine/tl-agent` (`editor_add_clip`, `editor_trim_clip`, …).

`servers.json` lists what the app can connect to. Rules:

- **Off by default.** The user turns each server on in the app's Tools panel; nothing starts on its own.
- **Free only.** Every server must work without a paid account (`"free": false` is refused by
  `tl-agent`). There is no paid video-generation service: visuals come from the motion-graphics engine,
  footage, Blender, free licensed sources and optional local models.
- **Check before enabling.** Each entry names a public server; confirm its source and version, and what it
  can access, before turning it on.

| Id | What it adds | Needs |
| --- | --- | --- |
| `tempoloom` | Brain, motion graphics, footage tools, captions, free sources, platform reach | this repository (`pnpm tempoloom mcp`) |
| `blender` | 3D scenes and renders | Blender with the blender-mcp add-on, uv |
| `chrome` | A real browser for research and references | Chrome, Node |
| `fetch` | Reading web pages | uv |
| `files` | Files in the workspace folder | Node |
| `git` | History for code the AI writes | uv, Git |

To add one: a new entry with `name`, `description`, `area` (editing, threed, browser, search, reach, brain,
coding, files), `command`, `args` and `"enabled": false`. `cargo test -p tl-agent` checks the file.
