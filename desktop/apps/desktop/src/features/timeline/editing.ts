// Moving and trimming clips by hand: where a dragged clip lands, worked out before anything is sent.
//
// A drag plans a layout (the clips whose place changes) on every pointer move; the timeline draws that
// plan, and on release it becomes edits the shell applies as one step. The rules, as in the web editor:
// - Snap: an edge near another clip's edge, the playhead or the start sticks to it.
// - Main track magnet: the main track has no gaps. A clip dropped there slots in by order and the clips
//   close up behind it; trimming one moves the ones after it. With the magnet off it works like the others.
// - On other tracks clips never overlap: a clip lands in the nearest free spot.
// - Trims stay inside the file (video and sound); pictures and text can last as long as you like.
import {MAIN_TRACK, type Clip, type Edit, type Id, type Project, type Track} from '@/types/project';
import {diff} from './actions';

export interface Place {
  track: Id;
  start: number;
  dur: number;
  source_in: number;
}

/** The clips a drag moves or trims, by id, with their new place. */
export type Layout = Record<Id, Place>;

export interface Options {
  magnet: boolean;
  snap: boolean;
  fps: number;
  /** The playhead, which edges snap to (seconds). */
  playhead: number;
  /** How close an edge must come to snap (seconds). */
  snapWithin: number;
}

/** What a drag shows besides the clips: the time it snapped to (the guide line), if any. */
export interface Feedback {
  snap: number | null;
}

const EPS = 1e-6;
const place = (c: Clip): Place => ({track: c.track, start: c.start, dur: c.dur, source_in: c.source_in ?? 0});
const toFrame = (t: number, fps: number) => Math.round(t * fps) / fps;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** How long a clip's file is: no limit for pictures, text, or files of unknown length. */
function fileLength(p: Project, c: Clip): number {
  const m = c.media ? p.media.find(x => x.id === c.media) : undefined;
  return m && m.kind !== 'image' && m.duration != null ? m.duration : Infinity;
}

/** Whether a track can hold a clip: sound on audio tracks, pictures on video tracks, text on text tracks. */
export function accepts(p: Project, track: Track, c: Clip): boolean {
  if (track.locked) return false;
  const m = c.media ? p.media.find(x => x.id === c.media) : undefined;
  if (!m) return track.kind === 'text';
  if (m.kind === 'audio') return track.kind === 'audio';
  // A video's detached sound stays on sound tracks.
  if (p.tracks.find(t => t.id === c.track)?.kind === 'audio') return track.kind === 'audio';
  return track.kind === 'video' || track.kind === 'overlay';
}

function snapPoints(p: Project, except: Id | Set<Id>, playhead: number): number[] {
  const skip = typeof except === 'string' ? new Set([except]) : except;
  const points = [0, playhead, ...(p.markers ?? []).map(m => m.t)];
  for (const c of p.clips) if (!skip.has(c.id)) points.push(c.start, c.start + c.dur);
  return points;
}

/** Snaps a block [start, start + dur] by whichever edge is nearer a point; answers the start and the point. */
function snapBlock(start: number, dur: number, points: number[], within: number): [number, number | null] {
  const byStart = nearest(start, points, within);
  const byEnd = nearest(start + dur, points, within);
  if (byStart != null && (byEnd == null || Math.abs(byStart - start) <= Math.abs(byEnd - start - dur))) return [byStart, byStart];
  if (byEnd != null) return [Math.max(0, byEnd - dur), byEnd];
  return [start, null];
}

/** The nearest point within reach, if any. */
function nearest(value: number, points: number[], within: number): number | null {
  let best: number | null = null;
  for (const pt of points) if (Math.abs(pt - value) <= within && (best == null || Math.abs(pt - value) < Math.abs(best - value))) best = pt;
  return best;
}

const othersOn = (p: Project, track: Id, except: Id) =>
  p.clips.filter(c => c.track === track && c.id !== except).sort((a, b) => a.start - b.start);

/** The start nearest to `want` where a clip of length `dur` fits between the others without overlapping. */
function freeSpot(others: Clip[], want: number, dur: number): number {
  let best = Infinity;
  let from = 0;
  const consider = (lo: number, hi: number) => {
    if (hi - lo + EPS < dur) return;
    const s = clamp(want, lo, hi - dur);
    if (Math.abs(s - want) < Math.abs(best - want)) best = s;
  };
  for (const o of others) {
    consider(from, o.start);
    from = Math.max(from, o.start + o.dur);
  }
  consider(from, Infinity);
  return best;
}

