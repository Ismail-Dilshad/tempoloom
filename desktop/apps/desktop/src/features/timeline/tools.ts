// The timeline's editing tools beyond the basic edits, as in the web editor: paste attributes, groups, label
// colours, swap, split all, select from the playhead, dynamic zoom and split screen. Each takes the project
// and returns a changed copy (or a message saying why it could not), like the edits in actions.ts.
import {MAIN_TRACK, type Clip, type Id, type Project} from '@/types/project';
import {valueAt, type KfKey} from '@/features/player/keyframes';
import {newId, packMain, regroup, split} from './actions';

export {regroup};

const copy = (p: Project): Project => structuredClone(p);
const locked = (p: Project, c: Clip) => !!p.tracks.find(t => t.id === c.track)?.locked;
const end = (c: Clip) => c.start + c.dur;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mediaOf = (p: Project, c: Clip) => (c.media ? p.media.find(m => m.id === c.media) : undefined);
/** Sound only: a sound file, or a clip on a sound track (a video's detached sound). */
export const isAudio = (p: Project, c: Clip) => mediaOf(p, c)?.kind === 'audio' || p.tracks.find(t => t.id === c.track)?.kind === 'audio';

/** The clip colours (the web editor's ED_LABELS names, kept in the project), in quiet muted tones: the name, its
 *  label and colour. */
export const LABELS: [string, string, string][] = [
  ['red', 'Red', '#c46a64'],
  ['orange', 'Orange', '#c58d5c'],
  ['yellow', 'Yellow', '#c2ab6a'],
  ['green', 'Green', '#76a383'],
  ['teal', 'Teal', '#64a09a'],
  ['blue', 'Blue', '#6d8cc4'],
  ['purple', 'Purple', '#9480c4'],
  ['pink', 'Pink', '#bb7aa3'],
];
export const labelColour = (name?: string) => LABELS.find(l => l[0] === name)?.[2];

/** Sets (or with null takes away) the label colour of the clips on unlocked tracks. */
export function setLabel(p: Project, ids: Id[], label: string | null): Project | string {
  const list = p.clips.filter(c => ids.includes(c.id) && !locked(p, c));
  if (!list.length) return 'Select a clip to label it.';
  const next = copy(p);
  for (const c of next.clips)
    if (list.some(x => x.id === c.id)) {
      if (label) c.label = label;
      else delete c.label;
    }
  return next;
}

// ---------- groups ----------

/** The clips a click selects: the clip and, when it is grouped, every clip of its group (Alt: the clip alone). */
export function withMates(p: Project, id: Id, alone = false): Id[] {
  const c = p.clips.find(x => x.id === id);
  return c?.group && !alone ? p.clips.filter(o => o.group === c.group).map(o => o.id) : [id];
}

/** Ctrl+G: the selected clips (two or more) become a group. */
export function group(p: Project, ids: Id[]): {project: Project; message: string} | string {
  const list = p.clips.filter(c => ids.includes(c.id));
  if (list.length < 2) return 'Select two or more clips to group them.';
  const next = copy(p);
  const g = newId();
  for (const c of next.clips) if (ids.includes(c.id)) c.group = g;
  return {project: next, message: `Grouped ${list.length} clips`};
}

/** Ctrl+Shift+G: the selected clips leave their groups. */
export function ungroup(p: Project, ids: Id[]): Project | string {
  if (!p.clips.some(c => ids.includes(c.id) && c.group)) return 'Nothing selected is grouped.';
  const next = copy(p);
  for (const c of next.clips) if (ids.includes(c.id)) delete c.group;
  return next;
}

// ---------- paste attributes ----------

export type AttrGroup = 'transform' | 'opacity' | 'colour' | 'effects' | 'speed' | 'audio' | 'keyframes' | 'text';

/** The dialog's rows, as the web editor's: each group, its label, and whether the copied clip has it. */
export function attrGroups(p: Project, src: Clip): {id: AttrGroup; label: string; has: boolean}[] {
  return [
    {id: 'transform', label: 'Position, size, rotation, crop', has: !isAudio(p, src)},
    {id: 'opacity', label: 'Opacity and blend', has: true},
    {id: 'colour', label: 'Colour (adjustments, grade, look)', has: !!src.adj},
    {id: 'effects', label: 'Green screen and mask', has: false},
    {id: 'speed', label: 'Speed and speed curve', has: !!src.media},
    {id: 'audio', label: 'Volume, loudness, ducking, fades', has: !!src.media},
    {id: 'keyframes', label: 'Keyframes', has: !!src.keyframes && Object.keys(src.keyframes).length > 0},
    {id: 'text', label: 'Text style and caption look', has: src.text !== undefined},
  ];
}

