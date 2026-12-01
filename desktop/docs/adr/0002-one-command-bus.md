# 2. One command bus for manual and AI editing

Date: 2026-12-01 · Status: accepted

## Context

The editor must work fully by hand, fully by AI, or both mixed on one timeline. In the web editor the AI's
result replaced the whole timeline, and reviewing it needed a separate comparison of before and after.

## Decision

Every change is a `tl_commands::Command` applied by the `Editor`, with an `Origin`: `You`, `Ai { request }`
or `Agent { name }`. Manual tools, the built-in AI and MCP agents all call the same commands. The history
records the origin; undo and redo do not care who made a change.

## Consequences

- Undo, redo and history are one implementation.
- Reviewing the AI's work is reading the history for one request: keep, or undo those steps.
- MCP tools are thin: each maps to one command.
- Anything that cannot be expressed as a command cannot change a project, which keeps the model safe.
