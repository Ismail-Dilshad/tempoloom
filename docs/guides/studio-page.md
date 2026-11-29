# The Tempoloom editor

Open the editor with `pnpm tempoloom studio open`. It opens your last project or starts a new one.
The top bar gives you the main menu, project switcher, agent status, Ask AI and Export.
Settings and Studio project details open over the editor.

## Teach Tempoloom from a video

Open **Main menu → Feed the brain**, choose a video, and describe what to learn.
For example, “Learn the motion and music” limits the lessons to those two topics.
Click **Learn** and return to editing while the analysis runs. Open the same dialog to check its status.

Tempoloom uses local measurements for motion, tempo, sound levels, pacing, color, and composition.
If a model is configured and sharing settings allow it, it can also interpret relevant frame samples.
It stores the lessons alongside existing knowledge in SQLite. Similar lessons merge and repeated
measurements can become patterns. Ask AI and Studio use relevant lessons when you make or edit a video.

## Design tokens

`tokens.css` defines the colour, type, spacing, radius, shadow, motion and layer values for the dark interface.

| Token | Colour | Use |
| --- | --- | --- |
| `--bg` | #151A21 | Page and canvas |
| `--surface-1` | #1C222B | Panels |
| `--surface-2` | #1C222B | Cards, prompt box, menus |
| `--surface-3` | #29313C | Hover, selected, chips |
| `--text` / `--text-2` / `--text-3` | #EEF2FA / #A3ADC2 / #A8B1BF | Text, secondary, hints |
| `--accent` | #659EFF | Focus, selection, progress, links |
| `--accent-fill` | #2F6BE0 | Filled buttons with white text |
| `--good` / `--warn` / `--bad` | #4FD1A5 / #F2C14E / #FF7A7A | Done, waiting for you, failed |

Text and hints are at least 4.5:1 against the main surfaces (`tests/studio-shell.test.ts`).
Type is Inter (open licence, `assets/fonts/open/`), with Noto Sans Arabic for Arabic script, on a
scale of 28 / 22 / 18 / 15 / 14 / 13 / 12 px. Spacing is a 4-point scale; radii are 6, 8, 12, 16, 24
and full; motion is 120, 180 and 260 ms on one easing, and reduced motion turns slides into fades.

## Icons

Studio uses Lucide 0.562.0, the same outline icons used by the Sponsor.krd business dashboard.
The icon registry is in `src/teach/ui/icons.js`, with the upstream licence in `assets/icons/lucide/LICENSE`.
Header actions use a 16 px glyph in a 40 px button. Compact row actions use a 16 px glyph in a 32 px button.


## Keyboard

**Ctrl+O** opens All projects, **Ctrl+,** opens Settings, and **Ctrl+K** opens the command menu.
**Escape** closes the top menu, dialog, or sheet.