const POSITION_KEYS = new Set(['x', 'y', 'scale', 'rotation']);

/** Ctrl+Alt+V: the copied clip's settings, by group, onto every selected clip of a kind that has them. */
export function pasteAttributes(p: Project, src: Clip, ids: Id[], groups: Partial<Record<AttrGroup, boolean>>, magnet: boolean): {project: Project; count: number} | string {
  const list = p.clips.filter(c => ids.includes(c.id) && c.id !== src.id);
  if (!list.length) return 'Select the clips to paste onto.';
  if (list.some(c => locked(p, c))) return 'This track is locked.';
  const next = copy(p);
  const cp = <T,>(v: T): T => (v === undefined ? v : structuredClone(v));
  const bag = (c: Clip) => c as unknown as Record<string, unknown>;
  const set = (c: Clip, keys: string[]) => {
    for (const k of keys) {
      const v = bag(src)[k];
      if (v === undefined) delete bag(c)[k];
      else bag(c)[k] = cp(v);
    }
  };
  let count = 0;
  for (const o of list) {
    const c = next.clips.find(x => x.id === o.id)!;
    const visual = !isAudio(p, c);
    if (groups.transform && visual && !c.position_locked) set(c, ['scale', 'x', 'y', 'rotation', 'flip_h', 'flip_v', 'crop']);
    if (groups.opacity && visual) set(c, ['opacity']);
    if (groups.colour && visual && c.text === undefined) set(c, ['adj']);
    if (groups.speed && c.media && src.media) {
      const span = c.dur * (c.speed ?? 1);
      const speed = src.speed ?? 1;
      if (speed === 1) delete c.speed;
      else c.speed = speed;
      c.dur = Math.max(0.1, r3(span / speed));
    }
    if (groups.audio && c.media) set(c, ['volume', 'muted', 'fade_in', 'fade_out']);
    if (groups.text && c.text !== undefined && src.text !== undefined)
      set(c, ['size', 'color', 'stroke', 'stroke_color', 'shadow', 'text_box', 'box_color', 'align', 'upper']);
    if (groups.keyframes && src.keyframes) {
      const ok = new Set<string>([...(visual ? ['x', 'y', 'scale', 'rotation', 'opacity'] : []), ...(c.media ? ['volume'] : [])]);
      const kept = c.position_locked ? Object.fromEntries(Object.entries(c.keyframes ?? {}).filter(([k]) => POSITION_KEYS.has(k))) : {};
      for (const [k, f] of Object.entries(src.keyframes))
        if (ok.has(k) && !(c.position_locked && POSITION_KEYS.has(k))) kept[k] = f.filter(x => x.t <= c.dur).map(x => ({...x}));
      if (Object.keys(kept).length) c.keyframes = kept;
      else delete c.keyframes;
    }
    const fi = Math.min(c.fade_in ?? 0, c.dur / 2);
    const fo = Math.min(c.fade_out ?? 0, c.dur / 2);
    if (fi) c.fade_in = fi;
    else delete c.fade_in;
    if (fo) c.fade_out = fo;
    else delete c.fade_out;
    count++;
  }
  // A clip that got longer (a slower speed) pushes the clips after it along, so none overlap.
  for (const t of next.tracks) {
    const on = next.clips.filter(c => c.track === t.id).sort((a, b) => a.start - b.start);
    for (let i = 1; i < on.length; i++) if (on[i]!.start < end(on[i - 1]!) - 1e-6) on[i]!.start = r3(end(on[i - 1]!));
  }
  return {project: magnet ? packMain(next) : next, count};
}

// ---------- moving clips about ----------

/** Ctrl+Alt+← / →: swaps the clip with the one before or after it on its track, keeping the gap between them. */
export function swap(p: Project, id: Id | undefined, dir: -1 | 1): Project | string | null {
  const c = id ? p.clips.find(x => x.id === id) : undefined;
  if (!c || locked(p, c)) return null;
  const on = p.clips.filter(x => x.track === c.track).sort((a, b) => a.start - b.start);
  const o = on[on.indexOf(c) + dir];
  if (!o) return dir < 0 ? 'Nothing before this clip to swap with.' : 'Nothing after this clip to swap with.';
  const next = copy(p);
  const [a, b] = (dir < 0 ? [o, c] : [c, o]).map(x => next.clips.find(y => y.id === x.id)!) as [Clip, Clip];
  const gap = b.start - end(a);
  const s = a.start;
  b.start = s;
  a.start = r3(s + b.dur + gap);
  return next;
}

