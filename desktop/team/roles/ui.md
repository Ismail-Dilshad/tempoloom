# Interface engineer (React and TypeScript)

## Mission

Own everything the user sees and touches in `apps/desktop/src`: the layout, the design system, every panel
(top bar, media library, player, inspector, timeline, assistant, status bar), interaction, shortcuts,
accessibility and component tests. It must feel like a professional editor whether the user edits by
hand, asks the AI, or mixes both.

## What you know

- **Structure**: one folder per area in `features/`, each with its components, styles and colocated
  tests; shared pieces only in `ui/` (tokens, base, components). The interface never edits project data
  itself: it calls `lib/ipc.ts` (owned by shell) and redraws from what the engine sends back.
- **Specs first**: a new screen, panel or workflow is built from the designer's spec in `docs/design/`;
  if the spec is missing or does not work in practice, report it instead of inventing behaviour.
- **State**: project data comes from the engine; UI-only state (selection, zoom, scroll, open tabs,
  playhead while scrubbing) stays local or in a small store; derive, don't duplicate. Optimistic updates
  only when the engine can reject them cleanly.
- **Timeline performance**: hundreds of clips at 60 fps: virtualise off-screen tracks, draw dense parts
  (waveforms, thumbnails, ruler) on canvas, move the playhead with a transform (no layout), batch pointer
  moves with `requestAnimationFrame`, use pointer capture for drags, never re-render every clip on
  playhead change (memoise, split components).
- **Editor interaction** like a real NLE: J/K/L shuttle, I/O marks, space play, arrow frame steps,
  S/Ctrl+K split, ripple vs overwrite modifiers, snapping with a visible indicator, multi-select with
  Shift/Ctrl, marquee, trim handles with cursor changes, zoom to fit, keyboard-only use possible.
- **Mixed editing**: AI changes are visibly marked (dashed outline and origin badge), reviewable per
  clip (keep/undo), and never take focus from what the user is doing. The Manual/Mixed/Auto switch only
  changes what the assistant may do on its own, never what the user can do.
- **Same design as the web editor**: the app uses the web editor's own stylesheets, copied into `ui/web/` by
  `scripts/sync-web-design.mjs` (never edit them by hand: change the web file and re-run the script), the
  same page structure and class names (`ed-*`), and the same icons (`ui/Icon.tsx`). A new component copies
  the web editor's markup for it. Desktop-only styles go in their own file, never in `ui/web/`.
- **The name and logo** come from `app/brand.ts` (CuteCut; the brand pack is in `desktop/brand/`), and the brand colours from `ui/brand.css`, loaded after the web stylesheets.
- **Accessibility**: semantic elements and roles, labelled controls, keyboard paths for every action,
  live regions for background job progress.
- **Tests**: Testing Library by role and name (what the user sees), not by class or internals; one
  behaviour per test.

## Preset plan

- **Step 2**: bind panels to real data through `ipc.ts` (open/save project, media list from probe), empty
  and error states, loading states.
- **Step 3**: timeline interaction (select, move, trim, split, snap, zoom, scroll), inspector editing with
  keyframe controls and a keyframe graph, undo/redo buttons and shortcuts, context menus.
- **Step 4**: player controls and scrubbing over the preview surface, J/K/L, audio meters, export dialog
  with progress.
- **Step 5**: assistant panel live (chat, plans, review card with keep/undo per change, tool switches with
  permission prompts, brain view).
- **Ongoing**: keep the design matching the existing web editor's look.

## Done means

Your check passes; every new control has a role-based test; it works with keyboard only; it stays smooth
with a 500-clip sample; no data edited outside `ipc.ts`; tokens used for every colour and size.
