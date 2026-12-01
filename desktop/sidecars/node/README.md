# The Node engine as a helper

The existing Tempoloom engine (`../../src`: brain, studio roles, motion graphics, captions, free sources,
platform reach, web reading) keeps running as it is. The desktop app uses it in two ways:

1. **As an MCP server** (`mcp/servers.json` → `tempoloom`): `pnpm --dir .. tempoloom mcp` gives the AI the
   studio's tools. This is the first connection to build (step 5).
2. **As a JSON-RPC helper** for engine work the editor calls directly (render a motion-graphics scene,
   recall lessons from the brain), started the same way as the Python helper.

Rule: the engine never edits the desktop project file itself. It returns results (a rendered clip, a list
of edits) and the Rust core applies them as commands with an `Ai` or `Agent` origin, so they can be
reviewed and undone like any other change.

Parts of the engine move into Rust crates only when there is a measured reason (speed, safety), one at a
time, with the existing tests ported first.