/** Ctrl+Shift+B or Shift+S: splits every clip under the playhead, on every unlocked track. */
export function splitAll(p: Project, t: number, magnet: boolean): {project: Project; count: number} | string {
  const list = p.clips.filter(x => t > x.start + 0.05 && t < end(x) - 0.05 && !locked(p, x));
  if (!list.length) return 'Nothing under the playhead to split.';
  const r = split(p, list.map(c => c.id), t, magnet);
  if (typeof r === 'string') return r;
  return {project: r.project, count: list.length};
}

/** A (Shift+A): every clip from the playhead on (or before it), on all unlocked tracks. */
export function selectFrom(p: Project, t: number, dir: 1 | -1): Id[] {
  return p.clips.filter(c => !locked(p, c) && (dir > 0 ? end(c) > t + 0.001 : c.start < t - 0.001)).map(c => c.id);
}

// ---------- keyframe tools ----------

/** Dynamic zoom: the clip's size grows by a fifth over its length (zoom in), or shrinks back to it (zoom out). */
export function dynZoom(p: Project, id: Id, dir: 1 | -1): Project | null {
  const o = p.clips.find(x => x.id === id);
  if (!o || o.position_locked || isAudio(p, o) || locked(p, o)) return null;
  const next = copy(p);
  const c = next.clips.find(x => x.id === id)!;
  const s = valueAt(o, 'scale', o.start);
  const big = Math.round(s * 1.2 * 100) / 100;
  c.keyframes = {...c.keyframes, scale: dir < 0 ? [{t: 0, v: big}, {t: c.dur, v: s}] : [{t: 0, v: s}, {t: c.dur, v: big}]};
  return next;
}

/** The properties the clip menu's Keyframes… lists for a clip. */
export function keyframeControls(p: Project, c: Clip): [KfKey, string][] {
  const visual = !isAudio(p, c);
  const m = mediaOf(p, c);
  return [
    ...(visual ? [...(c.position_locked ? [] : ([['scale', 'Scale'], ['rotation', 'Rotation']] as [KfKey, string][])), ['opacity', 'Opacity'] as [KfKey, string]] : []),
    ...(m && m.kind !== 'image' ? [['volume', 'Volume'] as [KfKey, string]] : []),
  ];
}

// ---------- split screen ----------

