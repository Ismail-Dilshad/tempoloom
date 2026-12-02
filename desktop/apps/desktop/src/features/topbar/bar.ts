// The top bar's workspace layout (Default or Media), remembered on this computer.
/** The workspace layouts: Default (library, preview and details over the timeline) or Media (the preview on the
 *  right, full height). */
export const LAYOUTS = [
  ['default', 'Default'],
  ['media', 'Media'],
] as const;
export type Layout = (typeof LAYOUTS)[number][0];

const KEY = 'editor-layout';

export function savedLayout(): Layout {
  try {
    const v = localStorage.getItem(KEY);
    return LAYOUTS.some(([id]) => id === v) ? (v as Layout) : 'default';
  } catch {
    return 'default';
  }
}

export function saveLayout(l: Layout) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // private storage off: the choice lasts until the window closes
  }
}
