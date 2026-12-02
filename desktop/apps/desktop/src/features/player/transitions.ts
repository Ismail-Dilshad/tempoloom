// Transitions, as the web editor's (ED_TRANS and drawTrans): a transition sits on the cut before a clip (its
// `trans`), centred on the cut and as long as `dur` (no longer than either clip). While it runs the clip before
// (A) and the clip after (B) are drawn with the changes below; outside their own time each holds its edge frame.
// engine/tl-render's export follows this same table (transition.rs), so the player and the export match.
import type {Clip, Project, Track} from '@/types/project';

export const TRANSITIONS: [string, string][] = [
  ['dissolve', 'Dissolve'],
  ['fade', 'Fade to black'],
  ['white', 'Fade to white'],
  ['slide', 'Slide'],
  ['push', 'Push up'],
  ['zoom', 'Zoom'],
  ['zoomblur', 'Zoom blur'],
  ['wipe', 'Wipe'],
  ['iris', 'Circle'],
  ['blur', 'Blur'],
  ['whip', 'Whip pan'],
  ['spin', 'Spin'],
  ['flash', 'Flash'],
  ['glitch', 'Glitch'],
  ['shake', 'Shake'],
  ['wipeup', 'Wipe up'],
  ['pushright', 'Push right'],
  ['dipwarm', 'Dip to warm light'],
];
export const AUDIO_TRANSITIONS: [string, string][] = [['crossfade', 'Crossfade']];
/** The Transitions tab's groups (the web's ED_LIBRARY_TRANSITIONS). */
export const TRANSITION_GROUPS: [string, string[]][] = [
  ['Everyday', ['dissolve', 'fade', 'white', 'wipe', 'wipeup', 'iris']],
  ['Motion', ['slide', 'push', 'pushright', 'zoom', 'zoomblur', 'whip', 'spin']],
  ['Stylised', ['dipwarm', 'blur', 'flash', 'glitch', 'shake']],
];
export const transitionName = (type: string) => [...TRANSITIONS, ...AUDIO_TRANSITIONS].find(t => t[0] === type)?.[1] ?? 'Transition';
/** The length a transition starts with when picked from the library. */
export const startLength = (type: string) => (type === 'flash' ? 0.25 : type === 'dissolve' || type === 'crossfade' ? 0.45 : 0.6);
/** The Length slider's limits (seconds). */
export const LENGTH = {min: 0.2, max: 2, step: 0.1, initial: 0.6};

/** The web's edEase: smooth in and out. */
export const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** How one clip is drawn during a transition: faded, moved, zoomed (about its centre), turned, blurred, or shown
 *  only left of `clipX`, below `clipTop` or inside a circle of `clipR` (frame pixels); `add` adds its light. */
export interface Mod {
  alpha?: number;
  dx?: number;
  dy?: number;
  k?: number;
  rot?: number;
  blur?: number;
  clipX?: number;
  clipTop?: number;
  clipR?: number;
  add?: boolean;
}

/** What a transition draws at progress `p` (0 to 1) and time `t`, in order: clip A or B with its changes, then a
 *  colour over the whole frame (added to it when `add`). */
export interface Frame {
  draws: {clip: 'A' | 'B'; mod: Mod}[];
  wash?: {colour: string; alpha: number; add?: boolean};
}

