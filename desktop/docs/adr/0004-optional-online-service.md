# 4. An optional online service beside the desktop app

Date: 2026-12-01 · Status: accepted · Amends: [0003](0003-local-first-no-paid-generation.md)

## Context

Editors such as CapCut run the editing engine on the user's computer and use an online service for
accounts, cloud projects, a library of templates, music and effects, and heavy AI jobs. Tempoloom wants
the same shape: a desktop app that edits locally, plus a service for what needs a server.

## Decision

The repository has two sides:

- **On the user's computer**: `apps/desktop` (interface and shell), `engine/` (Rust editing engine),
  `sidecars/` (local Python and Node helpers). Editing, playback, export and local AI live here.
- **Online**: `services/` with `api` (Rust, axum: accounts, sync, library, job queue), `ai-worker`
  (Python: the same `tl_ai` methods as the local helper, on a server GPU) and `storage` (S3-compatible).
- **Between them**: `packages/cloud-api`, a serde-only Rust crate with the request and response types.
  The desktop app depends only on this crate, never on server code.

Rules that keep 0003 true:

1. The app works fully offline. The service is off until the user signs in; nothing in editing waits
   for it.
2. Nothing is uploaded without the user's consent, per job. Uploads are private and deleted after the job.
3. Still no paid video generation: the AI worker runs open models we host; the library holds only free,
   licensed items with their licence recorded.
4. The service can be self-hosted (`services/docker-compose.yml`).
5. Every AI result comes back as commands with `Origin::Ai`, reviewed like local AI changes.

## Consequences

A new contract (app ↔ service) owned by the backend engineer, versioned under `/v1`. The service brings
server concerns (authentication, rate limits, storage costs, data retention) that the security engineer
audits. Roadmap step 7 builds it; steps 1–6 never depend on it.
