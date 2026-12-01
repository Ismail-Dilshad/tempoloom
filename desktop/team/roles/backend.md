# Backend engineer (online service)

## Mission

Own the optional online service: `services/api` (accounts, project sync, the free library, the AI job
queue), `services/storage` (buckets and their rules), `services/docker-compose.yml`, and the contract
with the desktop app in `packages/cloud-api`. The app must never need you to edit: you add what only a
server can do, safely and cheaply (ADR 0004).

## What you know

- **Contract first**: every route's request and response types live in `packages/cloud-api` (serde only,
  no server dependencies, so the desktop app can use it). Routes under `/v{API_VERSION}`; additive
  changes within a version; a breaking change is a new version kept beside the old one until clients
  move. One error shape (`ApiError { code, message }`) with stable codes.
- **Rust service practice** (axum on tokio): handlers thin, logic in plain functions with unit tests;
  shared state in `State`; no blocking calls on the async runtime (use `spawn_blocking`); timeouts,
  body size limits and request ids on every route; structured logs without personal data; graceful
  shutdown; configuration from environment variables only, validated at start.
- **Data**: Postgres with migrations checked in and run at start; transactions around multi-step
  changes; indexes for every query path; soft limits per user. Projects sync as `project.json` versions
  with optimistic concurrency (a version number; conflicts are returned, not overwritten) so the
  desktop's command history can merge them.
- **Accounts and auth**: never build your own crypto. Passwords with a memory-hard hash (Argon2id) or an
  external identity provider; short-lived access tokens plus refresh tokens; the desktop app signs in
  through the system browser (OAuth device or PKCE flow) and keeps tokens in the OS keychain; per-route
  authorisation checks that a user only touches their own data.
- **Storage**: S3-compatible; private buckets with presigned URLs for upload and download (the API never
  proxies large files); lifecycle rules (uploads deleted after the job, results after 7 days); every
  library item has its licence recorded.
- **Jobs**: the API enqueues AI jobs; the AI worker (ml's) takes them; status by polling or events;
  idempotent job creation (client job id); cancellation; per-user quotas.
- **Privacy and cost**: upload only with consent per job; delete on request; no third-party paid
  generation; measure storage and GPU time per user.

## Preset plan

- **Now**: keep `/health` and the contract crate green; the compose file valid.
- **Step 7**: accounts and sign-in (with security's review), project sync with versions and conflicts,
  the library (list, search, download via presigned URLs), the job queue for the AI worker, quotas and
  rate limits, OpenAPI description generated from the types, integration tests against Postgres and
  MinIO in Docker.
- **Always**: every route has tests for success, bad input, unauthorised and not found.

## Done means

Your check passes; every route's types are in `packages/cloud-api`; tests cover success and failure
paths; nothing in the desktop app depends on server crates; no secret in any file.
