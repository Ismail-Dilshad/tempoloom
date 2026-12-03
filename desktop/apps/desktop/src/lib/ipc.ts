// The typed bridge to the Rust shell. Every call the interface makes to the engine goes through here,
// so the rest of the code never calls `invoke` with a bare string. In a plain browser (vite dev without
// Tauri) the calls answer null, so the interface still opens for design work.
import {convertFileSrc, invoke, isTauri} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import {getCurrentWebview} from '@tauri-apps/api/webview';
import {LogicalSize, currentMonitor, getCurrentWindow} from '@tauri-apps/api/window';
import {open as openDialog, save as saveDialog} from '@tauri-apps/plugin-dialog';
import type {Edit, Imported, Snapshot, Word} from '@/types/project';

export interface AppInfo {
  version: string;
  projectFormat: number;
  editorTools: number;
}

export async function appInfo(): Promise<AppInfo | null> {
  if (!isTauri()) return null;
  return invoke<AppInfo>('app_info');
}

// The window: full screen, or one fixed window size; it never resizes by hand. The top bar is its title bar;
// on Windows and Linux the interface draws Minimize, the size button and Close, macOS shows its own. In a
// plain browser these do nothing.

/** macOS keeps its native traffic-light buttons; elsewhere the interface draws the window buttons. */
export const nativeWindowButtons = typeof navigator !== 'undefined' && /Macintosh|Mac OS X/.test(navigator.userAgent);

/** A project in Recent projects. */
export interface RecentProject {
  path: string;
  name: string;
  /** When its file last changed (milliseconds since 1970). */
  updated: number;
}

/** The window's size out of full screen: big and fixed, made smaller only to fit a small screen. */
export const WINDOW_SIZE = {width: 1800, height: 1000, screenShare: 0.95};

/** The window opens full screen (tauri.conf.json); the size button switches it to the one fixed window size
 *  and back. It cannot be resized by hand. */
export const windowControls = {
  minimize: () => (isTauri() ? getCurrentWindow().minimize() : Promise.resolve()),
  isFullscreen: () => (isTauri() ? getCurrentWindow().isFullscreen() : Promise.resolve(true)),
  /** Full screen, or the fixed window size, centred. */
  setFullscreen: async (on: boolean) => {
    if (!isTauri()) return;
    const w = getCurrentWindow();
    if (on) return w.setFullscreen(true);
    await w.setFullscreen(false);
    const screen = await currentMonitor();
    const fit = (want: number, room: number) => Math.round(Math.min(want, room * WINDOW_SIZE.screenShare));
    const scale = screen?.scaleFactor ?? 1;
    const room = screen ? screen.workArea.size : {width: Infinity, height: Infinity};
    await w.setSize(new LogicalSize(fit(WINDOW_SIZE.width, room.width / scale), fit(WINDOW_SIZE.height, room.height / scale)));
    await w.center();
  },
  close: () => (isTauri() ? getCurrentWindow().close() : Promise.resolve()),
  /** The window's title (the taskbar shows it). */
  setTitle: (title: string) => (isTauri() ? getCurrentWindow().setTitle(title) : Promise.resolve()),
};

// The open project. The shell keeps it (Rust, src-tauri/src/session.rs) and saves it after every change;
// each call answers with the new state. In a plain browser there is no shell: `project` is null there and
// the editor shows an empty project.


export const hasShell = () => isTauri();

