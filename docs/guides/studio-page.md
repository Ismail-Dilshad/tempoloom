# The Studio page's design

The page (`pnpm tempoloom studio open`) is one workspace: the editor is the whole app, with no sidebar.
Its top bar holds what other pages used to: a main menu, the project switcher, what your agent is doing,
notifications, Brain, Ask AI and Export. Brain, Settings, Trash and an AI project open as sheets over the
editor, which stays as it was underneath; Escape or ✕ returns to it. The engine behind it does not change:
the page is `src/teach/ui/` talking to `src/teach/server.ts`.

## The workspace

| Region | Size | What it does |
| --- | --- | --- |
| Top bar | 44 px | ☰ main menu, project name with the switcher, sync status; your agent in the middle; notifications, Brain, Ask AI, Export |
| Main menu (☰) | menu | New project, All projects (Ctrl+O), Open project file, Trash; Brain, Feed the brain, Connect an AI agent; Settings (Ctrl+,), Command menu (Ctrl+K), What's new |
| Editor | the window | Library, Preview, Details and Timeline, as before |
| Assist drawer | 480 px, beside the editor | Two tabs: Ask AI (say what to make or change; the AI edits the video or makes one, as editable clips) and Brain (search what it knows, feed it, open the full Brain) |
| Sheets | up to 1320 × 940 px, over the editor | Brain (Overview, Taste, What worked), Settings (Models and keys with Connect an AI agent, History, Backup and move), Trash, an AI project |
| Start screen | the window | No project open: your projects (and ones an agent started), New project, Open project file, Trash |

On launch the app reopens your last project; All projects shows the start screen. Below 768 px a sheet
fills the screen and its sections become a row of links. `workspace.js` draws the bar, the menu, the
switcher and the start screen; `core.js` opens and closes sheets (`SHEETS`, `SHEET_NAV`).

## Addresses

| Address | Opens | Screen file |
| --- | --- | --- |
| `#/editor` | The start screen (home) | `workspace.js` |
| `#/editor/ID` | One project in the editor | `editor-ui.js`, `editor-ai.js` |
| `#/brain`, `#/brain/taste`, `#/brain/worked`, `#/brain/feed/ID` | The Brain sheet: overview (Feed the brain, the graph, Learned from, rules, benchmarks), Taste, What worked, one taught video | `brain.js`, `taste.js`, `studio.js`, `teach.js`, `learn.js` |
| `#/settings`, `#/settings/history`, `#/settings/backup` | The Settings sheet | `settings.js`, `history.js`, `backup.js` |
| `#/trash` | The Trash sheet | `places.js` |
| `#/projects/JOB`, `#/videos/ID` | An AI project, a made video, as a sheet (the bell links here) | `studio.js`, `create.js` |

Every older address (`#/create`, `#/learn`, `#/home`, `#/studio/new`, `#/teach/lessons`, `#/tools`,
`#/find` and the rest) is rewritten to its new place, so links in docs, messages and bookmarks keep working.
The tables are `ROUTES`, `REDIRECTS`, `SHEETS` and `SHEET_NAV` in `core.js`.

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


## Notifications

Notifications follow [Sileo](https://sileo.aaryan.design) (MIT, by Aaryan): a 40 px pill with a tinted
badge and a coloured title appears at the top centre, springs open into a rounded body with the
message (the two shapes joined by an SVG "gooey" filter), closes back into the pill two seconds
before it leaves, and opens while you hover or focus it (its timer waits). Escape dismisses it.
Notifications use a light surface (`--toast-*` tokens). A confirmation lasts
6 s ("Done") and an error lasts 9 s ("Something went wrong", read out at once). The spring curve
(`--spring`) and the filter's values are Sileo's; the code is our own, with no package added
(`toast()` in `core.js`).

## Components

One of each, used everywhere (`shell.css`, `shell.js`): the top bar, the rail and its links, the
right panel (`Panel.open`), small menus (`Pop.open`), overlays (`Overlay.open`), the command menu
(`Cmd`), the prompt box (`Dock`), buttons (primary, secondary, ghost, danger; 32, 36 and 44 px),
round icon buttons, chips, badges (Making, Waiting for you, Done), progress bars, shape and length
tiles, radio cards, project cards, idea cards, tool cards, scene cards, list rows, tabs and empty
states. Each has hover, pressed, keyboard focus, selected and disabled states.

## Adding something without adding a page

- A tool: add a `page` (name, icon, group, one line, and `open` if it has a page) to its entry in
  `agent/tools/registry.json`. It then shows on Tools, in Ctrl+K and in every project's Tools panel.
- A new kind of video: an entry in `KINDS` (`create.js`).
- A new screen: a tab in an existing place (`TABS` and `ROUTES` in `core.js`), never a rail item.
- A new look: a new token or a variant of a component, never a one-off colour.

## Keyboard

Ctrl+K searches places, tools and everything you made · `/` writes in the prompt box · Enter sends
(Shift+Enter for a new line) · Esc closes the top menu, picker or panel · `[` collapses the rail ·
G then C, P, L, T, B or S goes to Create, Projects, Library, Tools, Brain or Scenes.

## Kept simple on purpose

The rail has five places; a project shows its newest video and what waits for you, with every step,
the team and the request folded under Details; the prompt box's Settings shows four choices, with
the rest under More options; Brain has three tabs. Every feature is still there, one fold or one
Ctrl+K away.
