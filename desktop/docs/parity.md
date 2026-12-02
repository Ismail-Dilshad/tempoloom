# Web editor parity: what the desktop still lacks

An audit of the web editor (`src/teach/ui/editor*.js`, about 6,200 lines) against the desktop app, made
2026-12-02. Every feature the web has is listed under the section that will bring it over, in the order
they will be built. A section is done when its features work as on the web, look the same, are drawn the
same in the player and the export, and are tested in the real app.

Already the same as the web: the timeline's main editing (move, trim, split, ripple, snap, magnet, marks,
markers, tracks, mixer, freeze, detach, fit to fill, replace, find), the player (on-picture editing, scopes,
ratios, volume), the details panel's Transform, Crop, Text style, Speed and Adjust, keyframes with easing, the
library's Media, Audio (with sound effects), Text and Filters tabs, the top bar, and resizable panels.

## A. Timeline editing tools (no new drawing needed)

- [x] Cut, Paste and **Paste attributes…** (Ctrl+X, Ctrl+V, Ctrl+Alt+V) between clips
- [x] **Trim tools**: ripple, roll, slip and slide (the clip menu's Trim tools…, or Alt / Ctrl on the drag)
- [x] **Label colours** for clips
- [x] **Groups**: group, ungroup, select the group (the clip menu, Ctrl+G, Ctrl+Shift+G)
- [x] Lock position from the clip menu; **Keyframes…** on the timeline (the clip menu's keyframe list; the details
  panel shows them inline, a lane under each moving property). The drawn easing curve is left out on purpose;
  curves already in a project still play and export
- [x] **Dynamic zoom** (zoom in / zoom out, made of keyframes)
- [x] **Split screen** layouts for 2-4 selected pictures (side by side, top and bottom, 3 and 4 up)
- [x] Split all tracks at the playhead, swap neighbouring clips, nudge, select forward from the playhead
- [x] The video's cover (the frame at the playhead, an uploaded picture, download, remove) and Check timeline
      (main track gaps and missing files, from the timeline's More menu and the export dialog)

Not yet: Paste attributes' blend, green screen and mask, speed curve (they come with D, E
and H); the web's compound clips (with I); the track menu's rename, track colours
and Sync Lock (with J); Check timeline's caption rule (with H).

## B. Transitions

- [x] The model: a transition on the cut between two clips (type, length), and on every cut at once
- [x] The 18 video transitions (dissolve, fades, wipes, slides, push, zoom, zoom blur, iris, blur, whip,
      spin, flash, glitch, shake, warm dip…) and the audio crossfade, in the player and the export
- [x] The Transitions library tab (selected cut or all cuts, remove) and the cut's details

  Checked in the app: each transition's preview frame against its exported frame at a quarter, half and
  three quarters through. A range export ("In to out") renders 3 s either side of the range, so transitions
  there match the film. Not yet: wipe and circle masks assume the clip is not turned or keyframed in size or
  place (as the web's); the export places moving pictures on whole pixels, the player between them (shake
  differs slightly at edges); blur and whip pan blur a picture's own
  edges a little less than the player.

## C. Text and titles

- [ ] Fonts, weight, letter spacing and line height
- [ ] Text animations in and out (fade, slide, pop, type, …) and their length
- [ ] Text effects (gradient, glow, 3D), curved text
- [ ] Saved text styles and templates (save, use, delete)
- [ ] **Titles**: the multi-layer title templates and the title editor (the Templates tab)

## D. Effects, colour and compositing

- [ ] Video effects (the Effects tab's styles) and Detail & motion (sharpen, glow, film grain, camera shake)
- [ ] Blend modes
- [ ] Colour: LUTs (import .cube), curves, HSL for one colour, colour wheels
- [ ] Green screen (chroma key), masks (shapes, feather, invert), remove background
- [ ] Adjustment layers (the Adjustment tab)
- [ ] Stabilise

## E. Speed

- [ ] Speed curves (ramps) and their presets
- [ ] Reverse
- [ ] Smooth slow motion; keep the pitch when the speed changes

## F. Sound

- [ ] Equaliser and effects chain (voice effects, reverb, …)
- [ ] Loudness: measure and match (LUFS)
- [ ] Ducking (music dips under speech)
- [ ] Pan; the audio crossfade between clips (with B)

## G. Stickers and graphics

- [ ] Stickers (callouts, social, accents), shapes, 3D models (OBJ)

## H. Captions

- [x] Import SRT / VTT (UTF-8 or UTF-16) and export SRT
- [x] Caption styles: all eight looks, word-timed ones drawn word by word in the player and the export
- [ ] Caption settings in the details panel (highlight colour, language)
- [x] Auto captions from speech (on this computer; languages incl. Kurdish), with progress and cancel
- [ ] Setting up the speech model from the app (a Set up button that downloads it, about 751 MB) and shipping
  the Python helper inside the installed app (today it runs with uv from sidecars/python)

## I. Smart tools

- [ ] Scene detection and review of scene cuts
- [ ] Remove silences; review cuts
- [ ] Motion tracking; reframe (auto crop to a new ratio); colour match
- [ ] Proxies for smooth playback
- [ ] Compound clips (nest, enter, exit) and multicam (angles, switching)

## J. Project and app

- [ ] Export and import a whole project as one file (with its media)
- [ ] Settings (Ctrl+,), Feed the brain
- [ ] Screen recording, Generate (AI media)
- [ ] Shared timelines (needs the online service, step 7)

## K. Ask AI (step 5)

- [ ] The AI drawer working: requests, replies, the review of the AI's edits clip by clip, reference videos
