// Where each layer sits in the player, for editing on the picture as the web editor does (edWirePreview):
// a click picks the front layer under the pointer (Alt+click the one under it), a drag moves it and snaps
// to the centre, a corner handle scales it, the top handle turns it (snapping to 0, 90, 180 and 270, or to
// 15° steps with Shift). Positions are in pixels of the project's frame, measured from its centre, as clips
// store them.
import type {Clip, Media, Project} from '@/types/project';
import {layersAt, textLines} from './playback';

/** A layer's box: centre (from the frame's centre), size after its scale, and turn in degrees. */
export interface Box {
  id: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

/** Text width in frame pixels at a letter size (the canvas measures it; a fair guess without one). */
export type Measure = (line: string, size: number) => number;
let ctx: CanvasRenderingContext2D | null | undefined;
export const measureText: Measure = (line, size) => {
  if (ctx === undefined) {
    try {
      ctx = document.createElement('canvas').getContext('2d');
    } catch {
      ctx = null;
    }
  }
  if (!ctx) return line.length * size * 0.55;
  ctx.font = `700 ${size}px 'App UI', system-ui, sans-serif`;
  return ctx.measureText(line).width;
};

/** The box a clip draws in a W × H frame. `natural` is its file's picture size (null: unknown, the frame). */
export function boxOf(c: Clip, natural: [number, number] | null, W: number, H: number, measure: Measure = measureText): Box {
  const s = c.scale ?? 1;
  let w: number;
  let h: number;
  if (c.text !== undefined) {
    const size = c.size ?? 64;
    const lines = textLines(c);
    w = Math.max(...lines.map(l => measure(l, size))) + size * 0.4;
    h = lines.length * size * 1.2;
  } else {
    const [nw, nh] = natural && natural[0] > 0 && natural[1] > 0 ? natural : [W, H];
    const fit = Math.min(W / nw, H / nh);
    [w, h] = [nw * fit, nh * fit];
    // Cropped: the box is the part that is left, which stays where it was (mirrored with the picture).
    const cr = c.crop;
    if (cr && (cr.left || cr.top || cr.right || cr.bottom)) {
      const [l, t, r, b] = [cr.left ?? 0, cr.top ?? 0, cr.right ?? 0, cr.bottom ?? 0];
      const dx = ((l - r) / 2) * w * s * (c.flip_h ? -1 : 1);
      const dy = ((t - b) / 2) * h * s * (c.flip_v ? -1 : 1);
      const a = ((c.rotation ?? 0) * Math.PI) / 180;
      return {
        id: c.id,
        cx: (c.x ?? 0) + dx * Math.cos(a) - dy * Math.sin(a),
        cy: (c.y ?? 0) + dx * Math.sin(a) + dy * Math.cos(a),
        w: w * (1 - l - r) * s,
        h: h * (1 - t - b) * s,
        rot: c.rotation ?? 0,
      };
    }
  }
  return {id: c.id, cx: c.x ?? 0, cy: c.y ?? 0, w: w * s, h: h * s, rot: c.rotation ?? 0};
}

/** Whether the point (from the frame's centre) is inside the box, turn included. */
export function contains(b: Box, x: number, y: number): boolean {
  const a = (-b.rot * Math.PI) / 180;
  const [dx, dy] = [x - b.cx, y - b.cy];
  const [u, v] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  return Math.abs(u) <= b.w / 2 && Math.abs(v) <= b.h / 2;
}

/** The layers that can be picked at time `t`, front first: on visible, unlocked tracks. */
export function pickable(p: Project, t: number): Clip[] {
  return layersAt(p, t)
    .map(l => l.clip)
    .filter(c => !p.tracks.find(tr => tr.id === c.track)?.locked)
    .reverse();
}

/** The clips under a point, front first. */
export function hitsAt(p: Project, t: number, x: number, y: number, box: (c: Clip) => Box): Clip[] {
  return pickable(p, t).filter(c => contains(box(c), x, y));
}

/** Which clip a click picks: the front one (one that is not held in place first); with Alt, the one under the
 *  selected one, round again at the bottom. */
export function pick(hits: Clip[], selected: string | undefined, alt: boolean): Clip | null {
  if (!hits.length) return null;
  if (alt) {
    const i = hits.findIndex(c => c.id === selected);
    return hits[(i + 1) % hits.length]!;
  }
  return hits.find(c => !c.position_locked) ?? hits[0]!;
}

/** A moved position, whole pixels, snapping to the centre line within 1.5% of the frame. */
export function snapMove(x: number, y: number, W: number, H: number): {x: number; y: number} {
  const sx = Math.abs(x) < W * 0.015 ? 0 : Math.round(x);
  const sy = Math.abs(y) < H * 0.015 ? 0 : Math.round(y);
  return {x: sx, y: sy};
}

/** The scale after dragging a corner from `d0` to `d` away from the centre (0.01 to 5, as the web). */
export function scaleFor(s0: number, d0: number, d: number): number {
  const s = (s0 * d) / (d0 || 1);
  return Math.round(Math.max(Math.min(0.01, s0), Math.min(5, s)) * 1000) / 1000;
}

/** The turn after dragging the top handle from angle `a0` to `a` (radians): -180 to 180, to a tenth of a degree;
 *  Shift keeps 15° steps, and within 3° of a right angle it snaps there unless Alt is held. */
export function rotationFor(r0: number, a0: number, a: number, shift: boolean, alt: boolean): number {
  let deg = r0 + ((a - a0) * 180) / Math.PI;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  const cardinal = Math.round(deg / 90) * 90;
  if (shift) deg = Math.round(deg / 15) * 15;
  else if (!alt && Math.abs(deg - cardinal) <= 3) deg = cardinal;
  deg = Math.round(deg * 10) / 10;
  return deg === -180 ? 180 : deg === 0 ? 0 : deg;
}

/** The frame size "Original" means: the first picture's own size (at most 4096 on its long side), even numbers. */
export function originalSize(p: Project): [number, number] | null {
  const m = [...p.clips]
    .sort((a, b) => a.start - b.start)
    .map(c => p.media.find(x => x.id === c.media))
    .find((x): x is Media => !!x && x.kind !== 'audio' && !!x.width && !!x.height);
  if (!m) return null;
  const k = Math.min(1, 4096 / Math.max(m.width!, m.height!));
  const even = (v: number) => Math.max(16, Math.round((v * k) / 2) * 2);
  return [even(m.width!), even(m.height!)];
}

/** A clip back to how it first looked in the frame: centred, fitted, upright, solid. */
export function resetPicture(c: Clip): Clip {
  const next = {...c};
  delete next.x;
  delete next.y;
  delete next.scale;
  delete next.rotation;
  delete next.opacity;
  delete next.flip_h;
  delete next.flip_v;
  delete next.crop;
  return next;
}

export type Side = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** The position that puts a clip's box against an edge of the frame, or centred on one axis (the web's Align
 *  buttons). The box's turned outline is what touches the edge; the other axis stays. */
export function alignTo(c: Clip, b: Box, side: Side, W: number, H: number): {x: number; y: number} {
  const a = (b.rot * Math.PI) / 180;
  const halfW = (Math.abs(b.w * Math.cos(a)) + Math.abs(b.h * Math.sin(a))) / 2;
  const halfH = (Math.abs(b.w * Math.sin(a)) + Math.abs(b.h * Math.cos(a))) / 2;
  // The box's centre may sit off the clip's position (a crop); keep that offset.
  const [ox, oy] = [b.cx - (c.x ?? 0), b.cy - (c.y ?? 0)];
  let [x, y] = [c.x ?? 0, c.y ?? 0];
  if (side === 'left') x = -W / 2 + halfW - ox;
  else if (side === 'right') x = W / 2 - halfW - ox;
  else if (side === 'hcenter') x = -ox;
  else if (side === 'top') y = -H / 2 + halfH - oy;
  else if (side === 'bottom') y = H / 2 - halfH - oy;
  else y = -oy;
  return {x: Math.round(x) || 0, y: Math.round(y) || 0};
}
