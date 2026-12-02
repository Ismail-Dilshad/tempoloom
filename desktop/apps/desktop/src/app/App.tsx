// The editor window, laid out exactly like the web editor: the same page structure and class names, styled
// by the web editor's own stylesheets (ui/web/). The project comes from the shell (useSession); the view state
// (selection, open panels, magnet and snap, export and speech progress) is in the editor's store (store.ts).
// The editor keeps the clipboard and runs the edit actions, which the
// timeline's tool bar and the keyboard share: each changes a copy of the project, and the difference is
// sent to the shell as one step (one undo).
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {TopBar} from '@/features/topbar/TopBar';
import {WorkspaceResizers} from '@/features/layout/Resizers';
import {useShallow} from 'zustand/react/shallow';
import {useEditor} from '@/app/store';
import {MediaLibrary} from '@/features/library/MediaLibrary';
import type {TextFields} from '@/features/library/presets';
import {sfxName} from '@/features/library/sounds';
import {Player, ratioOf} from '@/features/player/Player';
import {Playback} from '@/features/player/playback';
import {Inspector, type ProjectDetails} from '@/features/inspector/Inspector';
import {TransitionPanel} from '@/features/inspector/TransitionPanel';
import {startLength} from '@/features/player/transitions';
import {Timeline, type TimelineAction} from '@/features/timeline/Timeline';
import * as act from '@/features/timeline/actions';
import * as tools from '@/features/timeline/tools';
import {PasteAttributes} from '@/features/timeline/PasteAttributes';
import {Assistant} from '@/features/assistant/Assistant';
import {Settings, type Page as SettingsPage} from '@/features/settings/Settings';
import {ExportDialog, type ExportChoice} from '@/features/export/ExportDialog';
import {useSession} from '@/app/useSession';
import {Toasts, useToasts} from '@/ui/Toasts';
import {clock, timecode} from '@/lib/time';
import {addCaptions, lookAll, parseSubtitles, projectLook, soundSources, speechCues, toSrt} from '@/features/captions/captions';
import {exporter, hasShell, mediaUrl, pick, project as shell, speech, windowControls} from '@/lib/ipc';
import {APP_NAME} from '@/app/brand';
import {MAIN_TRACK, type Clip, type Id, type Project, type Word} from '@/types/project';
import {onMediaDrop} from '@/features/timeline/mediaDrag';
import {openTimelineCheck} from '@/features/timeline/clipMenu';

function details(p: Project): ProjectDetails {
  const duration = p.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
  return {
    name: p.name,
    media: p.media.length,
    clips: p.clips.length,
    tracks: p.tracks.length,
    ratio: ratioOf(p.width, p.height) ?? `${p.width}:${p.height}`,
    width: p.width,
    height: p.height,
    fps: p.fps,
    duration: timecode(duration, p.fps),
  };
}

/** The Text tab's presets: Title, Subtitle, Body text, Caption (name and letter size). */

/** Keys typed into a text box belong to the box, not to the editor's shortcuts. */
const typing = (e: KeyboardEvent) => (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable=true]') != null;