export const project = {
  get: () => invoke<Snapshot>('project_get'),
  create: () => invoke<Snapshot>('project_new'),
  open: (path: string) => invoke<Snapshot>('project_open', {path}),
  saveCopy: (path: string) => invoke<void>('project_save_copy', {path}),
  /** The projects worked on lately, newest first (the main menu's Recent projects). */
  recent: () => invoke<RecentProject[]>('project_recent'),
  rename: (name: string) => invoke<Snapshot>('project_rename', {name}),
  importMedia: (paths: string[]) => invoke<Imported>('media_import', {paths}),
  removeMedia: (id: string) => invoke<Snapshot>('media_remove', {id}),
  addClip: (media: string) => invoke<{clip: string; snapshot: Snapshot}>('clip_add', {media}),
  removeClip: (id: string) => invoke<Snapshot>('clip_remove', {id}),
  /** Timeline edits applied as one step (one undo). */
  edit: (commands: Edit[]) => invoke<Snapshot>('edit', {commands}),
  /** Thumbnails (file paths) and sound peaks for a library file, made once and cached. */
  preview: (id: string) => invoke<{thumbs: string[]; every: number; peaks: number[]; peaksPerSecond: number}>('media_preview', {id}),
  /** Freeze frame: the frame `at` seconds into a video, added to the library as a picture. */
  freeze: (id: string, at: number) => invoke<Imported>('media_freeze', {id, at}),
  /** A made sound effect (WAV bytes) saved beside the app's data and added to the library as `name`. */
  addSound: (name: string, wav: Uint8Array) => invoke<Imported>('media_sound', {name, wav: Array.from(wav)}),
  /** Check timeline: the library files whose file cannot be found. */
  missingMedia: () => invoke<string[]>('media_missing'),
  /** The project's cover (JPEG bytes, kept beside its file), or null. */
  cover: async (): Promise<Uint8Array | null> => {
    const b = await invoke<number[] | null>('cover_get');
    return b ? new Uint8Array(b) : null;
  },
  setCover: (jpeg: Uint8Array | null) => invoke<void>('cover_set', {jpeg: jpeg ? Array.from(jpeg) : null}),
  /** Download cover: the cover written to a .jpg file. */
  saveCover: (path: string) => invoke<void>('cover_save', {path}),
  saveFrame: (path: string, png: Uint8Array) => invoke<void>('frame_save', {path, png: Array.from(png)}),
  /** A subtitle file's text (.srt or .vtt). */
  readSubtitles: (path: string) => invoke<string>('subtitles_read', {path}),
  /** Export SRT: the captions written to a .srt file. */
  saveSubtitles: (path: string, text: string) => invoke<void>('subtitles_save', {path, text}),
  undo: () => invoke<Snapshot>('undo'),
  redo: () => invoke<Snapshot>('redo'),
};

const MEDIA_FILES = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
const PROJECT_FILES = [{name: 'Project', extensions: ['json']}];

