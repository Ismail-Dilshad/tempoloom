// Keyframes, as the web editor's: a property (position, scale, turn, opacity, volume) takes a value at
// moments of a clip and moves between them with an easing (smooth unless set: linear, ease in, ease out,
// hold, or a drawn curve). Before the first keyframe it keeps the first value, after the last the last. The
// export (tl-render) turns the same maths into FFmpeg expressions, so the player and the file agree.
import type {Clip, Ease, Keyframe} from '@/types/project';

export const KEYFRAMED = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'] as const;
export type KfKey = (typeof KEYFRAMED)[number];
export const KF_NAMES: Record<KfKey, string> = {x: 'Position X', y: 'Position Y', scale: 'Scale', rotation: 'Rotation', opacity: 'Opacity', volume: 'Volume'};
const DEFAULTS: Record<KfKey, number> = {x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1};

/** The named easings. */
export const EASES: [Exclude<Ease, number[]>, string][] = [
  ['smooth', 'Smooth'],
  ['linear', 'Linear'],
  ['in', 'Ease in'],
  ['out', 'Ease out'],
  ['hold', 'Hold'],
];
/** A cubic Bézier from (0,0) to (1,1): y where x is `u` (x found by halving, as the web editor and tl-render). */
export function bezier(x1: number, y1: number, x2: number, y2: number, u: number): number {
  const b = (a: number, c: number, t: number) => 3 * a * (1 - t) * (1 - t) * t + 3 * c * (1 - t) * t * t + t * t * t;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let [lo, hi, t] = [0, 1, u];
  for (let i = 0; i < 32; i++) {
    t = (lo + hi) / 2;
    if (b(x1, x2, t) < u) lo = t;
    else hi = t;
  }
  return b(y1, y2, t);
}

