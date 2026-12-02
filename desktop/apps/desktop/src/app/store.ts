// The editor's view state in one place (a Zustand store): what is selected, which panels are open, the
// timeline's magnet and snap, the clip being previewed, the media thumbnails, export and speech progress.
// The project itself is not here: it lives in the Rust engine and arrives as snapshots (useSession).
// Components read only the pieces they need, e.g. `useEditor(s => s.aiOpen)`, and re-render only when those
// pieces change; outside React, `useEditor.getState()` reads it and its setters change it.
import {create} from 'zustand';
import {savedLayout, saveLayout, type Layout} from '@/features/topbar/bar';
import type {SpeechStatus} from '@/lib/ipc';
import type {MediaPreview} from '@/features/timeline/Timeline';
import type {Clip, Id} from '@/types/project';

/** How far a reading of speech is: the file among the files, and the pieces of it. */
export interface Listening {
  file: number;
  files: number;
  done: number;
  total: number;
}

/** A new value, or a change of the one there (as React's setState takes). */
type Next<T> = T | ((prev: T) => T);

interface EditorState {
  /** The selected clips. Selecting clips clears the selected cut, and the other way. */
  selection: Id[];
  /** The selected cut: the clip after it (the web's selected join). */
  cutId: Id | null;
  /** The Ask AI drawer (closed until asked for). */
  aiOpen: boolean;
  /** The workspace layout, remembered between launches. */
  layout: Layout;
  /** The export dialog: the whole video or the part between In and Out. */
  exportOpen: false | 'all' | 'range';
  /** How far the running export is (0..1); null when none runs. */
  exporting: number | null;
  /** Whether this computer can read speech for captions. */
  speechStatus: SpeechStatus | null;
  listening: Listening | null;
  /** The main track closes gaps; edges snap to each other and to markers. */
  magnet: boolean;
  snap: boolean;
  /** A clip being changed (a slider moving) shows its new look before it is saved. */
  previewClip: Clip | null;
  previews: Record<Id, MediaPreview>;
  /** Paste attributes… is open (Ctrl+Alt+V). */
  pasteAttrs: boolean;

  setSelection: (ids: Id[]) => void;
  selectCut: (id: Id | null) => void;
  setAiOpen: (open: Next<boolean>) => void;
  setLayout: (layout: Layout) => void;
  setExportOpen: (open: EditorState['exportOpen']) => void;
  setExporting: (at: Next<number | null>) => void;
  setSpeechStatus: (status: SpeechStatus | null) => void;
  setListening: (l: Next<Listening | null>) => void;
  setMagnet: (on: boolean) => void;
  setSnap: (on: boolean) => void;
  setPreviewClip: (clip: Clip | null) => void;
  setPreviews: (p: Next<Record<Id, MediaPreview>>) => void;
  setPasteAttrs: (open: boolean) => void;
  /** The timeline shows times to the millisecond (and places sound clips to it); off: whole frames. Remembered. */
  ms: boolean;
  setMs: (on: boolean) => void;
}

const MS_KEY = 'cutecut.timeline.ms';
const savedMs = () => {
  try {
    return localStorage.getItem(MS_KEY) === '1';
  } catch {
    return false;
  }
};

const resolve = <T>(next: Next<T>, prev: T): T => (typeof next === 'function' ? (next as (p: T) => T)(prev) : next);

/** The state a new window starts with (also what tests go back to). */
export const initialEditor = () => ({
  selection: [] as Id[],
  cutId: null,
  aiOpen: false,
  layout: savedLayout(),
  exportOpen: false as const,
  exporting: null,
  speechStatus: null,
  listening: null,
  magnet: true,
  snap: true,
  previewClip: null,
  previews: {},
  pasteAttrs: false,
  ms: savedMs(),
});

export const useEditor = create<EditorState>()(set => ({
  ...initialEditor(),
  setSelection: ids => set({selection: ids, cutId: null}),
  selectCut: id => set(s => ({cutId: id, selection: id ? [] : s.selection})),
  setAiOpen: open => set(s => ({aiOpen: resolve(open, s.aiOpen)})),
  setLayout: layout => {
    saveLayout(layout);
    set({layout});
  },
  setExportOpen: exportOpen => set({exportOpen}),
  setExporting: at => set(s => ({exporting: resolve(at, s.exporting)})),
  setSpeechStatus: speechStatus => set({speechStatus}),
  setListening: l => set(s => ({listening: resolve(l, s.listening)})),
  setMagnet: magnet => set({magnet}),
  setSnap: snap => set({snap}),
  setPreviewClip: previewClip => set({previewClip}),
  setPreviews: p => set(s => ({previews: resolve(p, s.previews)})),
  setPasteAttrs: pasteAttrs => set({pasteAttrs}),
  setMs: ms => {
    try {
      localStorage.setItem(MS_KEY, ms ? '1' : '0');
    } catch {
      // not remembered, still on for now
    }
    set({ms});
  },
}));

/** Back to a new window's state (tests). */
export const resetEditor = () => useEditor.setState(initialEditor());