/** The main track closed up: the clips end to end from 0, in the given order. */
function pack(order: {id: Id; place: Place}[], into: Layout) {
  let t = 0;
  for (const {id, place: pl} of order) {
    into[id] = {...pl, track: MAIN_TRACK, start: t};
    t += pl.dur;
  }
}

/** Keeps only the clips whose place really changed. */
function changed(p: Project, layout: Layout): Layout {
  const out: Layout = {};
  for (const [id, n] of Object.entries(layout)) {
    const c = p.clips.find(x => x.id === id);
    if (!c) continue;
    const o = place(c);
    if (o.track !== n.track || Math.abs(o.start - n.start) > EPS || Math.abs(o.dur - n.dur) > EPS || Math.abs(o.source_in - n.source_in) > EPS) out[id] = n;
  }
  return out;
}

/** Where a clip dragged to `want` seconds on track `to` lands. */
export function planMove(p: Project, id: Id, to: Id, want: number, o: Options, feedback?: Feedback): Layout {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const target = p.tracks.find(t => t.id === to);
  const track = target && accepts(p, target, c) ? to : c.track;
  let start = Math.max(0, want);
  if (o.snap) {
    const [s, hit] = snapBlock(start, c.dur, snapPoints(p, id, o.playhead), o.snapWithin);
    start = s;
    if (feedback) feedback.snap = hit;
  }
  const layout: Layout = {};
  const self = {...place(c), track};
  if (track === MAIN_TRACK && o.magnet) {
    const others = othersOn(p, MAIN_TRACK, id);
    // Order by where the pointer took it, even past the start: a long clip must be able to go before a
    // short first one.
    const center = (want < 0 ? want : start) + c.dur / 2;
    const at = others.filter(x => x.start + x.dur / 2 < center).length;
    const order = others.map(x => ({id: x.id, place: place(x)}));
    order.splice(at, 0, {id, place: self});
    pack(order, layout);
  } else {
    layout[id] = {...self, start: toFrame(freeSpot(othersOn(p, track, id), start, c.dur), o.fps)};
    // Leaving the main track: the clips behind close the gap.
    if (o.magnet && c.track === MAIN_TRACK && track !== MAIN_TRACK)
      pack(othersOn(p, MAIN_TRACK, id).map(x => ({id: x.id, place: place(x)})), layout);
  }
  return changed(p, layout);
}

/** Several selected clips dragged together by `delta` seconds, each on its own track. The block snaps by its
 *  outer edges. On the main track with the magnet the moved clips slot in by order and the track closes up;
 *  elsewhere a move that would overlap another clip (or touch a locked track) is refused (no change). */
export function planGroupMove(p: Project, ids: Id[], delta: number, o: Options, feedback?: Feedback): Layout {
  const moving = p.clips.filter(c => ids.includes(c.id));
  if (!moving.length || moving.some(c => p.tracks.find(t => t.id === c.track)?.locked)) return {};
  const from = Math.min(...moving.map(c => c.start));
  const to = Math.max(...moving.map(c => c.start + c.dur));
  let d = Math.max(delta, -from);
  if (o.snap) {
    const [s, hit] = snapBlock(from + d, to - from, snapPoints(p, new Set(ids), o.playhead), o.snapWithin);
    d = s - from;
    if (feedback) feedback.snap = hit;
  }
  d = toFrame(d, o.fps);
  const layout: Layout = {};
  const main = o.magnet ? moving.filter(c => c.track === MAIN_TRACK) : [];
  for (const c of moving) {
    if (main.includes(c)) continue;
    const start = c.start + d;
    const clash = p.clips.some(x => x.track === c.track && !ids.includes(x.id) && x.start < start + c.dur - EPS && start < x.start + x.dur - EPS);
    if (clash) return {};
    layout[c.id] = {...place(c), start};
  }
  if (main.length) {
    const stay = othersOn(p, MAIN_TRACK, '').filter(x => !ids.includes(x.id));
    const order = [
      ...stay.map(x => ({id: x.id, place: place(x), center: x.start + x.dur / 2})),
      ...main.map(x => ({id: x.id, place: place(x), center: x.start + d + x.dur / 2})),
    ].sort((a, b) => a.center - b.center);
    pack(order, layout);
  }
  return changed(p, layout);
}