/** How far the move is (0 to 1) a share `u` of the way to the next keyframe. */
export function easeAt(e: Ease | undefined, u: number): number {
  u = Math.max(0, Math.min(1, u));
  if (Array.isArray(e)) return bezier(e[0]!, e[1]!, e[2]!, e[3]!, u);
  switch (e ?? 'smooth') {
    case 'linear':
      return u;
    case 'in':
      return u * u * u;
    case 'out':
      return 1 - Math.pow(1 - u, 3);
    case 'hold':
      return 0;
    default:
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
}

const list = (c: Clip, k: KfKey): Keyframe[] | undefined => {
  const f = c.keyframes?.[k];
  return f?.length ? f : undefined;
};
/** The clip's own time at timeline time `t`, kept inside the clip. */
const local = (c: Clip, t: number) => Math.max(0, Math.min(c.dur, t - c.start));

/** A property's value at timeline time `t`: from its keyframes when it has some. */
export function valueAt(c: Clip, k: KfKey, t: number): number {
  const f = list(c, k);
  if (!f) return (c[k] as number | undefined) ?? DEFAULTS[k];
  const lt = local(c, t);
  if (lt <= f[0]!.t) return f[0]!.v;
  const last = f[f.length - 1]!;
  if (lt >= last.t) return last.v;
  const i = f.findIndex(x => x.t > lt);
  const [a, b] = [f[i - 1]!, f[i]!];
  return a.v + (b.v - a.v) * easeAt(a.e, (lt - a.t) / (b.t - a.t || 1));
}

/** The clip as it is at time `t`: its keyframed properties set to their values then (to draw it). */
export function at(c: Clip, t: number): Clip {
  if (!c.keyframes) return c;
  const out = {...c};
  for (const k of KEYFRAMED) if (list(c, k)) out[k] = valueAt(c, k, t);
  return out;
}

/** The keyframe of a property at the playhead (within a frame at 60 fps), or -1. */
export function kfIndexAt(c: Clip, k: KfKey, t: number): number {
  return (c.keyframes?.[k] ?? []).findIndex(x => x.t >= 0 && x.t <= c.dur && Math.abs(x.t - (t - c.start)) < 1 / 60);
}

const withList = (c: Clip, k: KfKey, f: Keyframe[]): Clip => {
  const keyframes = {...c.keyframes};
  if (f.length) keyframes[k] = f;
  else delete keyframes[k];
  const out: Clip = {...c, keyframes};
  if (!Object.keys(keyframes).length) delete out.keyframes;
  return out;
};

/** Adds a keyframe at the playhead with the value there, or takes away the one that is there. The first keyframe
 *  of a property takes over its plain value (which then no longer counts). */
export function toggleKf(c: Clip, k: KfKey, t: number): Clip {
  const f = [...(c.keyframes?.[k] ?? [])];
  const i = kfIndexAt(c, k, t);
  if (i >= 0) f.splice(i, 1);
  else {
    f.push({t: round(local(c, t)), v: valueAt(c, k, t)});
    f.sort((a, b) => a.t - b.t);
  }
  return withList(c, k, f);
}

/** Sets a property at the playhead: into its keyframe there (made if none) when it has keyframes, else the plain
 *  value (undefined when it is the default). */
export function setValue(c: Clip, k: KfKey, v: number, t: number): Clip {
  const f = list(c, k);
  if (!f) return {...c, [k]: Math.abs(v - DEFAULTS[k]) < 1e-9 ? undefined : v};
  const next = f.map(x => ({...x}));
  const i = kfIndexAt(c, k, t);
  if (i >= 0) next[i]!.v = v;
  else {
    next.push({t: round(local(c, t)), v});
    next.sort((a, b) => a.t - b.t);
  }
  return withList(c, k, next);
}

/** How one property's keyframe at the playhead moves on to the next, or null when the playhead is on none of
 *  its keyframes or on its last one (nothing follows it). */
export function easeOf(c: Clip, k: KfKey, t: number): Ease | null {
  const f = c.keyframes?.[k] ?? [];
  const i = kfIndexAt(c, k, t);
  return i < 0 || i === f.length - 1 ? null : (f[i]!.e ?? 'smooth');
}

/** Sets how one property's keyframe at the playhead moves on to the next (smooth is stored as nothing). */
export function setEaseOf(c: Clip, k: KfKey, t: number, e: Ease): Clip {
  const i = kfIndexAt(c, k, t);
  if (i < 0) return c;
  const f = (c.keyframes?.[k] ?? []).map(x => ({...x}));
  if (e === 'smooth') delete f[i]!.e;
  else f[i]!.e = e;
  return withList(c, k, f);
}

/** The timeline times of a property's keyframes just before and just after the playhead (null: none). */
export function kfNeighbours(c: Clip, k: KfKey, t: number): {prev: number | null; next: number | null} {
  const lt = t - c.start;
  const f = (c.keyframes?.[k] ?? []).filter(x => x.t >= 0 && x.t <= c.dur);
  const before = f.filter(x => x.t < lt - 1 / 120).at(-1);
  const after = f.find(x => x.t > lt + 1 / 120);
  return {prev: before ? c.start + before.t : null, next: after ? c.start + after.t : null};
}

/** Moves keyframe `i` of a property to clip time `time` and value `v` (kept in order and inside the clip). */
export function moveKf(c: Clip, k: KfKey, i: number, time: number, v: number): {clip: Clip; index: number} {
  const f = (c.keyframes?.[k] ?? []).map(x => ({...x}));
  const moved = {...f[i]!, t: round(Math.max(0, Math.min(c.dur, time))), v};
  f.splice(i, 1);
  f.push(moved);
  f.sort((a, b) => a.t - b.t);
  return {clip: withList(c, k, f), index: f.indexOf(moved)};
}

/** Takes away keyframe `i` of a property. */
export function removeKf(c: Clip, k: KfKey, i: number): Clip {
  return withList(c, k, (c.keyframes?.[k] ?? []).filter((_, j) => j !== i));
}

/** The moments of a clip that have a keyframe (for the marks on the timeline), clip time. */
export function kfTimes(c: Clip): number[] {
  const all = Object.values(c.keyframes ?? {})
    .flat()
    .filter(x => x.t >= 0 && x.t <= c.dur)
    .map(x => Math.round(x.t * 100) / 100);
  return [...new Set(all)].sort((a, b) => a - b);
}

const round = (t: number) => Math.round(t * 1e4) / 1e4;