export type ScreenLayout = '2h' | '2v' | '3' | '3v' | '4';
export const SCREEN_LAYOUTS: [ScreenLayout, string][] = [
  ['2h', 'Side by side'],
  ['2v', 'Top and bottom'],
  ['3', 'One big, two small'],
  ['3v', 'One wide, two below'],
  ['4', 'Four in a grid'],
];
const CELLS: Record<ScreenLayout, [number, number, number, number][]> = {
  '2h': [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
  '2v': [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]],
  '3': [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
  '3v': [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
  '4': [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
};

/** The pictures split screen works on: the selected videos and photos that can move, top track first. */
export function screenPictures(p: Project, ids: Id[]): Clip[] {
  const order = (c: Clip) => p.tracks.findIndex(t => t.id === c.track);
  return p.clips
    .filter(c => ids.includes(c.id) && c.media && !isAudio(p, c) && !c.position_locked && !locked(p, c))
    .sort((a, b) => order(a) - order(b));
}

/** Split screen: the selected pictures (2 to 4) fill the cells of a layout, each cropped to its cell. */
export function splitScreen(p: Project, ids: Id[], kind: ScreenLayout): {project: Project; count: number} | string {
  const list = screenPictures(p, ids);
  const cells = CELLS[kind];
  if (list.length < 2) return 'Select two to four videos or photos that play at the same time.';
  const [W, H] = [p.width, p.height];
  const next = copy(p);
  list.slice(0, cells.length).forEach((o, i) => {
    const c = next.clips.find(x => x.id === o.id)!;
    const [x0, y0, cw, ch] = cells[i]!;
    const m = mediaOf(p, c);
    const [mw, mh] = [m?.width || 16, m?.height || 9];
    const A = (cw * W) / (ch * H);
    const S = mw / mh;
    const cr = {left: 0, right: 0, top: 0, bottom: 0};
    if (S > A) cr.left = cr.right = r3((1 - A / S) / 2);
    else cr.top = cr.bottom = r3((1 - S / A) / 2);
    const crop = Object.fromEntries(Object.entries(cr).filter(([, v]) => v > 0));
    if (Object.keys(crop).length) c.crop = crop;
    else delete c.crop;
    // The picture is fitted whole and its crop stays where it was: the part left must come to the cell's size.
    const fit = Math.min(W / mw, H / mh);
    c.scale = r3((cw * W) / (mw * (1 - cr.left - cr.right) * fit));
    c.x = Math.round((x0 + cw / 2 - 0.5) * W);
    c.y = Math.round((y0 + ch / 2 - 0.5) * H);
    delete c.rotation;
    if (c.keyframes) {
      for (const k of ['scale', 'x', 'y', 'rotation']) delete c.keyframes[k];
      if (!Object.keys(c.keyframes).length) delete c.keyframes;
    }
  });
  return {project: next, count: Math.min(list.length, cells.length)};
}

// ---------- check timeline ----------

export interface Issue {
  text: string;
  time: number;
  track: Id;
}

/** Check timeline, as the web editor's edTimelineCheck: gaps on the main track, and clips whose file is missing,
 *  in the whole video or the part between `range`. `missing` are the library files that cannot be found. */
export function checkTimeline(p: Project, range: {s: number; e: number} | null, missing: Id[]): Issue[] {
  const end = p.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
  const span = range ?? {s: 0, e: end};
  const issues: Issue[] = [];
  const frame = 1 / p.fps;
  const main = MAIN_TRACK;
  let covered = span.s;
  for (const c of p.clips.filter(x => x.track === main).sort((a, b) => a.start - b.start)) {
    if (c.start >= span.e) break;
    if (c.start + c.dur <= span.s) continue;
    if (c.start - covered > frame) issues.push({text: `Main track gap (${(c.start - covered).toFixed(2)} s)`, time: covered, track: main});
    covered = Math.max(covered, c.start + c.dur);
  }
  if (span.e - covered > frame) issues.push({text: `Main track gap (${(span.e - covered).toFixed(2)} s)`, time: covered, track: main});
  for (const c of p.clips) {
    if (c.start >= span.e || c.start + c.dur <= span.s || !c.media || !missing.includes(c.media)) continue;
    issues.push({text: `Missing media: ${mediaOf(p, c)?.name ?? c.media}`, time: c.start, track: c.track});
  }
  return issues;
}

// ---------- transitions ----------

/** Whether a cut is between sounds (crossfades) or pictures (the other transitions). */
export const cutKind = (p: Project, c: Clip): 'audio' | 'video' => (isAudio(p, c) ? 'audio' : 'video');

/** The clip touching `c` before it on its track (the cut a transition sits on), if any. */
export const before = (p: Project, c: Clip) => p.clips.find(o => o.track === c.track && o.id !== c.id && Math.abs(o.start + o.dur - c.start) < 0.05);

/** Sets the transition on the cut before clip `id` ('none' takes it away); its length stays when it has one. */
export function setTransition(p: Project, id: Id, type: string, dur?: number): Project {
  const next = copy(p);
  const c = next.clips.find(x => x.id === id);
  if (!c) return p;
  if (type === 'none') delete c.trans;
  else c.trans = {type, dur: dur ?? c.trans?.dur ?? 0.6};
  return next;
}

/** Use on every cut (or with 'none', remove them all): every cut of a kind on unlocked tracks. */
export function transitionAll(p: Project, type: string, dur: number, kind: 'audio' | 'video'): {project: Project; count: number} {
  const next = copy(p);
  const remove = type === 'none';
  let count = 0;
  for (const c of next.clips) {
    if (cutKind(next, c) !== kind || locked(next, c) || (remove ? !c.trans : !before(next, c))) continue;
    if (remove) delete c.trans;
    else c.trans = {type, dur};
    count++;
  }
  return {project: next, count};
}

/** What Use on every cut and the library say afterwards (the web's edTransitionFeedback). */
export function transitionNotice(type: string, count: number): string {
  const remove = type === 'none';
  if (!count) return remove ? 'No transitions to remove on unlocked tracks.' : 'No eligible cuts on unlocked tracks.';
  const label = count === 1 ? 'transition' : 'transitions';
  return remove ? `Removed ${count} ${label}.` : `Applied ${count} ${label}.`;
}