export function App() {
  const {toasts, notify, dismiss} = useToasts();
  /** Settings when open; `teach`: a video file for the brain to learn from. */
  const [settingsOpen, setSettingsOpen] = useState<false | {teach?: string; page?: SettingsPage}>(false);
  const session = useSession(notify);
  const {snap} = session;
  const saved = snap.project;
  // The view state lives in the editor's store (store.ts); App reads it all, as it hands it to the panels.
  const {aiOpen, setAiOpen, exportOpen, setExportOpen, exporting, setExporting, speechStatus, setSpeechStatus, listening, setListening} = useEditor(
    useShallow(s => ({
      aiOpen: s.aiOpen,
      setAiOpen: s.setAiOpen,
      exportOpen: s.exportOpen,
      setExportOpen: s.setExportOpen,
      exporting: s.exporting,
      setExporting: s.setExporting,
      speechStatus: s.speechStatus,
      setSpeechStatus: s.setSpeechStatus,
      listening: s.listening,
      setListening: s.setListening,
    })),
  );
  const {selection, cutId, setSelection, selectCut, magnet, previewClip, setPreviewClip, previews, setPreviews, pasteAttrs, setPasteAttrs, layout} = useEditor(
    useShallow(s => ({
      selection: s.selection,
      cutId: s.cutId,
      setSelection: s.setSelection,
      selectCut: s.selectCut,
      magnet: s.magnet,
      previewClip: s.previewClip,
      setPreviewClip: s.setPreviewClip,
      previews: s.previews,
      setPreviews: s.setPreviews,
      pasteAttrs: s.pasteAttrs,
      setPasteAttrs: s.setPasteAttrs,
      layout: s.layout,
    })),
  );
  useEffect(() => {
    if (!hasShell()) return;
    void speech
      .status()
      .then(setSpeechStatus)
      .catch(() => {});
    return speech.onProgress(p => setListening(l => l && {...l, ...p}));
  }, []);
  const clipboard = useRef<Clip[]>([]);
  const [playback] = useState(() => new Playback());

  // The project as shown: a clip being changed in the details panel shows its new look before it is saved.
  const shown = useMemo(
    () => (previewClip ? {...saved, clips: saved.clips.map(c => (c.id === previewClip.id ? previewClip : c))} : saved),
    [saved, previewClip],
  );
  useEffect(() => playback.setProject(shown), [playback, shown]);
  useEffect(() => () => playback.dispose(), [playback]);
  // The window's title, as the web editor's: the project's name and the app's.
  useEffect(() => {
    const title = saved.name ? `${saved.name} · ${APP_NAME}` : APP_NAME;
    document.title = title;
    void windowControls.setTitle(title).catch(() => {});
  }, [saved.name]);

  // A selection only keeps clips that still exist (undo, or opening another project, may remove them).
  const sel = selection.filter(id => saved.clips.some(c => c.id === id));
  const cutClip = cutId ? saved.clips.find(c => c.id === cutId && !!tools.before(saved, c)) ?? null : null;
  const cutAudio = cutClip ? tools.cutKind(saved, cutClip) === 'audio' : false;

  // Thumbnails and sound peaks, asked for once per file.
  const asked = useRef(new Set<Id>());
  useEffect(() => {
    if (!hasShell()) return;
    for (const m of saved.media) {
      if (asked.current.has(m.id) || !m.path) continue;
      asked.current.add(m.id);
      shell
        .preview(m.id)
        .then(pv => {
          const thumbs = pv.thumbs.map(p => mediaUrl(p)).filter((u): u is string => !!u);
          setPreviews(all => ({...all, [m.id]: {thumbs, every: pv.every, peaks: pv.peaks, peaksPerSecond: pv.peaksPerSecond}}));
        })
        .catch(() => asked.current.delete(m.id));
    }
  }, [saved.media]);
  const tileThumbs = Object.fromEntries(
    Object.entries(previews).flatMap(([id, pv]) => (pv.thumbs.length ? [[id, pv.thumbs[Math.min(2, pv.thumbs.length - 1)]!]] : [])),
  );

  /** Saves a changed copy of the project as one step, then selects `select`. Commits run one at a time. A
   *  function is given the newest project (with every earlier commit in it), for edits that come quickly one
   *  after another (marks, nudges); a project is compared with the one it was made from. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const commit = useCallback(
    (next: Project | ((latest: Project) => Project), select?: Id[]): Promise<boolean> => {
      const base = saved;
      const job = queue.current.then(async () => {
        const from = typeof next === 'function' ? session.latest.current : base;
        const edits = act.diff(from, typeof next === 'function' ? next(from) : next);
        if (!edits.length) return false;
        const ok = await session.edit(edits);
        if (ok && select) setSelection(select);
        return ok;
      });
      queue.current = job.catch(() => {});
      return job;
    },
    [saved, session],
  );

  /** Opens the export dialog; `range` starts it on the in-to-out part. */
  const openExport = useCallback(
    (range = false) => {
      if (!saved.clips.length) return notify('Add something to the timeline first.');
      playback.pause();
      setExportOpen(range ? 'range' : 'all');
    },
    [saved, playback, notify],
  );

  /** The playhead to the previous or next cut on the selected clip's track (or the main track). */
  const jumpCut = useCallback(
    (dir: 1 | -1) => {
      const track = saved.clips.find(c => c.id === sel[0])?.track ?? MAIN_TRACK;
      const t = act.nextCut(saved, track, playback.time, dir);
      if (t !== null) {
        playback.pause();
        playback.seek(t);
      }
    },
    [saved, sel, playback],
  );

  const run = useCallback(
    (action: TimelineAction) => {
      const t = playback.time;
      const first = sel[0];
      switch (action) {
        case 'mark-in':
        case 'mark-out':
          void commit(p => act.setRange(p, action === 'mark-in' ? 'in' : 'out', t));
          break;
        case 'clear-range':
          void commit(p => ({...p, range: undefined}));
          break;
        case 'go-in':
        case 'go-out': {
          const at = action === 'go-in' ? saved.range?.in : saved.range?.out;
          if (at != null) playback.seek(at);
          break;
        }
        case 'prev-cut':
        case 'next-cut':
          jumpCut(action === 'prev-cut' ? -1 : 1);
          break;
        case 'detach': {
          if (!first) return notify('Select a video clip first.');
          const r = act.detachAudio(saved, first);
          if (typeof r === 'string') notify(r);
          else void commit(r.project, r.select).then(ok => ok && notify('The sound is on its own track now'));
          break;
        }
        case 'fit-fill': {
          if (!first) return;
          const r = act.fitToFill(saved, first);
          if (typeof r === 'string') notify(r);
          else void commit(r).then(ok => ok && notify(`Fit to fill: ${r.clips.find(c => c.id === first)?.speed ?? 1}×`));
          break;
        }
        case 'export-range':
          if (!act.rangeSpan(saved)) return notify('Set an in and an out mark first (I and O).');
          openExport(true);
          break;
        case 'freeze': {
          const c = act.freezeTarget(saved, sel, t);
          if (!c) return notify('Move the playhead over a video clip to freeze its frame.');
          playback.pause();
          void (async () => {
            const at = (c.source_in ?? 0) + (t - c.start) * (c.speed ?? 1);
            const got = await session.freezeFrame(c.media!, at);
            if (!got) return;
            const r = act.freeze(got.project, c.id, t, got.still, magnet);
            if (await session.edit(act.diff(got.project, r.project))) {
              setSelection(r.select);
              notify('Frame frozen for 2 seconds');
            }
          })();
          break;
        }
        case 'split': {
          const r = act.split(saved, sel, t, magnet);
          if (typeof r === 'string') notify(r);
          else void commit(r.project, r.select);
          break;
        }
        case 'duplicate': {
          if (!sel.length) return;
          const r = act.duplicate(saved, sel, magnet);
          void commit(r.project, r.select);
          break;
        }
        case 'delete':
        case 'ripple-delete':
          if (sel.length) void commit(act.remove(saved, sel, action === 'ripple-delete', magnet), []);
          break;
        case 'trim-start':
        case 'trim-end': {
          const r = act.trimTo(saved, sel, t, action === 'trim-start' ? 'start' : 'end', magnet);
          if (typeof r === 'string') notify(r);
          else void commit(r.project).then(ok => ok && playback.seek(r.seek));
          break;
        }
        case 'marker':
          void commit(act.toggleMarker(saved, t));
          break;
        case 'mute-clip': {
          const list = saved.clips.filter(c => sel.includes(c.id));
          if (!list.length) return;
          const mute = !list[0]!.muted;
          void commit({...saved, clips: saved.clips.map(c => (sel.includes(c.id) ? {...c, muted: mute || undefined} : c))});
          break;
        }
        case 'copy':
        case 'cut': {
          const list = saved.clips.filter(c => sel.includes(c.id));
          if (!list.length) return;
          clipboard.current = structuredClone(list);
          notify(`${action === 'cut' ? 'Cut' : 'Copied'} ${list.length}`);
          if (action === 'cut') void commit(act.remove(saved, sel, false, magnet), []);
          break;
        }
        case 'paste': {
          if (!clipboard.current.length) return;
          const r = act.paste(saved, clipboard.current, t, magnet);
          void commit(r.project, r.select);
          break;
        }
        case 'paste-attributes': {
          const src = clipboard.current[0];
          if (!src) return notify('Copy a clip first (Ctrl+C).');
          if (!sel.length) return notify('Select the clips to paste onto.');
          setPasteAttrs(true);
          break;
        }
        case 'group': {
          const r = tools.group(saved, sel);
          if (typeof r === 'string') notify(r);
          else void commit(r.project).then(ok => ok && notify(r.message));
          break;
        }
        case 'ungroup': {
          const r = tools.ungroup(saved, sel);
          if (typeof r === 'string') notify(r);
          else void commit(r).then(ok => ok && notify('Ungrouped'));
          break;
        }
        case 'split-all': {
          const r = tools.splitAll(saved, t, magnet);
          if (typeof r === 'string') notify(r);
          else
            void commit(r.project, []).then(ok => ok && notify(`Split ${r.count} clip${r.count > 1 ? 's' : ''} on every track`));
          break;
        }
        case 'select-forward':
        case 'select-back': {
          const dir = action === 'select-forward' ? 1 : -1;
          const ids = tools.selectFrom(saved, t, dir);
          setSelection(ids);
          notify(`${ids.length} clip${ids.length === 1 ? '' : 's'} selected ${dir > 0 ? 'from the playhead on' : 'before the playhead'}`);
          break;
        }
        case 'swap-prev':
        case 'swap-next': {
          const r = tools.swap(saved, sel.at(-1), action === 'swap-prev' ? -1 : 1);
          if (typeof r === 'string') notify(r);
          else if (r) void commit(r).then(ok => ok && notify('Swapped'));
          break;
        }
        case 'select-all':
          setSelection(saved.clips.filter(c => !saved.tracks.find(x => x.id === c.track)?.locked).map(c => c.id));
          break;
      }
    },
    [saved, sel, magnet, playback, commit, notify, jumpCut, openExport],
  );

  // Library files dragged onto the timeline.
  useEffect(
    () =>
      onMediaDrop((media, target, t) => {
        const r = act.dropMedia(saved, media, target, t, magnet);
        if (typeof r === 'string') notify(r);
        else void commit(r.project, r.select);
      }),
    [saved, magnet, commit, notify],
  );

  const addToTimeline = useCallback(
    async (media: string) => {
      const clip = await session.addClip(media);
      if (clip) setSelection([clip]);
    },
    [session],
  );

  const addText = useCallback(
    ({dur = 3, ...fields}: TextFields) => {
      const track = saved.tracks.find(t => t.kind === 'text' && !t.locked);
      if (!track) return notify('There is no text track to put it on.', true);
      const clip: Clip = {id: act.newId(), track: track.id, start: act.freeSpot(saved, track.id, playback.time, dur), dur, ...fields};
      void commit({...saved, clips: [...saved.clips, clip]}, [clip.id]);
    },
    [saved, playback, commit, notify],
  );

  // A built-in sound effect at the playhead, on the first unlocked audio track: the file is made the first time.
  const addSound = useCallback(
    async (kind: string, wav: () => Promise<Uint8Array>) => {
      const name = sfxName(kind);
      const at = playback.time;
      let id = session.latest.current.media.find(m => m.name === name && m.kind === 'audio')?.id;
      if (!id) {
        const got = await session.addSound(name, await wav());
        if (!got) return;
        id = got.id;
      }
      const media = id;
      await commit(latest => {
        const r = act.dropMedia(latest, media, '', at, magnet);
        if (typeof r === 'string') {
          notify(r);
          return latest;
        }
        return r.project;
      });
    },
    [playback, session, commit, magnet, notify],
  );

  // Export: progress and the end come from the shell as events.
  useEffect(() => {
    const stopProgress = exporter.onProgress(done => setExporting(e => (e === null ? e : done)));
    const stopDone = exporter.onDone(done => {
      setExporting(null);
      if (done.cancelled) notify('Export cancelled');
      else if (done.error) notify(`The export failed: ${done.error}`, true);
      else notify(`Exported ${done.path.split(/[\\/]/).pop()}`);
    });
    return () => {
      stopProgress();
      stopDone();
    };
  }, [notify]);

  const startExport = useCallback(
    async (choice: ExportChoice) => {
      setExportOpen(false);
      const path = await pick.video(choice.name, choice.format);
      if (!path) return;
      setExporting(0);
      try {
        await exporter.start({width: choice.width, height: choice.height, fps: choice.fps, crf: choice.crf, path, range: choice.range});
      } catch (e) {
        setExporting(null);
        notify(String(e), true);
      }
    },
    [notify],
  );

  const saveFrame = useCallback(async () => {
    const png = await playback.framePng();
    if (!png) return;
    const path = await pick.frame(`${saved.name} ${timecode(playback.time, saved.fps).replace(/:/g, '.')}`);
    if (!path) return;
    try {
      await shell.saveFrame(path, new Uint8Array(await png.arrayBuffer()));
      notify('Frame saved');
    } catch (e) {
      notify(String(e), true);
    }
  }, [playback, saved, notify]);

  /** Import SRT or VTT: each cue becomes a caption in the project's caption look, as one step. */
  const importSubtitles = useCallback(async () => {
    const path = await pick.subtitles();
    if (!path) return;
    try {
      const cues = parseSubtitles(await shell.readSubtitles(path));
      if (!cues.length) return notify('That file has no captions in it.', true);
      const r = addCaptions(saved, cues, {look: projectLook(saved)});
      if (await commit(r.project)) notify(`${r.count} caption${r.count === 1 ? '' : 's'} added`);
    } catch (e) {
      notify(String(e), true);
    }
  }, [saved, commit, notify]);

  /** Export SRT: the project's captions written to a .srt file. */
  const exportSrt = useCallback(async () => {
    const text = toSrt(saved);
    if (!text) return notify('There are no captions to export yet.', true);
    const path = await pick.srt(saved.name);
    if (!path) return;
    try {
      await shell.saveSubtitles(path, text);
      notify('Captions exported');
    } catch (e) {
      notify(String(e), true);
    }
  }, [saved, notify]);

  /** Auto captions: the speech in every clip with sound, read on this computer, as captions in the project's
   *  look (one step, one undo). The project may change while it listens, so the newest one gets them. */
  const generateCaptions = useCallback(
    async (replace: boolean) => {
      const ids = [...new Set(soundSources(saved).map(s => s.media))];
      if (!ids.length) return notify('Add a video or sound with speech first.', true);
      const heard: Record<string, Word[]> = {};
      let code: string | undefined;
      try {
        for (const [i, id] of ids.entries()) {
          setListening({file: i, files: ids.length, done: 0, total: 1});
          const h = await speech.transcribe(id);
          heard[id] = h.words;
          code ??= h.code ?? undefined;
        }
      } catch (e) {
        if (String(e) !== 'cancelled') notify(String(e), true);
        return;
      } finally {
        setListening(null);
      }
      let count = 0;
      await commit(latest => {
        const r = addCaptions(latest, speechCues(latest, heard, code), {look: projectLook(latest), lang: code, replace});
        count = r.count;
        return r.project;
      });
      notify(count ? `${count} caption${count === 1 ? '' : 's'} added` : 'No speech was found.', !count);
    },
    [saved, commit, notify],
  );

  // The editor's shortcuts, as in the web editor (editor-input.js).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const fps = saved.fps;
      const plain = !mod && !e.altKey;
      const target = e.target as Element | null;
      let done = true;
      if (k === ',' && mod && !e.altKey) setSettingsOpen({});
      else if (k === ' ' && mod && e.shiftKey) {
        // Play in to out (the whole video without marks).
        const r = act.rangeSpan(saved);
        playback.playRange(r?.s ?? 0, r?.e ?? playback.end);
      } else if (k === ' ' && !mod) playback.toggle();
      else if (plain && k === 'l' && e.shiftKey) playback.setLoop(!playback.loop);
      else if (plain && k === 'j') playback.shuttle(-1);
      else if (plain && k === 'k') playback.shuttle(0);
      else if (plain && k === 'l') playback.shuttle(1);
      else if (k === 'home') playback.seek(0);
      else if (k === 'end') playback.seek(playback.end);
      else if (e.altKey && !mod && (k === 'arrowleft' || k === 'arrowright')) {
        // Held down, the key repeats faster than edits come back: each nudge builds on the last.
        const frames = (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 5 : 1);
        void commit(p => {
          const r = act.nudge(p, sel, frames, magnet);
          if (typeof r === 'string') notify(r);
          return typeof r === 'string' ? p : r;
        });
      } else if (!mod && !e.altKey && (k === 'arrowleft' || k === 'arrowright')) {
        // Arrow keys inside tab lists and sliders keep their own meaning.
        if (target?.closest?.('[role=tab], [role=separator]')) return;
        playback.pause();
        const step = (e.shiftKey ? 1 : 1 / fps) * (k === 'arrowleft' ? -1 : 1);
        playback.seek(Math.round((playback.time + step) * fps) / fps);
      } else if (plain && !e.shiftKey && (k === 'arrowup' || k === 'arrowdown')) {
        if (target?.closest?.('[role=tablist], [role=menu], summary, button')) return;
        jumpCut(k === 'arrowup' ? -1 : 1);
      } else if (plain && k === 'i') run(e.shiftKey ? 'go-in' : 'mark-in');
      else if (plain && k === 'o') run(e.shiftKey ? 'go-out' : 'mark-out');
      else if (e.altKey && !mod && k === 'x') run('clear-range');
      else if (mod && k === 'f') document.querySelector<HTMLButtonElement>('[data-timeline-find]:not(:disabled)')?.click(); else if ((k === 'delete' || k === 'backspace') && !mod && cutClip && !sel.length) {
        if (cutClip.trans) void commit(tools.setTransition(saved, cutClip.id, 'none'));
      } else if ((k === 'delete' || k === 'backspace') && !mod) run(e.shiftKey ? 'ripple-delete' : 'delete');
      else if (plain && k === 'q') run('trim-start');
      else if (plain && k === 'w') run('trim-end');
      else if (plain && k === 'm') run('marker');
      else if (plain && k === 'e' && e.shiftKey) void saveFrame();
      else if ((mod && k === 'z' && e.shiftKey) || (mod && k === 'y')) void session.redo();
      else if (mod && k === 'z') void session.undo();
      else if ((mod && e.shiftKey && !e.altKey && k === 'b') || (plain && e.shiftKey && k === 's')) run('split-all');
      else if ((mod && k === 'b') || (plain && !e.shiftKey && k === 's')) run('split');
      else if (plain && e.shiftKey && k === 'f') run('freeze');
      else if (mod && k === 'd') run('duplicate');
      else if (mod && k === 'c') run('copy');
      else if (mod && k === 'x') run('cut');
      else if (mod && e.altKey && k === 'v') run('paste-attributes');
      else if (mod && k === 'v') run('paste');
      else if (mod && !e.altKey && k === 'g') run(e.shiftKey ? 'ungroup' : 'group');
      else if (mod && e.altKey && (k === 'arrowleft' || k === 'arrowright')) run(k === 'arrowleft' ? 'swap-prev' : 'swap-next');
      else if (plain && k === 'a') run(e.shiftKey ? 'select-back' : 'select-forward');
      else if (mod && k === 'a') run('select-all');
      else if (k === 'escape' && sel.length) setSelection([]);
      else if (k === 'escape' && cutClip) selectCut(null);
      else done = false;
      if (done) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saved, sel, magnet, playback, session, run, commit, notify, saveFrame, jumpCut, cutClip, selectCut, setSelection]);

  const project = details(saved);

  return (
    <div className="shell app" id="app" data-rail="" data-focus="">
      <main className="canvas main" id="canvas">
        <div className="view" id="view" tabIndex={-1} data-screen="editor">
          <div className="no-head editor">
            <TopBar
              projectName={project.name}
              projectPath={snap.path}
              saving={session.saving}
              savedAt={snap.savedAt ? clock(snap.savedAt) : null}
              onExport={() => openExport()}
              exporting={exporting !== null}
              menu={session}
              onSettings={() => setSettingsOpen({})}
            />
            <div className="ed-editor-body">
              <div className="ed-workspace" data-layout={layout}>
                <MediaLibrary
                  project={saved}
                  selection={sel}
                  thumbs={tileThumbs}
                  onImport={session.importPicked}
                  onAdd={addToTimeline}
                  onRemove={id => void session.removeMedia(id)}
                  onTeach={path => setSettingsOpen({teach: path})}
                  onAddText={addText}
                  onAddSound={addSound}
                  onChangeClip={clip => void commit(act.replaceClip(saved, clip))}
                  onError={m => notify(m, true)}
                  onImportSubtitles={() => void importSubtitles()}
                  onExportSrt={() => void exportSrt()}
                  autoCaptions={{
                    status: speechStatus,
                    listening,
                    onGenerate: replace => void generateCaptions(replace),
                    onCancel: () => void speech.cancel(),
                  }}
                  onCaptionLook={look => {
                    const r = lookAll(saved, look);
                    if (r.count) void commit(r.project);
                    else notify('Add captions first, then pick their look.');
                  }}
                  cut={cutClip}
                  cutAudio={cutAudio}
                  onTransition={(type, everyCut) => {
                    if (everyCut) {
                      const kind = cutClip ? tools.cutKind(saved, cutClip) : 'video';
                      // the selected cut's length goes with it to every cut
                      const r = tools.transitionAll(saved, type, cutClip?.trans?.dur ?? startLength(type), kind);
                      if (r.count) void commit(r.project);
                      notify(tools.transitionNotice(type, r.count));
                    } else if (cutClip) void commit(tools.setTransition(saved, cutClip.id, type, cutClip.trans?.dur ?? startLength(type)));
                  }}
                />
                <Player
                  project={shown}
                  playback={playback}
                  selection={sel}
                  onSelect={setSelection}
                  onPreview={setPreviewClip}
                  onChange={clip => void commit(act.replaceClip(saved, clip)).then(() => setPreviewClip(null))}
                  onRatio={(width, height) => void commit({...saved, width, height})}
                  onSaveFrame={() => void saveFrame()}
                  exporting={exporting}
                  onCancelExport={() => void exporter.cancel()}
                />
                {cutClip ? (
                  <TransitionPanel
                    clip={cutClip}
                    onPreview={setPreviewClip}
                    onLength={dur => void commit(tools.setTransition(saved, cutClip.id, cutClip.trans?.type ?? 'none', dur))}
                  />
                ) : (
                <Inspector
                  project={project}
                  saved={saved}
                  playback={playback}
                  selection={sel}
                  onPreview={setPreviewClip}
                  onChange={clip =>
                    void commit(act.replaceClip(saved, clip)).then(() => setPreviewClip(null))
                  }
                  onFormat={(width, height, fps) => void commit({...saved, width, height, fps})}
                  onBackground={color => void commit(p => ({...p, background: color ?? undefined}))}
                  onSelectionAction={a => run(a)}
                />
                )}
                <Timeline
                  project={saved}
                  selection={sel}
                  onSelect={setSelection}
                  canUndo={snap.canUndo}
                  canRedo={snap.canRedo}
                  onUndo={session.undo}
                  onRedo={session.redo}
                  onAction={run}
                  onNotice={notify}
                  clipboard={clipboard.current.length}
                  copiedId={clipboard.current[0]?.id}
                  onEdit={session.edit}
                  playback={playback}
                  previews={previews}
                  cut={cutClip?.id ?? null}
                  onCut={selectCut}
                />
                <WorkspaceResizers layout={layout} aiOpen={aiOpen} />
              </div>
              {aiOpen && <Assistant project={saved} selection={sel} playhead={() => playback.time} onClose={() => setAiOpen(false)} onNotice={notify} onSettings={() => setSettingsOpen({page: 'ai'})} />}
            </div>
          </div>
        </div>
      </main>
      {pasteAttrs && clipboard.current[0] && (
        <PasteAttributes
          project={saved}
          source={clipboard.current[0]}
          count={sel.length}
          onClose={() => setPasteAttrs(false)}
          onPaste={groups => {
            setPasteAttrs(false);
            const r = tools.pasteAttributes(saved, clipboard.current[0]!, sel, groups, magnet);
            if (typeof r === 'string') notify(r);
            else {
              const done = () => notify(`Pasted onto ${r.count} clip${r.count > 1 ? 's' : ''}`);
              // Settings the same as the clip's already change nothing, and still say so (as the web does).
              if (!act.diff(saved, r.project).length) done();
              else void commit(r.project).then(ok => ok && done());
            }
          }}
        />
      )}
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} onNotice={notify} teach={settingsOpen.teach} start={settingsOpen.page} />}
      {exportOpen && (
        <ExportDialog
          project={saved}
          duration={playback.end}
          range={act.rangeSpan(saved)}
          onlyRange={exportOpen === 'range'}
          preview={() => document.querySelector<HTMLCanvasElement>('.ed-preview-canvas')}
          onClose={() => setExportOpen(false)}
          onExport={choice => void startExport(choice)}
          onCheck={range => {
            setExportOpen(false);
            openTimelineCheck(range, () => openExport(range));
          }}
        />
      )}
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
