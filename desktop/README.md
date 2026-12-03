# CuteCut (desktop)

<img src="brand/horizontal-dark.svg" alt="CuteCut" width="260">

> **CuteCut** ("Cute" and "Cut") is the app's name. The brand pack is in [`brand/`](brand/): the logo, the app
> icons, the wordmark and the brand sheet (`full-brand-identity.svg`). The name is set in
> `apps/desktop/src/app/brand.ts`, the `<title>` in `apps/desktop/index.html`, and `productName` and the
> window title in `apps/desktop/src-tauri/tauri.conf.json`. The colours (#0B0B12, #7B5CFF, #B993FF, #EDE7FF)
> are in `apps/desktop/src/ui/brand.css`.
>
> **Icons.** Each size has its own drawing (`brand/app/`): the mark alone at 16–24 px, the tile with a bigger
> mark at 32–48 px, the pack's icon from 64 px, and Apple's padded tile for macOS. The Windows installers have
> their own pictures. `node scripts/make-icons.mjs` makes them all (`apps/desktop/src-tauri/icons/`, with
> `installer/` for NSIS and MSI); run it again after changing anything in `brand/`.

The desktop version of Tempoloom: an AI-native video editor that is also a full manual editor. Edit by hand,
ask the AI, or mix both on one timeline. The AI works with MCP tools (the Tempoloom engine and brain,
Blender, Chrome, web reading, files, Git) and never needs a paid video-generation service.

Like CapCut, it has two sides: the **app** edits on your computer and works offline, and an optional
**online service** adds accounts, cloud projects, a free template and music library and heavy AI jobs
([ADR 0004](docs/adr/0004-optional-online-service.md)).

> **Status: step 2 of 7.** The interface matches the web editor. Projects save on every change and reopen
> at start; the Menu renames, starts, opens and copies projects; media imports with its real details
> (FFmpeg's ffprobe, from the PATH) by Import or by dropping files on the window; the + on a tile puts it
> on the timeline; Delete, undo and redo work. The Player plays the timeline (Space, Home/End, arrows to
> step, a click or drag on the ruler to seek, loop and mute). Clips move by dragging and trim by their
> edges, with snapping and the main track magnet (no gaps); each drag is one undo. The timeline zooms,
> splits, duplicates, copies and pastes, ripple-deletes, marks, and locks, hides or mutes tracks; it shows
> thumbnails and waveforms. The Inspector sets a clip's volume, fades, opacity, scale, position, turn and
> text; text presets, aspect ratios, the frame size, a sound meter and Save frame work as on the web.
> Clips play at 0.25× to 4× and take filters and colour adjustments; Shift+F freezes a frame; several
> selected clips drag together, with a guide line where they snap; the track menu adds and removes tracks
> and opens the mixer. Library files drag onto any track (or a new one at the top or bottom edge); a
> right-click menu on clips and empty space; I and O mark a part to export alone (Alt+X clears it); Ctrl+F
> finds a clip; gaps close; Fit to fill and Detach audio; lanes resize by their lower edge, and the marquee
> selects. In the player a click picks the layer under the pointer (Alt+click the one below), a drag moves
> it with a centre snap, corner handles scale and the top handle turns it; a layer can be held in place or
> reset; scopes, a preview volume (right-click the speaker), Original and Custom ratios, the shuttle speed
> and Ctrl+Shift+Space (play in to out) work as on the web. The details panel aligns a clip to the frame's
> edges, flips and crops it, styles text (alignment, capitals, outline, shadow, a box behind), sets the
> colour behind the pictures, and shows a locked track's clips without letting them change; the export
> draws all of it as the player does. Keyframes animate position, scale, rotation, opacity and volume: a
> diamond beside each value adds or takes away one at the playhead, and values set there go into it. Once a
> property moves, a thin lane under its row shows its keyframes along the clip: click to go there, drag a
> keyframe in time, double-click it to take it away. A slim bar over the tab goes to the keyframe before or
> after the playhead and sets how the ones there ease on (smooth, linear, in, out, hold). The selected clip shows its keyframes on the timeline, and the export moves them
> the same way. The library
> (CuteCut's own design, src/ui/cc) has a rail of six tools, moved with the arrow keys: Media (search, a sort
> menu, categories as chips), Audio (imported files with a preview and sixteen sound effects made in the app,
> put at the playhead), Text (four kinds and ten ready styles), Captions, Transitions (on the selected cut, or
> on every cut with a switch) and Filters (a look on the selected video or photo).
> Captions come from an SRT or VTT file (one step, one undo) onto a text track named Captions, and go out as
> SRT. Eight looks dress every caption at once: Clean, Boxed, Documentary and Interview as styled text, and
> Karaoke, Spotlight, Word by word and Build up lit word by word as they are said, in the player and in the
> export (drawn there by libass, so Kurdish and Arabic lines keep their shaping). Each caption keeps its
> words' times through split, trim and text fixes. Auto captions read the speech in every clip with sound on
> this computer (Meta's Omnilingual model run by sherpa-onnx in the Python helper, any language, nothing
> uploaded), with progress and Cancel; the model is looked for in the app's data folder (models/omnilingual-asr)
> or in `TL_SPEECH_MODEL_DIR`, and the helper runs with uv from sidecars/python
> (`uv sync --extra speech --extra link`).
> The player is in the same design: the picture always fits its panel by itself (easing to a new ratio), a
> stage is one colour with the panel, so only the video's frame shows (in the project's colour while empty, with
> an invitation to add media), the selected clip has lock and reset
> buttons, and a menu holds scopes, safe areas, loop and save frame. The controls bar keeps the time, a round
> Play button, the preview's volume (click to mute, right-click for a slider), a ratio menu that names the
> current ratio (with a small Custom size popup) and full screen; a narrow player keeps the essentials.
> Custom size and the details panel's Modify share one quiet settings popup (a title, soft fields with the
> ratio they make, no outlines, Cancel and Apply); Modify also offers background colours in one click.
> The details panel is in the same design too: with nothing selected it shows a quiet note in the middle ("No clip
> selected", how to select one, and the project's ratio, size, rate and background in one soft line; Modify opens a
> small settings popup); a clip's tabs take the
> title's place, drawn as the library's tools in a row, over plain sections split by a hairline whose rows line
> up (name, slider, number, keyframe diamond). Related controls share a row: align and flip, text alignment and
> capitals, shadow and background, fade in and out, and a colour dot at the end of Size and Outline; a narrow
> panel puts each name above its control. Its numbers and the popups' share one soft field: a click empties it
> (the value stays faint behind) to type a new number at once; leaving it empty, or Escape, puts the value back. Nothing is offered twice:
> filters and transitions are chosen in the library (on a cut or every cut), and the details panel keeps the
> fine controls (Adjust's sliders, a transition's length).
> The top bar is in the same design: the brand, Menu (New project, Open project…, Recent projects, Rename
> project…, Save a copy…) and a small soft dot with Auto saved (the time in its tooltip; it breathes while
> Saving…) on the left; the project's name in the middle, which renames it when clicked; then Layout (Default
> or Media, the preview full height on the right, remembered on this computer), Ask AI and Export. The window's
> title follows the project. The window opens full screen (the taskbar hidden). Its middle button switches it
> to one fixed, big window (1800 × 1000, smaller only to fit a small screen) and back; the window never resizes
> by hand, and out of full screen the top bar moves it.
> The edges between the panels drag to resize them (the library, the details panel, the timeline, and in
> the Media layout the preview); a double-click puts one back, and the sizes are remembered. The preview
> is at least 360 pixels wide (300 with Ask AI open) and takes the room left over; the library starts at 34%
> and the details at 26%, and each edge drags far (a panel down to 280 pixels, or up to what leaves the preview
> its 360). The timeline is 220 pixels to 58% of the height. In the Media layout the preview has its own width
> (30% to start, from 360 pixels to what leaves the other two 260 each) and the library and the details share
> the rest, the library a little wider, until the edge between them is dragged. Ask AI starts
> closed (the top bar's Ask AI opens it); its edge drags too, or moves with the arrow keys (Home, End, Enter),
> from 320 to 720 pixels, and gives way when the panels beside it would no longer fit. Ask AI is in the same
> design: New chat (+) starts an empty chat, Chats lists the project's chats (newest first, named after their
> first message) to go back to one or delete it, and chats are kept for each project on this computer. The
> prompt box grows with its text (Enter sends, Shift+Enter adds a line); its + adds references (the selected
> clips, the playhead's time or any media in the project) as chips that go with the message, and a message
> can be copied. **The AI answers** in the chat as it writes (Stop in the prompt box ends it and keeps what it
> wrote; a failed answer says why, with Try again). It is told the chat, an outline of the project (its tracks,
> the clips in time order with their changes, what is selected, the playhead), what the message points at, and
> what the brain recalls for that message (your own notes and preferences first); each answer says what the
> brain lent it. It advises for now: it cannot change the edit (the co-editor comes next). The head shows who
> answers; when nobody can, the panel says why with a way to Settings → AI.
> **Settings → AI** chooses who answers: **on this computer** with Ollama (free and private; its models are
> listed with their size, and a cloud model in Ollama is marked, since it sends the message out), or **Claude**
> with your own Anthropic API key, pasted on the page and kept in Windows Credential Manager. The key never
> comes back to the window, the logs or an error; the page only knows whether one is kept, and it can be
> removed. Each choice says what leaves the computer: with Claude, the message, the project outline and the
> brain items it uses go to Anthropic, billed to your key.
> Export is one soft card in the same design: the cover with the size, length and the file's rough size under
> it, then the name, preset, and resolution, frame rate, bit rate and format two by two. The player's scopes are
> soft dark tiles along the bottom of the picture, and messages come up as soft dark cards in the corner. The
> web editor's stylesheets keep only the rules the app still uses.
> Settings (the main menu, or Ctrl+,) has the AI's **brain**: what it knows about editing and motion, in a
> SQLite database on this computer (brain.db in the app's data folder, shared by every project). It starts with
> about 60 items of curated starter knowledge and learns only what you approve. Search it, filter it (All,
> Editing, Motion, Yours, each with how much it holds), open an item to see where it came from, write your own
> notes, change or delete anything, pause learning, export or import it as one file, and reset it to the
> starter knowledge (after you confirm).
> **Settings → Teach** teaches it: choose **Link**, **Video file** or **This edit**, and optionally say **what
> it should learn** ("how the cuts land on the beat, and the warm colour look"). A link can come from YouTube,
> TikTok, Instagram, Facebook, Dailymotion, Twitch and the many other sites yt-dlp knows, or point straight at
> a video file. For private videos and sites that ask for a sign-in (Vimeo, Reddit), turn on **Use my
> browser's sign-in** and pick Firefox, Chrome, Edge or Brave: the helper reads that browser's sign-in on this
> computer for that fetch only and never keeps it (off by default; Chrome, Edge and Brave must be closed, and
> Firefox works most reliably on Windows); paste it any way (share text around it, without https://). It is
> looked up first (title, creator, length, size and licence), then the Python helper fetches a small copy near
> 720p (yt-dlp with its extras, which TikTok needs). Protected (DRM) videos can't be fetched: download those
> yourself and use Video file. Right-click a video in the library and pick Teach the brain… to open Teach with
> it chosen. FFmpeg studies its first 15 minutes on this computer (its cuts, colour and loudness, its pauses)
> and what it noticed comes back as lessons (its shape and length, how often it cuts, a faster opening, its
> colour look, its mix, how tight its pauses are), each with the numbers behind it. With a prompt, the AI
> chosen in Settings → AI Models then reads those measurements (not the video) and writes up to five lessons
> about what you asked, marked AI; with Claude or another online model, only the measurements and your prompt
> are sent. If it can't, the measured lessons still come, with a note saying why. Tick the ones to keep and
> only those are saved; a fetched copy is deleted once studied. Looking a link up can be cancelled and gives
> up after 45 seconds. **This edit** reads your open project for your own habits (format, how often you cut
> and how you open, your transitions, how your titles and captions look, your colour grade, how your music
> sits, your use of speed), each only when enough of the edit agrees. Any lesson can be changed before it is
> kept (a correction). Learning from the same video or edit again updates what it learned rather than
> repeating it. A teaching keeps going while you look at other pages (a dot on Teach), and once saved, Brain
> opens on Yours. In Ask AI, **Remember this** beside a message of yours keeps
> it in the brain as your note. While learning is paused, teaching is off (notes you write still save).
> The timeline is in the same design: one quiet tool bar with undo and redo, Split, Delete left and right,
> Delete, Duplicate, Freeze frame and Marker, then the magnet and snap, Find, More (zoom to the selection,
> in and out, Check timeline) and the zoom; every track is one soft container (its head, the cover column
> and its lane in one faint tint, its clips sitting inside), each kind in its own muted colour (main indigo,
> video slate blue, text mauve, audio sage, or a colour chosen in the track's menu, which the whole track
> takes: its head, lane and clips), the main track taller with the cover in it; each head shows its
> icon, the track's name beside it and its lock, hide and mute, and the selected clip, its handles and
> keyframes are in the light purple. The clock above the track heads shows the playhead
> as a timecode (type a time such as 00:01:02:15 or 1:02.5 to go there); the ms switch beside it shows
> milliseconds instead, on the clock, the ruler and the drag times, and lets sound clips move and trim to the
> millisecond (pictures stay on whole frames); it is off until turned on, and remembered. The zoom slider
> moves evenly from the whole film to about two pixels a millisecond; Ctrl + wheel (or a pinch) zooms around
> the pointer, Ctrl+= and Ctrl+- around the playhead, Ctrl+0 fits. A press on empty timeline space clears the
> selection. Ripple delete, group and ungroup, mute and detach audio
> are in the clip's right-click menu, and the mixer (each track's volume and mute) in the track's menu.
> The timeline's editing tools work as on the web: Paste attributes (Ctrl+Alt+V, a switch per group of settings),
> the Trim tools (Alt + edge ripples, Ctrl + edge rolls, Alt + body slips, Ctrl + Alt + body slides, or pick one
> from the clip menu), clip colours (Clip colour… in the clip menu fills the clip; the track menu's dots colour every clip on the track), groups (Ctrl+G, Ctrl+Shift+G; a click takes the group, Alt+click one
> clip), Lock position and Keyframes… in the clip menu, Dynamic zoom, Split screen for 2 to 4 pictures, split
> on every track (Ctrl+Shift+B or Shift+S), swap neighbours (Ctrl+Alt+arrows) and select from the playhead
> (A, Shift+A). The Cover button beside the main track makes the video's cover from the frame at the playhead
> or a picture (kept beside the project file as a JPEG), and Check timeline (in More and the export
> dialog) lists gaps on the main track and missing files. Transitions: the diamond on a cut between two clips
> selects it; the library's Transitions tab, on that cut or on every cut, sets one of 18 transitions or a
> crossfade between sounds, and the details panel sets its length; the export draws them as the player does. What the web still has and the desktop does not is listed in [docs/parity.md](docs/parity.md).
> Export makes MP4, WebM, GIF, MP3 or WAV with FFmpeg, with presets, progress and Cancel. See
> [ARCHITECTURE.md](ARCHITECTURE.md).

## Start

You need Node 22.13+, pnpm, Rust (rustup) and uv. On Windows, the WebView2 runtime (part of Windows 11) and
the Visual Studio C++ build tools. FFmpeg is needed from step 4.

```bash
cd desktop
pnpm doctor              # checks every tool
pnpm install
pnpm dev                 # opens the desktop app (first build of the Rust shell takes a few minutes)
pnpm dev:web             # the interface alone in a browser, for design work (http://localhost:1420)
pnpm dev:api             # the online service alone (http://127.0.0.1:8787/health)
```

The whole online side (service, AI worker, database, storage) runs with Docker:

```bash
cd services && cp .env.example .env && docker compose up --build
```

## Check

```bash
pnpm test                # interface (Vitest), engine and service (cargo test), Python (pytest), team
pnpm lint                # TypeScript types, clippy (warnings are errors), ruff
pnpm format              # rustfmt and ruff format
pnpm build               # an installer for this system
```

## Layout

```text
desktop/
├── ARCHITECTURE.md          how the parts fit, and the rules they follow
├── docs/adr/                decisions (stack, one command bus, local first, online service)
│
│   ── on your computer ──
├── apps/
│   └── desktop/             the desktop app
│       ├── src/             interface: React + TypeScript
│       │   ├── app/         window layout; store.ts: the view state (Zustand)
│       │   ├── features/    topbar · library · player · inspector · timeline · assistant
│       │   ├── ui/          web/: the web editor's stylesheets (copied); Icon.tsx: its icons
│       │   ├── lib/         typed bridge to Rust (ipc.ts), sample data
│       │   ├── types/       the project model in TypeScript (generated from Rust from step 2)
│       │   └── test/        interface tests
│       └── src-tauri/       Rust shell: window, permissions (capabilities/), commands, icons
├── engine/                  the editing engine, one Rust library per job
│   ├── tl-project/          project model and project.json
│   ├── tl-commands/         the command bus: changes by you, the AI or agents; undo, redo, history
│   ├── tl-agent/            the AI's chat (Ollama or Claude, its prompt and the project outline); MCP servers
│   ├── tl-brain/            the AI's brain: starter knowledge and what you teach it (SQLite, search)
│   ├── tl-media/            probe, decode, encode (FFmpeg, step 4)
│   ├── tl-audio/            mixer, effects, loudness, playback clock (step 4)
│   └── tl-render/           GPU compositor (wgpu, step 4)
├── sidecars/                local helper processes
│   ├── python/              speech, analysis, local models (uv, JSON-RPC on stdio)
│   └── node/                how the existing Node engine is used
├── mcp/servers.json         the tool servers the AI can connect to (all off by default, all free)
│
│   ── shared ──
├── packages/
│   └── cloud-api/           the app ↔ service contract: request and response types (Rust, serde only)
│
│   ── online (optional) ──
├── services/
│   ├── api/                 the online service (Rust, axum): accounts, sync, library, job queue
│   ├── ai-worker/           heavy AI jobs on a server GPU (Python, same methods as sidecars/python)
│   ├── storage/             S3-compatible buckets and their rules
│   └── docker-compose.yml   runs the online side on one machine
│
│   ── building it ──
├── team/                    the development team: one agent per job, file ownership, preset plans
├── brand/                   the CuteCut brand pack (logos, icons, brand sheet); app/: the icon drawn per size
└── scripts/                 doctor.mjs (toolchain check), team.mjs (agents and ownership), make-icons.mjs
```

## Design

The desktop app looks exactly like the web editor (`../src/teach/ui`): the same page structure and class
names, the web editor's own stylesheets and fonts, and the same icons. After a design change in the web
editor, run `node scripts/sync-web-design.mjs` to copy its stylesheets again.
Only CuteCut's brand differs: its logo and colours sit on top, in `src/ui/brand.css` (loaded last), so the
copied stylesheets stay untouched.

## The team

The app is built by specialist agents run by a director. Each agent owns its own files and follows a
preset plan. See [team/README.md](team/README.md). After editing `team/`, run `pnpm team:sync`.

## The seven steps

1. **Interface shell** with sample data. *(done)*
2. **Project model** wired to the interface: open, save, types generated from Rust.
3. **Manual editing** through the command bus: select, move, trim, split, keyframes, undo.
4. **Playback and export**: FFmpeg decoding on worker threads, wgpu compositor, encoder.
5. **AI and tools**: the assistant, MCP host and server, the Python and Node helpers, change review.
6. **Packaging**: installers, updates, signing.
7. **Online service** (optional): accounts, project sync, the free library, AI jobs on the server.

Each step ends with something you can open and use, and its tests.