/** Where a clip's edge dragged to `want` seconds lands: `l` trims the start, `r` the end. */
export function planTrim(p: Project, id: Id, side: 'l' | 'r', want: number, o: Options, feedback?: Feedback): Layout {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const minDur = 1 / o.fps;
  const ripple = o.magnet && c.track === MAIN_TRACK;
  const others = othersOn(p, c.track, id);
  const end = c.start + c.dur;
  const sourceIn = c.source_in ?? 0;
  // A timeline second shows `sp` seconds of the file.
  const sp = c.speed ?? 1;
  let edge = want;
  if (o.snap) {
    const hit = nearest(edge, snapPoints(p, id, o.playhead), o.snapWithin);
    if (feedback) feedback.snap = hit;
    edge = hit ?? edge;
  }
  let next: Place;
  if (side === 'r') {
    const nextStart = others.find(x => x.start >= end - EPS)?.start ?? Infinity;
    const maxEnd = Math.min(c.start + (fileLength(p, c) - sourceIn) / sp, ripple ? Infinity : nextStart);
    const e = clamp(toFrame(edge, o.fps), c.start + minDur, maxEnd);
    next = {...place(c), dur: e - c.start};
  } else if (ripple) {
    // On the magnet track the clip keeps its place: trimming its start shows more or less of the file,
    // and the clips after it move along.
    const si = clamp(sourceIn + toFrame(edge - c.start, o.fps) * sp, 0, sourceIn + (c.dur - minDur) * sp);
    next = {...place(c), dur: c.dur - (si - sourceIn) / sp, source_in: si};
  } else {
    const prevEnd = others.filter(x => x.start + x.dur <= c.start + EPS).reduce((m, x) => Math.max(m, x.start + x.dur), 0);
    const minStart = Math.max(0, c.start - sourceIn / sp, prevEnd);
    const s = clamp(toFrame(edge, o.fps), minStart, end - minDur);
    next = {...place(c), start: s, dur: end - s, source_in: sourceIn + (s - c.start) * sp};
  }
  const layout: Layout = {[id]: next};
  if (ripple) pack(othersOn(p, MAIN_TRACK, '').map(x => ({id: x.id, place: x.id === id ? next : place(x)})), layout);
  return changed(p, layout);
}

/** The edits that turn the project into the planned layout. */
export function editsFor(p: Project, layout: Layout): Edit[] {
  return diff(p, withLayout(p, layout));
}

/** The project as the plan would leave it (to draw while dragging). */
export function withLayout(p: Project, layout: Layout): Project {
  return {...p, clips: p.clips.map(c => (layout[c.id] ? {...c, ...layout[c.id]} : c))};
}

// ---------- the pro trims (the clip menu's Trim tools…, or a modifier on the drag) ----------

/** Which pro trim a drag makes, as the web editor's: Alt + edge ripples, Ctrl + edge rolls, Alt + body slips,
 *  Ctrl + Alt + body slides. `armed` is a tool picked from the Trim tools menu for this clip. */
export type ProTrim = 'ripple' | 'roll' | 'slip' | 'slide';
export function proTrim(onEdge: boolean, alt: boolean, ctrl: boolean, armed?: ProTrim | null): ProTrim | null {
  if (armed) return armed;
  if (onEdge) return alt ? 'ripple' : ctrl ? 'roll' : null;
  return alt && ctrl ? 'slide' : alt ? 'slip' : null;
}

/** The clips that touch this one on its track: the one ending where it starts, the one starting where it ends. */
export function neighbours(p: Project, id: Id): {prev?: Clip; next?: Clip} {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const on = othersOn(p, c.track, id);
  return {
    prev: on.find(x => Math.abs(x.start + x.dur - c.start) < 0.05),
    next: on.find(x => Math.abs(x.start - (c.start + c.dur)) < 0.05),
  };
}

/** Ripple trim: the edge moves and everything after it on the track moves with it (a trimmed start keeps the
 *  clip where it was and shows more or less of its file). */
