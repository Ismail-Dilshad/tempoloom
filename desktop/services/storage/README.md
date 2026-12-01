# Storage

Files the online service keeps for signed-in users: synced projects, uploaded media for AI jobs, AI
results and the free template, music and effect library. It is S3-compatible object storage: MinIO
when you run the service yourself (`docker compose up`), any S3-compatible provider in production.

| Bucket | What | Kept |
| --- | --- | --- |
| `projects` | synced `project.json` files and their history | until the user deletes them |
| `uploads` | media the user chose to send for an AI job | deleted when the job ends (default 24 h) |
| `results` | AI job outputs (captions, masks, audio stems) | 7 days, or until downloaded |
| `library` | free, licensed templates, music, sounds, effects | always (public read) |

Rules: nothing is uploaded without the user's consent (ADR 0004); uploads are private to their owner;
every library item records its licence. Step 7 adds the buckets, lifecycle rules and signed URLs.