export function transitionFrame(type: string, p: number, t: number, W: number, H: number): Frame {
  const A = (mod: Mod = {}) => ({clip: 'A' as const, mod});
  const B = (mod: Mod = {}) => ({clip: 'B' as const, mod});
  const e = ease(p);
  switch (type) {
    case 'fade':
      return {draws: p < 0.5 ? [A({alpha: 1 - 2 * p})] : [B({alpha: 2 * p - 1})]};
    case 'slide':
      return {draws: [A({dx: -e * W}), B({dx: (1 - e) * W})]};
    case 'push':
      return {draws: [A({dy: -e * H}), B({dy: (1 - e) * H})]};
    case 'pushright':
      return {draws: [A({dx: e * W}), B({dx: (e - 1) * W})]};
    case 'zoom':
      return {draws: [A({k: 1 + p * 0.5, alpha: 1 - p}), B({k: 0.85 + 0.15 * p, alpha: p})]};
    case 'wipe':
      return {draws: [A(), B({clipX: e * W})]};
    case 'wipeup':
      return {draws: [A(), B({clipTop: H - e * H})]};
    case 'blur':
      return {draws: [A({blur: p * 30}), B({blur: (1 - p) * 30, alpha: e})]};
    case 'white':
    case 'dipwarm':
      return {draws: [p < 0.5 ? A() : B()], wash: {colour: type === 'white' ? '#ffffff' : '#ffbc84', alpha: 1 - Math.abs(p * 2 - 1)}};
    case 'zoomblur':
      return {draws: [p < 0.5 ? A({k: 1 + p * 1.2, blur: p * 40}) : B({k: 1.6 - (p - 0.5) * 1.2, blur: (1 - p) * 40})]};
    case 'iris':
      return {draws: [A(), B({clipR: (e * Math.hypot(W, H)) / 2})]};
    case 'whip': {
      const b = Math.sin(p * Math.PI) * 40;
      return {draws: [A({dx: -e * W, blur: b}), B({dx: (1 - e) * W, blur: b})]};
    }
    case 'spin':
      return {draws: [p < 0.5 ? A({rot: p * 360, k: 1 - p * 0.8, alpha: 1 - p}) : B({rot: (p - 1) * 360, k: 0.2 + (p - 0.5) * 1.6, alpha: p})]};
    case 'flash':
      return {draws: [p < 0.5 ? A() : B()], wash: {colour: '#ffffff', alpha: Math.max(0, 1 - Math.abs(p - 0.5) * 4), add: true}};
    case 'glitch': {
      const s = Math.sin(t * 97) * W * 0.04 * (1 - Math.abs(p * 2 - 1));
      const X = p < 0.5 ? A : B;
      return {draws: [X({dx: s}), X({dx: -s * 1.5, alpha: 0.35, add: true})]};
    }
    case 'shake': {
      const s = (1 - Math.abs(p * 2 - 1)) * W * 0.03;
      return {draws: [A({dx: Math.sin(t * 71) * s, dy: Math.cos(t * 53) * s}), B({dx: Math.sin(t * 67) * s, dy: Math.cos(t * 59) * s, alpha: p})]};
    }
    default:
      // dissolve (and any other name)
      return {draws: [A(), B({alpha: p})]};
  }
}

/** A transition on a picture track: clip A ends where B starts (within 0.05 s) and B has `trans`. */
export interface Join {
  a: Clip;
  b: Clip;
  type: string;
  /** Its length: the transition's, no longer than either clip. */
  d: number;
  /** When it starts: the cut less half its length. */
  t0: number;
}

/** Every transition in the project, by track. */
export function joins(p: Project, kinds: Track['kind'][] = ['video', 'overlay']): Join[] {
  const out: Join[] = [];
  for (const track of p.tracks) {
    if (!kinds.includes(track.kind)) continue;
    const on = p.clips.filter(c => c.track === track.id).sort((x, y) => x.start - y.start);
    for (let i = 1; i < on.length; i++) {
      const [a, b] = [on[i - 1]!, on[i]!];
      if (!b.trans || Math.abs(a.start + a.dur - b.start) >= 0.05) continue;
      const d = Math.min(b.trans.dur, a.dur, b.dur);
      out.push({a, b, type: b.trans.type, d, t0: b.start - d / 2});
    }
  }
  return out;
}

/** The clip before `c` on its track that touches it (where a transition would be), if any. */
export function prevOf(p: Project, c: Clip): Clip | undefined {
  return p.clips.find(o => o.track === c.track && o.id !== c.id && Math.abs(o.start + o.dur - c.start) < 0.05);
}

