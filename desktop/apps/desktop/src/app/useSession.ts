// The open project as the editor sees it: the latest snapshot from the shell, and the actions that change
// it. Every action goes to the shell (Rust), which applies it through the command bus, saves, and answers
// with the new snapshot. Errors become toasts. Outside the desktop app the editor shows an empty project.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {hasShell, onFilesDropped, pick, project} from '@/lib/ipc';
import {DEFAULT_FPS, MAIN_TRACK, type Edit, type Project, type Snapshot} from '@/types/project';

const empty: Project = {
  version: 1,
  id: 'new',
  name: 'Untitled project',
  width: 1280,
  height: 720,
  fps: DEFAULT_FPS,
  tracks: [
    {id: 't1', kind: 'text'},
    {id: MAIN_TRACK, kind: 'video'},
    {id: 'a1', kind: 'audio'},
  ],
  clips: [],
  media: [],
};

export const EMPTY: Snapshot = {project: empty, path: '', canUndo: false, canRedo: false, savedAt: null};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));


export function useSession(notify: (message: string, bad?: boolean) => void) {
  const [snap, setSnapState] = useState<Snapshot>(EMPTY);
  /** The newest project, set as soon as the shell answers (before React draws it): edits made in quick
   *  succession build on it rather than on the one on screen. */
  const latest = useRef(snap.project);
  const setSnap = useCallback((s: Snapshot) => {
    latest.current = s.project;
    setSnapState(s);
  }, []);
  /** How many changes are on their way to the shell (the bar says Saving… meanwhile). */
  const [pending, setPending] = useState(0);
  const name = useRef(snap.project.name);
  name.current = snap.project.name;

  /** Runs a call to the shell; its snapshot becomes the editor's state. */
  const run = useCallback(
    async (call: () => Promise<Snapshot>, writes = true): Promise<boolean> => {
      if (writes) setPending(n => n + 1);
      try {
        setSnap(await call());
        return true;
      } catch (e) {
        notify(message(e), true);
        return false;
      } finally {
        if (writes) setPending(n => n - 1);
      }
    },
    [notify, setSnap],
  );

  const importFiles = useCallback(
    async (paths: string[]) => {
      try {
        const got = await project.importMedia(paths);
        setSnap(got.snapshot);
        if (got.added.length) notify(got.added.length === 1 ? `Imported ${got.added[0]}` : `Imported ${got.added.length} files`);
        for (const s of got.skipped) notify(`${s.name}: ${s.reason}`, true);
      } catch (e) {
        notify(message(e), true);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!hasShell()) return;
    void run(project.get, false);
    return onFilesDropped(paths => void importFiles(paths));
  }, [run, importFiles]);

  const actions = useMemo(
    () => ({
      create: () => run(project.create, false),
      open: async () => {
        const path = await pick.project();
        if (path) await run(() => project.open(path), false);
      },
      saveCopy: async () => {
        const path = await pick.saveCopy(name.current);
        if (!path) return;
        try {
          await project.saveCopy(path);
          notify('Saved a copy');
        } catch (e) {
          notify(message(e), true);
        }
      },
      rename: (to: string) => run(() => project.rename(to)),
      /** Recent projects (none when the shell cannot list them). */
      recent: async () => {
        try {
          return await project.recent();
        } catch (e) {
          notify(message(e), true);
          return [];
        }
      },
      openPath: (path: string) => run(() => project.open(path), false),
      importPicked: async () => {
        const paths = await pick.media();
        if (paths) await importFiles(paths);
      },
      importFiles,
      /** Adds the frame `at` seconds into a video to the library; answers the project and the picture's id. */
      freezeFrame: async (media: string, at: number): Promise<{project: Snapshot['project']; still: string} | null> => {
        try {
          const got = await project.freeze(media, at);
          setSnap(got.snapshot);
          const name = got.added[0];
          const still = got.snapshot.project.media.find(m => m.name === name);
          return still ? {project: got.snapshot.project, still: still.id} : null;
        } catch (e) {
          notify(message(e), true);
          return null;
        }
      },
      /** Adds a made sound effect to the library; answers the project and the file's id. */
      addSound: async (name: string, wav: Uint8Array): Promise<{project: Snapshot['project']; id: string} | null> => {
        try {
          const got = await project.addSound(name, wav);
          setSnap(got.snapshot);
          const m = got.snapshot.project.media.find(x => x.name === name);
          return m ? {project: got.snapshot.project, id: m.id} : null;
        } catch (e) {
          notify(message(e), true);
          return null;
        }
      },
      /** Puts a library item at the end of its track; answers the new clip's id. */
      addClip: async (media: string): Promise<string | null> => {
        try {
          const got = await project.addClip(media);
          setSnap(got.snapshot);
          return got.clip;
        } catch (e) {
          notify(message(e), true);
          return null;
        }
      },
      removeClip: (id: string) => run(() => project.removeClip(id)),
      edit: (commands: Edit[]) => run(() => project.edit(commands)),
      removeMedia: (id: string) => run(() => project.removeMedia(id)),
      undo: () => run(project.undo),
      redo: () => run(project.redo),
    }),
    [run, importFiles, notify, setSnap],
  );

  // Saving… shows only when a change takes a moment to be written, so quick edits do not make the bar blink.
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!pending) return setSaving(false);
    const t = setTimeout(() => setSaving(true), 150);
    return () => clearTimeout(t);
  }, [pending]);
  return {snap, latest, saving, ...actions};
}
