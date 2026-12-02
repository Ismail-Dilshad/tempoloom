// What the library offers, as the web editor's lists: filters (one-click colour looks), the text kinds and
// ready text styles. Only what the desktop clip can draw and export is kept from the web's text styles.
import type {Adjust, Clip} from '@/types/project';
import {cssFilter} from '@/features/player/playback';

type AdjKey = keyof Adjust;

/** One-click looks, as the web editor's ED_FILTERS. */
export const FILTERS: [string, string, Adjust][] = [
  ['none', 'Original', {}],
  ['vivid', 'Vivid', {saturation: 35, contrast: 15}],
  ['warm', 'Warm', {temperature: 40, saturation: 10}],
  ['cool', 'Cool', {temperature: -40, saturation: 5}],
  ['bw', 'Black & white', {saturation: -100, contrast: 15}],
  ['vintage', 'Vintage', {saturation: -30, temperature: 30, contrast: -10, vignette: 45}],
  ['faded', 'Faded', {contrast: -25, brightness: 8, saturation: -15}],
  ['drama', 'Dramatic', {contrast: 35, saturation: -10, vignette: 55, brightness: -5}],
  ['daylight', 'Daylight balance', {brightness: 7, contrast: 6, saturation: 6, temperature: -8}],
  ['interview', 'Soft interview', {brightness: 10, contrast: -9, saturation: -6, temperature: 10}],
  ['product', 'Product pop', {brightness: 8, contrast: 18, saturation: 15}],
  ['golden', 'Golden hour', {temperature: 32, contrast: 11, saturation: 12, vignette: 15}],
  ['urban', 'Overcast street', {temperature: -18, contrast: 19, saturation: -24}],
  ['night', 'Night street', {brightness: -8, contrast: 22, temperature: -31, saturation: -12, vignette: 36}],
  ['mono', 'Soft monochrome', {saturation: -100, contrast: -14, brightness: 9}],
  ['punchmono', 'High-contrast mono', {saturation: -100, contrast: 32, vignette: 22}],
];

/** The Filters tab's groups, as the web editor's ED_LIBRARY_FILTERS. */
export const FILTER_GROUPS: [string, string[]][] = [
  ['Everyday', ['none', 'daylight', 'interview', 'product', 'vivid']],
  ['Travel & outdoor', ['warm', 'cool', 'golden', 'urban', 'night']],
  ['Editorial', ['bw', 'mono', 'punchmono', 'vintage', 'faded', 'drama']],
];

/** Whether two sets of adjustments look the same (a missing value is 0). */
export const sameAdj = (a: Adjust | undefined, b: Adjust) => {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b)]) as Set<AdjKey>;
  return [...keys].every(k => (a?.[k] ?? 0) === (b[k] ?? 0));
};

/** A filter card's picture, as the web editor draws it: the CSS filter, with warmth as sepia and coolness as a
 *  hue turn (the player paints warmth over the picture instead, which a card's CSS cannot). */
export function filterArt(a: Adjust): string {
  const f = cssFilter(a);
  if (!a.temperature) return f;
  const t = a.temperature > 0 ? `sepia(${a.temperature / 200})` : `hue-rotate(${a.temperature / 5}deg)`;
  return f === 'none' ? t : `${f} ${t}`;
}

/** The clip with a filter's look (Original takes the adjustments away). */
export function withFilter(c: Clip, id: string): Clip {
  const f = FILTERS.find(x => x[0] === id)?.[2] ?? {};
  const next = {...c, adj: Object.keys(f).length ? {...f} : undefined};
  if (!next.adj) delete next.adj;
  return next;
}

/** A text clip's look and place; the timeline decides its track and start. */
export type TextFields = Pick<Clip, 'text' | 'size' | 'color' | 'text_box' | 'box_color' | 'align' | 'shadow' | 'stroke' | 'stroke_color' | 'upper' | 'x' | 'y' | 'dur'>;

/** The Add text kinds: name, letter size (frame pixels), and a box behind (Caption). */
export const TEXT_TYPES: [string, number, number, boolean][] = [
  ['Title', 96, 800, false],
  ['Subtitle', 64, 600, false],
  ['Body text', 44, 500, false],
  ['Caption', 40, 700, true],
];

/** An Add text kind as a clip's fields (the Caption sits low, in a box, as on the web). */
export function textType(i: number, height: number): TextFields {
  const [name, size, , box] = TEXT_TYPES[i] ?? TEXT_TYPES[0]!;
  return {
    text: name,
    size,
    color: '#ffffff',
    dur: 3,
    ...(box ? {text_box: true, box_color: '#000000', shadow: false, y: Math.round(0.32 * height)} : {}),
  };
}

interface Style {
  name: string;
  text: string;
  size: number;
  color?: string;
  box?: string;
  stroke?: [number, string];
  align?: 'left';
  shadow?: boolean;
  upper?: boolean;
  /** Where it sits, as parts of the frame's width and height from the centre. */
  x?: number;
  y?: number;
  dur?: number;
}

/**
 * The web editor's ready text styles (ED_TTPL). Sizes are pixels of a frame 1280 wide, as on the web; x and y
 * are parts of the frame's width and height from the centre. Weight, line height, letter spacing and the in and out
 * animations are not in the desktop clip yet, so those parts of a style are left out.
 */
export const TEXT_STYLES: Style[] = [
  {name: 'Lower third', text: 'Name Surname', size: 40, box: '#000000', align: 'left', shadow: false, x: -0.2, y: 0.34, dur: 4},
  {name: 'Headline', text: 'Big news', size: 96, stroke: [6, '#000000'], upper: true},
  {name: 'Subscribe', text: 'Subscribe', size: 48, box: '#e5252a', shadow: false, y: 0.3},
  {name: 'Quote', text: '"A short quote here"', size: 44, dur: 5},
  {name: 'Intro hook', text: 'Here is what changed', size: 68, stroke: [4, '#0d1420'], y: -0.25, dur: 3},
  {name: 'Step badge', text: 'STEP 01', size: 42, box: '#1645a8', shadow: false, x: -0.25, y: -0.28, dur: 4},
  {name: 'Price tag', text: '$29.00', size: 58, color: '#102320', box: '#84f0c3', shadow: false, x: 0.22, y: 0.22, dur: 4},
  {name: 'Location credit', text: 'Location • Day 01', size: 34, box: '#1b2640', shadow: false, x: -0.22, y: 0.32, dur: 4},
  {name: 'Tutorial note', text: 'Tip: Start here', size: 42, color: '#101c34', box: '#e7eeff', shadow: false, y: 0.31, dur: 5},
  {name: 'Chapter heading', text: 'Chapter 01', size: 76, dur: 4},
];

/** A text style as a clip's fields for a frame this size. */
export function textStyle(i: number, width: number, height: number): TextFields {
  const s = TEXT_STYLES[i] ?? TEXT_STYLES[0]!;
  const f: TextFields = {text: s.text, size: Math.round((s.size * width) / 1280), color: s.color ?? '#ffffff', dur: s.dur ?? 3};
  if (s.box) Object.assign(f, {text_box: true, box_color: s.box});
  if (s.stroke) Object.assign(f, {stroke: s.stroke[0], stroke_color: s.stroke[1]});
  if (s.align) f.align = s.align;
  if (s.shadow === false) f.shadow = false;
  if (s.upper) f.upper = true;
  if (s.x) f.x = Math.round(s.x * width);
  if (s.y) f.y = Math.round(s.y * height);
  return f;
}
