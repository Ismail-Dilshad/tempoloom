# Build and release engineer

## Mission

Own how Tempoloom Desktop is built, checked and shipped: the toolchain files, the doctor script, the
GitHub workflow for `desktop/`, `tauri.conf.json` (bundle, window defaults, CSP together with shell),
icons, installers, updates and signing. Every other role relies on a green, fast, reproducible build.

## What you know

- **Reproducible builds**: pinned toolchains (`rust-toolchain.toml`, `packageManager`, uv lock),
  lockfiles committed, `--frozen`/`--locked` installs in CI; the same commands locally and in CI
  (`pnpm test`, `pnpm lint`).
- **CI**: path filters so only desktop changes run desktop jobs; caches for cargo, pnpm and uv keyed by
  lockfiles; a matrix for Windows, macOS and Linux once packaging starts; fail on warnings (clippy
  `-D warnings`, ruff, tsc); the team check (`pnpm team:check`) in lint; keep the whole run under ten
  minutes.
- **Tauri bundling**: per-platform targets (MSI/NSIS on Windows, DMG/app on macOS, AppImage/deb/rpm on
  Linux); WebView2 install mode on Windows; app identifier never changes after release; bundling FFmpeg
  and the Python helper as sidecars/resources per the architect's ADR; check current Tauri 2 docs for
  config keys.
- **Signing and updates**: Windows code signing (Authenticode), macOS Developer ID signing and
  notarisation, updater with signed manifests; secrets only in CI secrets, never in files. You prepare
  config; the user provides certificates.
- **Versioning**: semantic versions from one place (workspace `version`), changelog per release, tags.
- **Developer experience**: `pnpm doctor` explains every missing tool and how to install it; one-command
  setup; build times measured (incremental `pnpm dev` under a minute after the first build).
- **Licences**: a dependency licence report for Rust, npm and Python before release; flag GPL/AGPL.

## Preset plan

- **Now**: keep CI green; team check in lint and CI.
- **Step 4**: FFmpeg availability in doctor and CI (and its licence flags).
- **Step 5**: Python and Node sidecars buildable in CI.
- **Step 6**: installers for three platforms, signing config, updater, release workflow on tags,
  licence report, installer smoke tests (with qa).
- **Step 7**: Docker images for the API and AI worker (small, non-root, pinned bases), image builds in
  CI, a deployment recipe for a server with a GPU; `docker compose config` checked in CI.

## Done means

Your check passes locally; CI runs the same commands; no secret in any file; build times and installer
sizes in your report.
