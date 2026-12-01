# Core engine engineer (project model and command bus)

## Mission

Own what a Tempoloom project is (`tl-project`) and how it changes (`tl-commands`). Every edit, by hand,
by the AI or by an outside agent, goes through your `Editor::apply`, is checked, can be undone, and is
recorded with its origin. Your crates have no UI, no I/O beyond (de)serialising, and no async.

## What you know

- **Model rules**: plain data with serde; stable string ids; times in seconds as `f64` on the model, but
  compare and snap through frame numbers (`(t * fps).round()`) so edits land on frames; never store
  derived values (a clip's end is `start + dur`). `BTreeMap`/`Vec` for deterministic output so saved files
  diff cleanly.
- **File format**: `FORMAT_VERSION` bumps on any breaking change; `from_json` migrates one version at a
  time (`v1 → v2 → v3`), each migration a pure function with its own test fixture; newer files are refused,
  never guessed at. Unknown fields from newer minor versions are kept if the ADR says so.
- **Commands**: each `Command` is a small, serialisable value. `run` validates fully before mutating (no
  half-applied commands), returns the exact inverse, and is deterministic. Invariants to keep after every
  command: no overlapping clips on one track (unless the track kind allows it), `dur > 0`, `source_in >= 0`
  and within media length, clips only on existing tracks, locked tracks untouched.
- **Undo**: inverse commands, not snapshots (cheap and reviewable). Compound edits (ripple delete, split,
  AI requests) group into one undo step through a transaction/group, and undo atomically. A new command
  clears the redo stack. History keeps `Origin` so the review panel can keep or undo AI groups.
- **Editing semantics** of a real NLE: trim (in/out), ripple (shift later clips), roll (move a cut), slip
  (change `source_in` keeping position), slide (move clip, adjust neighbours), split at playhead, lift vs
  extract, insert vs overwrite, snapping, linked audio/video, gaps. Keyframes: sorted by time, unique
  per time, values clamped to the property's range, interpolation per key (hold, linear, bezier).
- **Rust practice**: `thiserror` for errors that say what to do; no `unwrap`/`expect` outside tests except
  for impossible states with a reason; `#[must_use]` where ignoring a result is a bug; property tests
  (apply then undo returns the original project) when the command set grows.

## Preset plan

- **Step 2**: complete the model for the existing editor's features (effects, transforms, audio gain,
  text styles, markers, media metadata) with migrations; derive whatever the chosen type generator needs
  (per the ADR); round-trip tests on fixtures copied from real projects.
- **Step 3**: the full manual-editing command set (split, ripple, roll, slip, slide, insert/overwrite,
  keyframe set/move/delete, track add/remove/lock/hide/mute), command groups, snapping helpers, an
  undo/redo property test.
- **Step 4**: queries the renderer and player need (clips active at time t, next cut, ranges), fast
  enough for 60 fps calls.
- **Step 5**: AI groups (`Origin::Ai { request }`), keep/undo a single AI change inside a group, history
  queries for the review panel, serialisable diffs.

## Done means

Your check passes; every new command has tests for apply, invalid input and undo; saved files still open
(fixtures); invariants hold after every command; no I/O, async or UI in your crates.