export function planRipple(p: Project, id: Id, side: 'l' | 'r', want: number, o: Options, feedback?: Feedback): Layout {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const minDur = 1 / o.fps;
  const sp = c.speed ?? 1;
  const si0 = c.source_in ?? 0;
  const end = c.start + c.dur;
  let edge = want;
  if (o.snap) {
    const hit = nearest(edge, snapPoints(p, id, o.playhead), o.snapWithin);
    if (feedback) feedback.snap = hit;
    edge = hit ?? edge;
  }
  const after = othersOn(p, c.track, id).filter(x => x.start >= end - 0.001);
  let next: Place;
  let delta: number;
  if (side === 'r') {
    const e = clamp(toFrame(edge, o.fps), c.start + minDur, c.start + (fileLength(p, c) - si0) / sp);
    next = {...place(c), dur: e - c.start};
    delta = e - end;
  } else {
    const earliest = c.media ? c.start - si0 / sp : 0;
    const s = clamp(toFrame(Math.max(edge, earliest), o.fps), 0, end - minDur);
    const d = s - c.start;
    next = {...place(c), dur: c.dur - d, source_in: c.media ? si0 + d * sp : si0};
    delta = -d;
  }
  const layout: Layout = {[id]: next};
  for (const x of after) layout[x.id] = {...place(x), start: Math.max(0, x.start + delta)};
  return changed(p, layout);
}

/** Roll trim: the cut between two touching clips moves; one gets longer by what the other loses. */
export function planRoll(p: Project, id: Id, side: 'l' | 'r', want: number, o: Options): Layout {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const {prev, next} = neighbours(p, id);
  const [a, b] = side === 'r' ? [c, next] : [prev, c];
  if (!a || !b) return {};
  const cut = side === 'r' ? c.start + c.dur : c.start;
  const [sa, sb] = [a.speed ?? 1, b.speed ?? 1];
  const ina = a.source_in ?? 0;
  const inb = b.source_in ?? 0;
  const lo = Math.max(-(a.dur - 0.1), -(b.media ? inb / sb : Infinity));
  const hi = Math.min(b.dur - 0.1, (fileLength(p, a) - ina) / sa - a.dur);
  const d = clamp(toFrame(want, o.fps) - cut, lo, hi);
  return changed(p, {
    [a.id]: {...place(a), dur: a.dur + d},
    [b.id]: {...place(b), start: b.start + d, dur: b.dur - d, source_in: b.media ? inb + d * sb : inb},
  });
}

/** Slip: the clip stays where it is and shows an earlier or later part of its file. */
export function planSlip(p: Project, id: Id, dt: number, o: Options): Layout {
  const c = p.clips.find(x => x.id === id);
  const len = c ? fileLength(p, c) : Infinity;
  if (!c?.media || len === Infinity) return {};
  const sp = c.speed ?? 1;
  const si0 = c.source_in ?? 0;
  const max = Math.max(0, len - c.dur * sp);
  return changed(p, {[id]: {...place(c), source_in: clamp(toFrame(si0 - dt * sp, o.fps), 0, max)}});
}

/** Slide: the clip moves along its track; the clip before it ends later or sooner and the one after starts with
 *  it, so nothing else moves and no gap opens. */
export function planSlide(p: Project, id: Id, dt: number, o: Options): Layout {
  const c = p.clips.find(x => x.id === id);
  if (!c) return {};
  const {prev, next} = neighbours(p, id);
  let d = toFrame(c.start + dt, o.fps) - c.start;
  if (prev) {
    d = Math.max(d, -(prev.dur - 0.1));
    d = Math.min(d, (fileLength(p, prev) - (prev.source_in ?? 0)) / (prev.speed ?? 1) - prev.dur);
  }
  if (next) {
    d = Math.min(d, next.dur - 0.1);
    if (next.media) d = Math.max(d, -(next.source_in ?? 0) / (next.speed ?? 1));
  }
  if (!prev) d = Math.max(d, -c.start);
  const layout: Layout = {[id]: {...place(c), start: c.start + d}};
  if (prev) layout[prev.id] = {...place(prev), dur: prev.dur + d};
  if (next) {
    const inb = next.source_in ?? 0;
    layout[next.id] = {...place(next), start: next.start + d, dur: next.dur - d, source_in: next.media ? inb + d * (next.speed ?? 1) : inb};
  }
  return changed(p, layout);
}
