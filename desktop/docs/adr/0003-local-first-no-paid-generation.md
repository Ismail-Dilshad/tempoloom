# 3. Local first, no paid video generation

Date: 2026-12-01 · Status: accepted

## Context

The goal is the most capable editor possible without paid services such as hosted video-generation models.

## Decision

Visuals come from: the motion-graphics engine (code), the user's footage and assets, Blender (3D, through
MCP), free licensed sources, and optional local models run by the Python helper. Every MCP server in
`mcp/servers.json` must be free (`tl-agent` refuses `"free": false`) and starts off until the user turns it
on. Hosted language models for the AI itself are a user choice in settings, not a requirement.

## Consequences

The app works offline for editing. New capabilities are added as local tools or free MCP servers.