/** The system's file pickers. Each answers null when cancelled (or outside the desktop app). */
export const pick = {
  media: async (): Promise<string[] | null> => {
    if (!isTauri()) return null;
    const got = await openDialog({multiple: true, title: 'Import media', filters: [{name: 'Videos, photos and audio', extensions: MEDIA_FILES}]});
    return got && got.length ? got : null;
  },
  project: async (): Promise<string | null> => (isTauri() ? openDialog({title: 'Open project', filters: PROJECT_FILES}) : null),
  frame: async (name: string): Promise<string | null> =>
    isTauri() ? saveDialog({title: 'Save frame', defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'frame'}.png`, filters: [{name: 'PNG picture', extensions: ['png']}]}) : null,
  video: async (name: string, format = 'mp4'): Promise<string | null> =>
    isTauri()
      ? saveDialog({
          title: 'Export',
          defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'video'}.${format}`,
          filters: [{name: `${format.toUpperCase()} file`, extensions: [format]}],
        })
      : null,
  cover: async (name: string): Promise<string | null> =>
    isTauri() ? saveDialog({title: 'Download cover', defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'project'} - cover.jpg`, filters: [{name: 'JPEG picture', extensions: ['jpg']}]}) : null,
  subtitles: async (): Promise<string | null> =>
    isTauri() ? openDialog({title: 'Import subtitles', filters: [{name: 'Subtitles', extensions: ['srt', 'vtt']}]}) : null,
  srt: async (name: string): Promise<string | null> =>
    isTauri() ? saveDialog({title: 'Export SRT', defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'captions'}.srt`, filters: [{name: 'SubRip subtitles', extensions: ['srt']}]}) : null,
  saveCopy: async (name: string): Promise<string | null> =>
    isTauri() ? saveDialog({title: 'Save a copy', defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'project'}.json`, filters: PROJECT_FILES}) : null,
  brainOut: async (): Promise<string | null> =>
    isTauri() ? saveDialog({title: 'Export the brain', defaultPath: 'CuteCut brain.json', filters: [{name: 'Brain file', extensions: ['json']}]}) : null,
  teachVideo: async (): Promise<string | null> =>
    isTauri() ? openDialog({title: 'Teach the brain from a video', filters: [{name: 'Videos', extensions: ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi']}]}) : null,
  brainIn: async (): Promise<string | null> => (isTauri() ? openDialog({title: 'Import a brain', filters: [{name: 'Brain file', extensions: ['json']}]}) : null),
};

/** Files dropped on the window from outside (the system's drag and drop). Returns a stop function. */
export function onFilesDropped(fn: (paths: string[]) => void): () => void {
  if (!isTauri()) return () => {};
  const stop = getCurrentWebview().onDragDropEvent(e => {
    if (e.payload.type === 'drop' && e.payload.paths.length) fn(e.payload.paths);
  });
  return () => void stop.then(f => f());
}

/** The address the window plays a media file from (the asset protocol; the shell allows each project's
 *  files). Null outside the desktop app. */
export function mediaUrl(path: string): string | null {
  return isTauri() ? convertFileSrc(path) : null;
}

/** What an export makes: the size in pixels, frames a second, x264 quality (lower is better), and where. */
export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
  crf: number;
  path: string;
  /** Only this part of the timeline, in seconds (the in and out marks). */
  range?: [number, number] | null;
}
export interface ExportDone {
  path: string;
  error: string | null;
  cancelled: boolean;
}

/** Export to MP4 with FFmpeg in the shell: one at a time, with progress (0..1) and an end event. */
export const exporter = {
  /** Starts it; answers the video's length in seconds. */
  start: (settings: ExportSettings) => invoke<number>('export_start', {settings}),
  cancel: () => invoke<void>('export_cancel'),
  onProgress(fn: (done: number) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<number>('export-progress', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
  onDone(fn: (done: ExportDone) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<ExportDone>('export-done', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
};

/** Whether speech can be read on this computer (the helper, its runtime and a model). */
export interface SpeechStatus {
  runtime: boolean;
  model: string | null;
  downloadMb: number;
  modelDir: string;
  error: string | null;
}

/** What was heard in a file: its words, timed in the file, and a guess at the language. */
export interface Heard {
  text: string;
  words: Word[];
  code: string | null;
}

/** Captions from speech, read on this computer by the Python helper: one file at a time, with progress. */
export const speech = {
  status: () => invoke<SpeechStatus>('speech_status'),
  transcribe: (media: string) => invoke<Heard>('speech_transcribe', {media}),
  cancel: () => invoke<void>('speech_cancel'),
  /** Pieces read so far of the file being read. */
  onProgress(fn: (p: {done: number; total: number}) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<{done: number; total: number}>('speech-progress', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
};

// The brain (tl-brain, Settings → Brain): what the AI knows about editing and motion, on this computer.
export type BrainDomain = 'editing' | 'motion' | 'both';
export type BrainKind = 'principle' | 'technique' | 'style' | 'rule' | 'preference' | 'recipe' | 'avoid' | 'fact';
export type BrainSource =
  | {kind: 'starter'}
  | {kind: 'note'}
  | {kind: 'video'; name: string}
  | {kind: 'link'; url: string; title: string | null}
  | {kind: 'edit'; project: string};
export interface BrainItem {
  id: string;
  domain: BrainDomain;
  kind: BrainKind;
  title: string;
  body: string;
  tags: string[];
  source: BrainSource;
  created: number;
  updated: number;
}
export interface BrainDraft {
  domain: BrainDomain;
  kind: BrainKind;
  title: string;
  body: string;
  tags?: string[];
}
export interface BrainFilter {
  query?: string;
  domain?: 'editing' | 'motion';
  mine?: boolean;
}
export interface BrainStats {
  total: number;
  starter: number;
  learned: number;
  editing: number;
  motion: number;
  paused: boolean;
}

export const brain = {
  list: (filter: BrainFilter) => invoke<BrainItem[]>('brain_list', {filter}),
  stats: () => invoke<BrainStats>('brain_stats'),
  add: (draft: BrainDraft) => invoke<BrainItem>('brain_add', {draft}),
  update: (id: string, draft: BrainDraft) => invoke<BrainItem>('brain_update', {id, draft}),
  remove: (id: string) => invoke<void>('brain_remove', {id}),
  pause: (paused: boolean) => invoke<void>('brain_pause', {paused}),
  reset: () => invoke<void>('brain_reset'),
  exportTo: (path: string) => invoke<void>('brain_export', {path}),
  importFrom: (path: string) => invoke<number>('brain_import', {path}),
  /** Saves the lessons you chose to keep, all from one video; answers how many. */
  learn: (lessons: BrainDraft[], source: BrainSource) => invoke<number>('brain_learn', {lessons, source}),
};

// Teaching the brain from a video (a file on this computer, or a pasted link from almost any video site fetched
// as a small copy by the Python helper, studied with FFmpeg) or from your own edit, as lessons you review; with
// a prompt, the AI from Settings → AI Models adds lessons about it. Nothing is saved until you choose.
/** `browser`: whose sign-in fetches a link that needs one (only when you turned that on). */
export type TeachMaterial = {kind: 'file'; path: string} | {kind: 'link'; url: string; browser?: string | null};
/** Browsers whose sign-in can fetch a video that needs one. */
export type SignInBrowser = 'firefox' | 'chrome' | 'edge' | 'brave';
/** What a pasted link is, before anything is fetched. */
export interface LinkInfo {
  url: string;
  page: string;
  title: string;
  creator: string | null;
  site: string | null;
  duration: number | null;
  size: number | null;
  thumbnail: string | null;
  license: string | null;
}
/** A lesson to review: what would be saved, the measurements behind it, and the title of what it would
 * replace (learned before from the same video or edit). */
export interface Lesson {
  draft: BrainDraft;
  why: string;
  replaces?: string;
}
/** A studied video or edit. With a prompt, the AI's lessons for it come first (tagged `asked`); `note` says
 * why it wrote none. */
export interface Taught {
  name: string;
  source: BrainSource;
  lessons: Lesson[];
  prompt?: string;
  note?: string;
}
/** Fetching a link, watching, listening, then (with a prompt) the AI writing lessons for it. */
export type TeachStage = 'download' | 'picture' | 'sound' | 'writing';

export const teach = {
  linkInfo: (url: string, browser?: SignInBrowser | null) => invoke<LinkInfo>('teach_link_info', {url, browser: browser ?? null}),
  /** `prompt`: what you want to learn from it, for the AI to write lessons about. */
  study: (material: TeachMaterial, prompt?: string) => invoke<Taught>('teach_study', {material, prompt: prompt || null}),
  /** The habits the open project shows (your own edit). */
  edit: (prompt?: string) => invoke<Taught>('teach_edit', {prompt: prompt || null}),
  cancel: () => invoke<void>('teach_cancel'),
  /** Where the study is: its stage, and how much is downloaded (percent) while fetching a link. */
  onProgress(fn: (p: {stage: TeachStage; percent: number | null}) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<{stage: TeachStage; percent: number | null}>('teach-progress', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
};

// Ask AI's answers (Settings → AI Models): Ollama on this computer by default, or Claude with your own key (kept in
// Windows Credential Manager; the window never sees it again). An answer streams as pieces, then ends.
export type AiProvider = 'ollama' | 'claude' | 'compatible';
export interface AiConnection {
  base: string;
  model: string;
  protocol: 'chatCompletions' | 'responses';
}
export interface AiSettings {
  provider: AiProvider;
  /** Empty: the best model installed. */
  ollamaModel: string;
  ollamaUrl: string;
  claudeModel: string;
  apiBase: string;
  apiModel: string;
  apiConnection?: string;
  connections?: Record<string, AiConnection>;
}
/** A model Ollama has: on this computer, or run by Ollama's cloud. */
export interface LocalModel {
  name: string;
  cloud: boolean;
  size: number | null;
  about: string;
}
export interface AiSetup {
  settings: AiSettings;
  keySet: boolean;
  apiKeySet: boolean;
  connectedEndpoints?: string[];
  claudeModels: [string, string][];
}
export interface AiStatus {
  provider: AiProvider;
  ready: boolean;
  model: string | null;
  /** The conversation stays on this computer. */
  local: boolean;
  problem: string | null;
  models: LocalModel[];
}
export interface AiTurn {
  role: 'user' | 'assistant';
  text: string;
}
/** What the brain lent an answer. */
export interface AiUsed {
  id: string;
  title: string;
}
export interface AiAsk {
  id: string;
  turns: AiTurn[];
  /** What the message points at, in words. */
  references: string[];
  selection: string[];
  playhead: number;
}

export const ai = {
  setup: () => invoke<AiSetup>('ai_setup'),
  save: (settings: AiSettings) => invoke<AiSettings>('ai_settings_set', {settings}),
  setKey: (key: string, endpoint?: string) => invoke<void>('ai_key_set', {key, endpoint}),
  clearKey: (endpoint?: string) => invoke<void>('ai_key_clear', {endpoint}),
  /** Who would answer now; outside the desktop app, nobody. */
  status: async (provider?: AiProvider, connection?: string): Promise<AiStatus> =>
    isTauri()
      ? invoke<AiStatus>('ai_status', {provider, connection})
      : {provider: 'ollama', ready: false, model: null, local: true, problem: 'The AI answers in the CuteCut desktop app.', models: []},
  chat: (ask: AiAsk) => invoke<void>('ai_chat', {...ask}),
  cancel: (id: string) => invoke<void>('ai_cancel', {id}),
  onPiece(fn: (p: {id: string; text: string}) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<{id: string; text: string}>('ai-piece', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
  onDone(fn: (p: {id: string; error: string | null; used: AiUsed[]}) => void): () => void {
    if (!isTauri()) return () => {};
    const stop = listen<{id: string; error: string | null; used: AiUsed[]}>('ai-done', e => fn(e.payload));
    return () => void stop.then(f => f());
  },
};
