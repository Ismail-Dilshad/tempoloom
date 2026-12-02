// Dragging a library file onto the timeline. The window takes file drops from the desktop (Tauri), which
// turns off the page's own drag and drop, so this follows the pointer itself: a small ghost under it, the
// lane it would land on lit, and on release the file goes there (or onto a new track at the top or bottom
// edge) at the time under the pointer.
import type {Id} from '@/types/project';

/** Where it lands: a track, or a new track above or below the others. */
export type DropTarget = Id | 'new-top' | 'new-bottom';
type Handler = (media: Id, target: DropTarget, t: number) => void;

let handler: Handler | null = null;
/** The App says what a drop does. Answers a function that stops listening. */
export function onMediaDrop(fn: Handler): () => void {
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}

/** Where on the timeline the point is: the target under it and the time (from the timeline's zoom). */
export function dropAt(x: number, y: number): {target: DropTarget; t: number; el: HTMLElement} | null {
  const el = document.elementFromPoint(x, y);
  const edge = el?.closest<HTMLElement>('.ed-lane-new');
  const lane = el?.closest<HTMLElement>('.ed-lane[data-track]');
  const inner = el?.closest<HTMLElement>('.ed-inner');
  const at = edge ?? lane;
  if (!at || !inner) return null;
  const zoom = Number(inner.dataset.zoom) || 40;
  const t = Math.max(0, (x - inner.getBoundingClientRect().left) / zoom);
  const target: DropTarget = edge ? (edge.dataset.new === 'top' ? 'new-top' : 'new-bottom') : lane!.dataset.track!;
  return {target, t, el: at};
}

/** Starts following the pointer from a library tile; a press without a drag stays a click. */
export function startMediaDrag(e: PointerEvent | React.PointerEvent, media: Id, name: string) {
  if (e.button !== 0) return;
  const [x0, y0] = [e.clientX, e.clientY];
  let ghost: HTMLElement | null = null;
  let lit: HTMLElement | null = null;
  const light = (el: HTMLElement | null) => {
    if (lit === el) return;
    lit?.classList.remove('ed-drop-to');
    el?.classList.add('ed-drop-to');
    lit = el;
  };
  const move = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      ghost = document.createElement('div');
      ghost.className = 'ed-drag-ghost';
      ghost.textContent = name;
      document.body.append(ghost);
      document.body.classList.add('ed-dragging-media');
    }
    ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 12}px)`;
    light(dropAt(ev.clientX, ev.clientY)?.el ?? null);
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    light(null);
    if (!ghost) return;
    ghost.remove();
    document.body.classList.remove('ed-dragging-media');
    const at = dropAt(ev.clientX, ev.clientY);
    if (at) handler?.(media, at.target, at.t);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
