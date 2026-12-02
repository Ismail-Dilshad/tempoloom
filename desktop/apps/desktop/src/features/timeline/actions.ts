// The timeline's edit actions (split, duplicate, delete, ripple delete, trim to the playhead, copy and
// paste, nudge, markers), as in the web editor. Each takes the project and returns a changed copy;
// `diff` turns the change into the edits the shell applies as one step. With the main track magnet on,
// the main track closes up after every action, as the web editor does.
import {MAIN_TRACK, type Clip, type Edit, type Id, type Marker, type Project, type Range} from '@/types/project';
import {shiftWords, splitWords} from '@/features/captions/captions';

const EPS = 1e-6;
const toFrame = (t: number, fps: number) => Math.round(t * fps) / fps;

/** A new clip id (unique enough within a project; the engine refuses a duplicate). */
export function newId(): Id {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const copy = (p: Project): Project => structuredClone(p);

/** New copies get new group ids, so they do not join the group of what they were copied from. */
export function regroup(clips: Clip[]): void {
  const map: Record<string, string> = {};
  for (const c of clips) if (c.group) c.group = map[c.group] ??= newId();
}
const locked = (p: Project, c: Clip) => !!p.tracks.find(t => t.id === c.track)?.locked;
const end = (c: Clip) => c.start + c.dur;

/** Closes up the main track (magnet on): its clips end to end from 0, in their order. */
export function packMain(p: Project): Project {
  if (p.tracks.find(t => t.id === MAIN_TRACK)?.locked) return p;
  let t = 0;
  for (const c of p.clips.filter(x => x.track === MAIN_TRACK).sort((a, b) => a.start - b.start)) {
    c.start = t;
    t += c.dur;
  }
  return p;
}

const finish = (p: Project, magnet: boolean) => (magnet ? packMain(p) : p);

/** Moves every clip on a track that starts at or after `from` by `delta` seconds (never before 0). */
function shiftTrack(p: Project, track: Id, from: number, delta: number, except?: Id) {
  for (const c of p.clips) if (c.track === track && c.id !== except && c.start >= from - EPS) c.start = Math.max(0, c.start + delta);
}

/** The project with `clip` in place of the clip of the same id. A clip that got longer (a slower speed) pushes
 *  the clips after it on its track along, so they never overlap; the main track is packed by the magnet. */
export function replaceClip(p: Project, clip: Clip): Project {
  const next = copy(p);
  const i = next.clips.findIndex(c => c.id === clip.id);
  const old = next.clips[i];
  if (!old) return next;
  next.clips[i] = clip;
  const grew = clip.start + clip.dur - (old.start + old.dur);
  const after = next.clips.filter(c => c.track === clip.track && c.id !== clip.id && c.start >= old.start + old.dur - EPS);
  const first = Math.min(...after.map(c => c.start));
  if (grew > EPS && after.length && clip.start + clip.dur > first + EPS) shiftTrack(next, clip.track, first, clip.start + clip.dur - first, clip.id);
  return next;
}

/** The start nearest to `want` where a clip of length `dur` fits on a track without overlapping. */
export function freeSpot(p: Project, track: Id, want: number, dur: number, except = new Set<Id>()): number {
  const others = p.clips.filter(c => c.track === track && !except.has(c.id)).sort((a, b) => a.start - b.start);
  let best = Infinity;
  let from = 0;
  const consider = (lo: number, hi: number) => {
    if (hi - lo + EPS < dur) return;
    const s = Math.max(lo, Math.min(want, hi - dur));
    if (Math.abs(s - want) < Math.abs(best - want)) best = s;
  };
  for (const o of others) {
    consider(from, o.start);
    from = Math.max(from, end(o));
  }
  consider(from, Infinity);
  return best;
}

/** Splits the selected clips under the playhead (or the clip on the main track there) in two. */
export function split(p: Project, selected: Id[], t: number, magnet: boolean): {project: Project; select: Id[]} | string {
  const fps = p.fps;
  t = toFrame(t, fps);
  const inside = (c: Clip) => t > c.start + 1 / fps - EPS && t < end(c) - 1 / fps + EPS && !locked(p, c);
  let list = p.clips.filter(c => selected.includes(c.id) && inside(c));
  if (!list.length) {
    const c = p.clips.find(x => x.track === MAIN_TRACK && inside(x)) ?? p.clips.find(inside);
    if (c) list = [c];
  }
  if (!list.length) return 'Move the playhead over a clip to split it.';
  const next = copy(p);
  const made: Id[] = [];
  for (const orig of list) {
    const a = next.clips.find(c => c.id === orig.id)!;
    const d = t - a.start;
    const b: Clip = structuredClone(a);
    b.id = newId();
    b.start = t;
    b.dur = a.dur - d;
    b.source_in = (a.source_in ?? 0) + d * (a.speed ?? 1);
    a.dur = d;
    // The cut before the clip keeps its transition; the new cut between the parts has none.
    delete b.trans;
    // The fade in stays with the first part, the fade out with the second.
    b.fade_in = 0;
    a.fade_out = 0;
    if (a.fade_in) a.fade_in = Math.min(a.fade_in, a.dur);
    if (b.fade_out) b.fade_out = Math.min(b.fade_out, b.dur);
    if (a.keyframes) {
      const kfA: Record<string, {t: number; v: number}[]> = {};
      const kfB: Record<string, {t: number; v: number}[]> = {};
      for (const [k, list] of Object.entries(a.keyframes)) {
        kfA[k] = list.filter(x => x.t <= d);
        kfB[k] = list.filter(x => x.t >= d).map(x => ({...x, t: x.t - d}));
      }
      a.keyframes = kfA;
      b.keyframes = kfB;
    }
    // A caption's words go with the part they are said in.
    if (a.caption) {
      const [wa, wb] = splitWords(a, d);
      Object.assign(a, {text: wa.text, caption: wa.caption});
      Object.assign(b, {text: wb.text, caption: wb.caption});
    }
    next.clips.push(b);
    made.push(b.id);
  }
  regroup(next.clips.filter(c => made.includes(c.id)));
  return {project: finish(next, magnet), select: made.slice(-1)};
}

/** Deletes clips; a ripple delete also closes the space they leave on their tracks. */
/** The video clip freeze frame works on at `t`: a selected one, else the main track's, else any (not on a
 *  locked track). */
export function freezeTarget(p: Project, selected: Id[], t: number): Clip | null {
  const video = (c: Clip) =>
    p.media.find(m => m.id === c.media)?.kind === 'video' && !p.tracks.find(tr => tr.id === c.track)?.locked && t >= c.start && t < c.start + c.dur;
  return (
    p.clips.find(c => selected.includes(c.id) && video(c)) ?? p.clips.find(c => c.track === MAIN_TRACK && video(c)) ?? p.clips.find(video) ?? null
  );
}

/** Freeze frame (as the web editor): the clip is cut at `t`, the clips after the cut move along `dur` seconds,
 *  and the still picture `media` fills the gap, placed and coloured as the clip was. */
export function freeze(p: Project, clipId: Id, t: number, media: Id, magnet: boolean, dur = 2): {project: Project; select: Id[]} {
  let next = copy(p);
  const c = next.clips.find(x => x.id === clipId)!;
  let at = t;
  if (t > c.start + 0.02 && t < c.start + c.dur - 0.02) {
    const r = split(next, [clipId], t, false);
    if (typeof r !== 'string') next = r.project;
  } else at = t <= c.start + 0.02 ? c.start : c.start + c.dur;
  shiftTrack(next, c.track, at, dur);
  const still: Clip = {id: newId(), track: c.track, start: at, dur, media};
  for (const k of ['scale', 'x', 'y', 'rotation', 'opacity'] as const) if (c[k] !== undefined) still[k] = c[k];
  if (c.adj) still.adj = {...c.adj};
  next.clips.push(still);
  return {project: magnet ? packMain(next) : next, select: [still.id]};
}

/** Marks the in or out point at `t` (on a frame). An in after the out (or the other way) clears the other. */
export function setRange(p: Project, side: 'in' | 'out', t: number): Project {
  const r: Range = {...p.range, [side]: Math.round(t * p.fps) / p.fps};
  if (r.in != null && r.out != null && r.out <= r.in) delete r[side === 'in' ? 'out' : 'in'];
  return {...p, range: r};
}

/** The marked span, if it is long enough to export: from the in (or 0) to the out (or the end). */
export function rangeSpan(p: Project): {s: number; e: number} | null {
  const r = p.range;
  if (!r || (r.in == null && r.out == null)) return null;
  const end = p.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
  const s = Math.max(0, r.in ?? 0);
  const e = Math.min(r.out ?? end, end);
  return e - s > 0.05 ? {s, e} : null;
}

/** The empty space at `t` on a track, between two clips (or the start and a clip). */
export function gapAt(p: Project, track: Id, t: number): {s: number; e: number} | null {
  const list = p.clips.filter(c => c.track === track).sort((a, b) => a.start - b.start);
  if (list.some(c => t >= c.start && t < c.start + c.dur)) return null;
  const next = list.find(c => c.start > t);
  if (!next) return null;
  const prev = [...list].reverse().find(c => c.start + c.dur <= t + 0.001);
  const s = prev ? prev.start + prev.dur : 0;
  return next.start - s > 0.01 ? {s, e: next.start} : null;
}

/** Deletes the gap at `t`: the clips after it on the track move back. */
export function closeGap(p: Project, track: Id, t: number): Project {
  const g = gapAt(p, track, t);
  if (!g || p.tracks.find(x => x.id === track)?.locked) return p;
  const next = copy(p);
  shiftTrack(next, track, g.e, g.s - g.e);
  return next;
}

/** Fit to fill: the clip speeds up or slows down to fill the gap after it (as the web editor). */
export function fitToFill(p: Project, id: Id): Project | string {
  const c = p.clips.find(x => x.id === id);
  const m = c?.media ? p.media.find(x => x.id === c.media) : undefined;
  if (!c || !m || m.kind === 'image') return 'Fit to fill works on video and audio clips.';
  const after = p.clips.filter(x => x.track === c.track && x.id !== id && x.start >= c.start + c.dur - EPS).sort((a, b) => a.start - b.start)[0];
  const gap = after ? after.start - (c.start + c.dur) : 0;
  if (gap < 1 / 60) return 'There is no gap after this clip to fill.';
  const target = c.dur + gap;
  const speed = Math.round(((c.dur * (c.speed ?? 1)) / target) * 1000) / 1000;
  if (speed < 0.25) return 'The gap is too long: that would be slower than 0.25×.';
  const next = copy(p);
  Object.assign(next.clips.find(x => x.id === id)!, {speed: speed === 1 ? undefined : speed, dur: target});
  return next;
}

/** Detach audio: the video's sound becomes a clip of its own on an audio track (a free one, or a new one), and
 *  the video clip goes quiet. */
export function detachAudio(p: Project, id: Id): {project: Project; select: Id[]} | string {
  const c = p.clips.find(x => x.id === id);
  const m = c?.media ? p.media.find(x => x.id === c.media) : undefined;
  if (!c || m?.kind !== 'video' || !m.has_audio) return 'Only a video with sound can be detached.';
  if (p.tracks.find(t => t.id === c.track)?.kind === 'audio') return 'This is already sound on its own.';
  const next = copy(p);
  const free = next.tracks.find(t => t.kind === 'audio' && !t.locked && !next.clips.some(x => x.track === t.id && x.start < c.start + c.dur && c.start < x.start + x.dur));
  let track = free?.id;
  if (!track) {
    track = newId();
    next.tracks.push({id: track, kind: 'audio'});
  }
  const sound: Clip = {id: newId(), track, start: c.start, dur: c.dur, media: c.media, source_in: c.source_in, speed: c.speed, volume: c.volume, fade_in: c.fade_in, fade_out: c.fade_out};
  for (const k of Object.keys(sound) as (keyof Clip)[]) if (sound[k] === undefined) delete sound[k];
  next.clips.push(sound);
  next.clips.find(x => x.id === id)!.muted = true;
  return {project: next, select: [sound.id]};
}

/** Replace media: another file in the clip, which keeps its place, length and settings (cut to the new file). */
export function replaceMedia(p: Project, id: Id, media: Id): Project | string {
  const c = p.clips.find(x => x.id === id);
  const m = p.media.find(x => x.id === media);
  if (!c || !m) return 'Pick a file from the library.';
  const next = copy(p);
  const clip = next.clips.find(x => x.id === id)!;
  clip.media = media;
  clip.source_in = undefined;
  if (m.kind !== 'image' && m.duration != null) clip.dur = Math.min(clip.dur, m.duration / (clip.speed ?? 1));
  return next;
}

/** A library file dropped on the timeline at `t`: on the track under it if that track takes the file (sound
 *  on sound tracks, pictures on picture tracks), else the nearest that does; at an edge, on a new track. On
 *  the main track with the magnet it slots in by where it was dropped. */
export function dropMedia(p: Project, media: Id, target: Id | 'new-top' | 'new-bottom', t: number, magnet: boolean): {project: Project; select: Id[]} | string {
  const m = p.media.find(x => x.id === media);
  if (!m) return 'That file is not in the library.';
  const next = copy(p);
  const sound = m.kind === 'audio';
  const fits = (id: Id) => {
    const tr = next.tracks.find(x => x.id === id);
    return !!tr && !tr.locked && (sound ? tr.kind === 'audio' : tr.kind === 'video' || tr.kind === 'overlay');
  };
  let track: Id;
  if (target === 'new-top' || target === 'new-bottom') {
    track = newId();
    const kinds = next.tracks.map(x => x.kind);
    if (sound) next.tracks.splice(target === 'new-top' ? Math.max(0, kinds.indexOf('audio')) : next.tracks.length, 0, {id: track, kind: 'audio'});
    else {
      // Pictures go above the others (top) or just above the main track (bottom), never under it.
      const firstPicture = kinds.findIndex(k => k === 'video' || k === 'overlay');
      const at = target === 'new-top' ? Math.max(0, firstPicture) : next.tracks.findIndex(x => x.id === MAIN_TRACK);
      next.tracks.splice(at, 0, {id: track, kind: 'overlay'});
    }
  } else if (fits(target)) track = target;
  else {
    const found = sound ? next.tracks.find(x => x.kind === 'audio' && fits(x.id)) : fits(MAIN_TRACK) ? next.tracks.find(x => x.id === MAIN_TRACK) : next.tracks.find(x => fits(x.id));
    if (!found) return sound ? 'There is no unlocked audio track for it.' : 'There is no unlocked picture track for it.';
    track = found.id;
  }
  const dur = m.kind === 'image' ? 5 : (m.duration ?? 5);
  const clip: Clip = {id: newId(), track, start: t, dur, media};
  if (track === MAIN_TRACK && magnet) {
    // Slot in by the middle of where it was dropped, then close up.
    const others = next.clips.filter(c => c.track === MAIN_TRACK).sort((a, b) => a.start - b.start);
    const before = others.filter(c => c.start + c.dur / 2 < t).length;
    clip.start = (others[before - 1]?.start ?? 0) + (others[before - 1]?.dur ?? 0) - 1e-3;
    next.clips.push(clip);
    return {project: packMain(next), select: [clip.id]};
  }
  clip.start = freeSpot(next, track, t, dur);
  next.clips.push(clip);
  return {project: next, select: [clip.id]};
}

export function remove(p: Project, ids: Id[], ripple: boolean, magnet: boolean): Project {
  const next = copy(p);
  const gone = next.clips.filter(c => ids.includes(c.id) && !locked(p, c));
  next.clips = next.clips.filter(c => !gone.includes(c));
  if (ripple)
    for (const c of [...gone].sort((a, b) => b.start - a.start)) {
      // Only when nothing else covers that time on the track.
      const covered = next.clips.some(o => o.track === c.track && o.start < end(c) - EPS && end(o) > c.start + EPS);
      if (!covered) shiftTrack(next, c.track, end(c), -c.dur);
    }
  return finish(next, magnet);
}

/** Copies of the clips placed right after each original (on the main track the rest moves along). */
export function duplicate(p: Project, ids: Id[], magnet: boolean): {project: Project; select: Id[]} {
  const next = copy(p);
  const made: Id[] = [];
  for (const c of p.clips.filter(x => ids.includes(x.id) && !locked(p, x)).sort((a, b) => a.start - b.start)) {
    const d: Clip = {...structuredClone(c), id: newId()};
    if (magnet && c.track === MAIN_TRACK) d.start = end(c) - 1e-4; // sorts right after the original; packing places it
    else d.start = freeSpot(next, c.track, end(c), c.dur);
    next.clips.push(d);
    made.push(d.id);
  }
  regroup(next.clips.filter(c => made.includes(c.id)));
  return {project: finish(next, magnet), select: made};
}

/** Pastes copied clips at the playhead, keeping their spacing and tracks. */
export function paste(p: Project, clipboard: Clip[], t: number, magnet: boolean): {project: Project; select: Id[]} {
  const next = copy(p);
  const first = Math.min(...clipboard.map(c => c.start));
  const made: Id[] = [];
  for (const c of [...clipboard].sort((a, b) => a.start - b.start)) {
    const track = next.tracks.some(x => x.id === c.track && !x.locked) ? c.track : MAIN_TRACK;
    const want = t + (c.start - first);
    const d: Clip = {...structuredClone(c), id: newId(), track};
    d.start = magnet && track === MAIN_TRACK ? want - 1e-4 : freeSpot(next, track, want, c.dur);
    next.clips.push(d);
    made.push(d.id);
  }
  regroup(next.clips.filter(c => made.includes(c.id)));
  return {project: finish(next, magnet), select: made};
}

/** Q and W: cut the part of each clip under the playhead before it (`start`) or after it (`end`), and
 *  close the space. The clip keeps its place, so the playhead lands on the cut. */
export function trimTo(p: Project, selected: Id[], t: number, side: 'start' | 'end', magnet: boolean): {project: Project; seek: number} | string {
  const under = (c: Clip) => t > c.start + EPS && t < end(c) - EPS && !locked(p, c);
  let list = p.clips.filter(c => selected.includes(c.id) && under(c));
  if (!list.length) list = p.clips.filter(under);
  if (!list.length) return 'Move the playhead over a clip.';
  const next = copy(p);
  let seek = t;
  for (const orig of list) {
    const c = next.clips.find(x => x.id === orig.id)!;
    const e = end(c);
    if (side === 'start') {
      const d = t - c.start;
      delete c.trans;
      c.source_in = (c.source_in ?? 0) + d * (c.speed ?? 1);
      c.dur -= d;
      if (c.caption) c.caption = shiftWords(c, d).caption;
      shiftTrack(next, c.track, e, -d, c.id);
      seek = Math.min(seek, c.start);
    } else {
      const d = e - t;
      c.dur -= d;
      shiftTrack(next, c.track, e, -d, c.id);
    }
    c.fade_in = Math.min(c.fade_in ?? 0, c.dur / 2) || undefined;
    c.fade_out = Math.min(c.fade_out ?? 0, c.dur / 2) || undefined;
  }
  return {project: finish(next, magnet), seek};
}

/** Alt+arrows: moves the selected clips by whole frames, if there is room. */
export function nudge(p: Project, ids: Id[], frames: number, magnet: boolean): Project | string {
  const d = frames / p.fps;
  const list = p.clips.filter(c => ids.includes(c.id) && !locked(p, c));
  if (!list.length) return 'Select a clip to move it.';
  const moving = new Set(list.map(c => c.id));
  const fits = (c: Clip) =>
    c.start + d >= -EPS && !p.clips.some(o => !moving.has(o.id) && o.track === c.track && o.start < end(c) + d - EPS && end(o) > c.start + d + EPS);
  if (!list.every(fits)) return 'No room to move there.';
  const next = copy(p);
  for (const c of next.clips) if (moving.has(c.id)) c.start = Math.max(0, c.start + d);
  return magnet ? packMain(next) : next;
}

/** ↑ and ↓: the previous or next cut (a clip's start or end) on a track. */
export function nextCut(p: Project, track: Id, t: number, direction: 1 | -1): number | null {
  const edges = p.clips.filter(c => c.track === track).flatMap(c => [c.start, end(c)]);
  const ahead = edges.filter(e => (e - t) * direction > 1e-5).sort((a, b) => (a - b) * direction);
  return ahead[0] ?? null;
}

/** M: a marker at the playhead, or takes away the one there. */
export function toggleMarker(p: Project, t: number): Project {
  const frame = Math.round(t * p.fps);
  const markers: Marker[] = [...(p.markers ?? [])];
  const at = markers.findIndex(m => Math.round(m.t * p.fps) === frame);
  if (at >= 0) markers.splice(at, 1);
  else markers.push({t: frame / p.fps});
  markers.sort((a, b) => a.t - b.t);
  return {...p, markers};
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The edits that turn `p` into `next`, in an order the engine accepts: removals, track changes, changed
 *  clips, new clips, markers, then the frame size. */
/** A clip whose start moved while its end stayed (its start trimmed), with its keyframes left as they were:
 *  the keyframes move with the clip's own clock, so each stays on the same moment of the picture (as the
 *  engine's TrimClip does). Moves (the end moves too) and changes that set keyframes themselves keep them. */
function trimmedKeyframes(o: Clip, c: Clip): Clip {
  const shift = c.start - o.start;
  if (Math.abs(shift) < 1e-9 || Math.abs(c.start + c.dur - (o.start + o.dur)) > 1e-6) return c;
  let out = c;
  if (c.keyframes && same(o.keyframes, c.keyframes)) {
    const keyframes = Object.fromEntries(Object.entries(c.keyframes).map(([k, f]) => [k, f.map(x => ({...x, t: Math.round((x.t - shift) * 1e4) / 1e4}))]));
    out = {...out, keyframes};
  }
  // A caption's words stay on the moment they are said, as keyframes do.
  if (c.caption?.words?.length && same(o.caption, c.caption)) out = shiftWords(out, shift);
  return out;
}

export function diff(p: Project, next: Project): Edit[] {
  const edits: Edit[] = [];
  const before = new Map(p.clips.map(c => [c.id, c]));
  const after = new Map(next.clips.map(c => [c.id, c]));
  for (const c of p.clips) if (!after.has(c.id)) edits.push({type: 'remove_clip', id: c.id});
  // New tracks before the clips that go on them, each after the track above it in the new list.
  const ids = p.tracks.map(t => t.id);
  next.tracks.forEach((t, i) => {
    if (ids.includes(t.id)) return;
    const above = next.tracks.slice(0, i).reverse().find(x => ids.includes(x.id));
    const index = above ? ids.indexOf(above.id) + 1 : 0;
    ids.splice(index, 0, t.id);
    edits.push({type: 'add_track', track: t, index});
  });
  for (const t of next.tracks) {
    const o = p.tracks.find(x => x.id === t.id);
    if (o && !same(o, t)) edits.push({type: 'set_track', track: t});
  }
  for (const c of next.clips) {
    const o = before.get(c.id);
    if (o && !same(o, c)) edits.push({type: 'replace_clip', clip: trimmedKeyframes(o, c)});
  }
  for (const c of next.clips) if (!before.has(c.id)) edits.push({type: 'add_clip', clip: c});
  // Tracks taken away after their clips are gone.
  for (const t of p.tracks) if (!next.tracks.some(x => x.id === t.id)) edits.push({type: 'remove_track', id: t.id});
  if (!same(p.markers ?? [], next.markers ?? [])) edits.push({type: 'set_markers', markers: next.markers ?? []});
  if (!same(p.range ?? null, next.range ?? null)) edits.push({type: 'set_range', range: next.range ?? null});
  if ((p.background ?? null) !== (next.background ?? null)) edits.push({type: 'set_background', color: next.background ?? null});
  if (p.width !== next.width || p.height !== next.height || p.fps !== next.fps)
    edits.push({type: 'set_format', width: next.width, height: next.height, fps: next.fps});
  if (p.name !== next.name) edits.push({type: 'rename', name: next.name});
  return edits;
}
