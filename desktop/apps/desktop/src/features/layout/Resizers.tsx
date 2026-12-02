// Panel sizes, as the web editor's edLayout and edAiResizer: the edges between the workspace's panels drag
// (the library's right edge, the details panel's edge, the timeline's top; in the Media layout the details
// edge sizes the preview instead), a double-click puts one back, and the sizes are remembered on this
// computer. The Ask AI drawer's edge drags too, or moves with the arrow keys.
import {useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent} from 'react';

/** c1 the library's width, c2 the details panel's, tl the timeline's height; in the Media layout, cv the
 *  preview's width and cm the library's. */
export type SizeKey = 'c1' | 'c2' | 'tl' | 'cv' | 'cm';
const KEYS: SizeKey[] = ['c1', 'c2', 'tl', 'cv', 'cm'];
type Sizes = Partial<Record<SizeKey, number>>;
const SIZES = 'editor-workspace-layout';

export function loadSizes(): Sizes {
  try {
    const v = JSON.parse(localStorage.getItem(SIZES) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([k, n]) => KEYS.includes(k as SizeKey) && Number.isFinite(n))) as Sizes;
  } catch {
    return {};
  }
}

function saveSizes(s: Sizes) {
  try {
    localStorage.setItem(SIZES, JSON.stringify(s));
  } catch {
    // storage off: the sizes last until the window closes
  }
}

/**
 * A panel's size after its edge moved `moved` pixels (right or down is positive): the library grows with its
 * right edge; the details, the preview and the timeline grow as their edge moves toward them. `scale` is how
 * much the side panels shrink while Ask AI is open (the stylesheet's --ed-side-scale).
 */
export function dragged(key: SizeKey, size: number, moved: number, scale = 1): number {
  // (never below zero: a negative size would void the stylesheet's rule; its limits do the rest)
  return Math.max(0, size + moved * (key === 'c1' || key === 'cm' ? 1 : -1)) / (scaled(key) ? scale : 1);
}
/** The side panels' sizes are kept as if Ask AI were closed (the Media layout's are not scaled). */
const scaled = (key: SizeKey) => key === 'c1' || key === 'c2';

const mediaLayout = (ws: HTMLElement) =>
  ws.dataset.layout === 'media' && (typeof matchMedia === 'undefined' || matchMedia('(min-width: 1051px)').matches);

/** The three handles over the workspace's edges. `layout` and `aiOpen` move the panels, so the handles follow. */
export function WorkspaceResizers({layout, aiOpen}: {layout: string; aiOpen: boolean}) {
  const left = useRef<HTMLElement>(null);
  const right = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLElement>(null);
  const sizes = useRef<Sizes>(loadSizes());

  const ws = () => left.current?.parentElement ?? null;
  const panels = (w: HTMLElement) => ({
    c1: w.querySelector<HTMLElement>('.ed-lib'),
    c2: w.querySelector<HTMLElement>('.ed-props'),
    tl: w.querySelector<HTMLElement>('.ed-tl'),
    cv: w.querySelector<HTMLElement>('.ed-view'),
    cm: w.querySelector<HTMLElement>('.ed-lib'),
  });

  /** Puts each handle on its edge. */
  const place = useCallback(() => {
    const w = left.current?.parentElement;
    if (!w || !left.current || !right.current || !bottom.current) return;
    const p = panels(w);
    if (!p.c1 || !p.c2 || !p.tl) return;
    const root = w.getBoundingClientRect();
    const l = p.c1.getBoundingClientRect();
    const r = p.c2.getBoundingClientRect();
    const b = p.tl.getBoundingClientRect();
    Object.assign(left.current.style, {left: `${l.right - root.left}px`, top: `${l.top - root.top}px`, height: `${l.height}px`});
    // Media layout: the details sit beside the library, so their handle is on their right edge and runs down
    // beside the timeline: the preview's whole left edge sizes it.
    const media = mediaLayout(w);
    Object.assign(right.current.style, {
      left: `${media ? r.right - root.left : r.left - root.left - 8}px`,
      top: `${r.top - root.top}px`,
      height: `${media ? b.bottom - r.top : r.height}px`,
    });
    Object.assign(bottom.current.style, {top: `${b.top - root.top - 8}px`, left: `${b.left - root.left}px`, width: `${b.width}px`});
  }, []);

  // The remembered sizes, then the handles on their edges (again whenever the window or a panel changes size).
  useLayoutEffect(() => {
    const w = ws();
    if (!w) return;
    for (const [k, v] of Object.entries(sizes.current)) w.style.setProperty(`--ed-${k}`, `${v}px`);
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(place);
    watch.observe(w);
    for (const el of Object.values(panels(w))) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [place, layout, aiOpen]);

  // The Media layout has its own sizes: the library's edge sizes its library (cm), the details' edge the preview.
  const which = (rz: string): SizeKey => {
    const w = ws();
    if (!w || !mediaLayout(w)) return rz as SizeKey;
    return rz === 'c1' ? 'cm' : rz === 'c2' ? 'cv' : (rz as SizeKey);
  };

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const w = ws();
    const handle = e.currentTarget;
    if (!w) return;
    e.preventDefault();
    const key = which(handle.dataset.rz!);
    const panel = panels(w)[key];
    if (!panel) return;
    const vertical = key === 'tl';
    const start = vertical ? e.clientY : e.clientX;
    const size = vertical ? panel.offsetHeight : panel.offsetWidth;
    const scale = Number(getComputedStyle(w).getPropertyValue('--ed-side-scale')) || 1;
    handle.classList.add('on');
    const move = (ev: PointerEvent) => {
      w.style.setProperty(`--ed-${key}`, `${dragged(key, size, (vertical ? ev.clientY : ev.clientX) - start, scale)}px`);
      place();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      handle.classList.remove('on');
      // What the panel really came to (the stylesheet keeps each within its limits).
      const got = (vertical ? panel.offsetHeight : panel.offsetWidth) / (scaled(key) ? scale : 1);
      const kept = got || parseFloat(w.style.getPropertyValue(`--ed-${key}`));
      if (Number.isFinite(kept)) {
        sizes.current = {...sizes.current, [key]: kept};
        w.style.setProperty(`--ed-${key}`, `${kept}px`);
        saveSizes(sizes.current);
      }
      place();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const reset = (e: React.MouseEvent<HTMLElement>) => {
    const w = ws();
    if (!w) return;
    const key = which(e.currentTarget.dataset.rz!);
    const {[key]: _gone, ...rest} = sizes.current;
    sizes.current = rest;
    w.style.removeProperty(`--ed-${key}`);
    saveSizes(rest);
    place();
  };

  const handle = (rz: 'c1' | 'c2' | 'tl', ref: React.RefObject<HTMLElement | null>) => (
    <i ref={ref} className={`ed-rz ${rz === 'tl' ? 'h' : 'v'}`} data-rz={rz} aria-hidden="true" onPointerDown={down} onDoubleClick={reset} />
  );
  return (
    <>
      {handle('c1', left)}
      {handle('c2', right)}
      {handle('tl', bottom)}
    </>
  );
}

/** The Ask AI drawer's width: 320 to 720 pixels, never more than 55% of the editor, and always leaving the
 *  editor beside it 880 pixels (its panels' smallest sizes). */
export const AI_WIDTH = {min: 320, initial: 400, max: 720, maxShare: 0.55, editorMin: 880};
const AI_KEY = 'ed-ai-width';
export const aiMax = (host: number) =>
  Math.max(AI_WIDTH.min, Math.min(AI_WIDTH.max, Math.floor(host * AI_WIDTH.maxShare), host - AI_WIDTH.editorMin));
export const aiWidth = (want: number, host: number) => Math.round(Math.min(aiMax(host), Math.max(AI_WIDTH.min, want)));

function chosenAi(): number {
  try {
    const v = Number(localStorage.getItem(AI_KEY));
    return Number.isFinite(v) && v > 0 ? v : AI_WIDTH.initial;
  } catch {
    return AI_WIDTH.initial;
  }
}

/** The drawer's edge: drag it, or use the arrow keys (Shift for bigger steps), Home, End and Enter (back to the
 *  first width); a double-click puts it back too. */
export function AiResizer() {
  const el = useRef<HTMLDivElement>(null);
  const current = useRef(AI_WIDTH.initial);
  const host = () => el.current?.closest<HTMLElement>('.ed-editor-body') ?? null;
  const set = useCallback((want: number, keep = false) => {
    const h = host();
    const handle = el.current;
    if (!h || !handle) return;
    const w = h.clientWidth || 1600; // no layout (tests): as a wide window
    let next = aiWidth(want, w);
    h.style.setProperty('--ed-ai-w', `${next}px`);
    // The panels beside it have smallest sizes (the Media layout's preview most of all): when they no longer fit,
    // the drawer gives back the difference rather than covering them.
    const ws = h.querySelector<HTMLElement>('.ed-workspace');
    // (a few passes: the panels' rounding can leave a pixel or two)
    for (let pass = 0; ws && pass < 3 && next > AI_WIDTH.min; pass++) {
      const over = ws.scrollWidth - ws.clientWidth;
      if (over < 1) break;
      next = Math.max(AI_WIDTH.min, next - Math.ceil(over));
      h.style.setProperty('--ed-ai-w', `${next}px`);
    }
    current.current = next;
    handle.setAttribute('aria-valuemax', String(aiMax(w)));
    handle.setAttribute('aria-valuenow', String(next));
    handle.setAttribute('aria-valuetext', `${next} pixels wide`);
    if (keep)
      try {
        localStorage.setItem(AI_KEY, String(next));
      } catch {
        // storage off
      }
  }, []);

  // The chosen width; a smaller window lowers the maximum, and the drawer widens again up to the choice.
  useEffect(() => {
    set(chosenAi());
    const h = host();
    if (!h || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => set(chosenAi()));
    watch.observe(h);
    // a layout change moves the panels without changing the window
    const ws = h.querySelector('.ed-workspace');
    const layout = new MutationObserver(() => set(chosenAi()));
    if (ws) layout.observe(ws, {attributes: true, attributeFilter: ['data-layout']});
    return () => {
      watch.disconnect();
      layout.disconnect();
    };
  }, [set]);

  const sign = () => {
    const h = host();
    return h && getComputedStyle(h).direction === 'rtl' ? -1 : 1;
  };
  return (
    <div
      ref={el}
      className="ai-resize"
      tabIndex={0}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Ask AI"
      aria-controls="panel"
      aria-valuemin={AI_WIDTH.min}
      data-tooltip="Drag to resize · double-click to reset"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.preventDefault();
        const handle = e.currentTarget;
        handle.classList.add('on');
        // Toward the editor makes it wider: left in a left-to-right layout.
        const start = e.clientX;
        const width = current.current;
        const direction = sign();
        const move = (ev: PointerEvent) => set(width + (start - ev.clientX) * direction);
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          handle.classList.remove('on');
          set(current.current, true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => set(AI_WIDTH.initial, true)}
      onKeyDown={e => {
        const step = e.shiftKey ? 64 : 16;
        const toward = ({ArrowLeft: sign(), ArrowRight: -sign()} as Record<string, number>)[e.key];
        const h = host();
        const next = toward
          ? current.current + toward * step
          : e.key === 'Home'
            ? AI_WIDTH.min
            : e.key === 'End'
              ? aiMax(h?.clientWidth || 1600)
              : e.key === 'Enter'
                ? AI_WIDTH.initial
                : null;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        set(next, true);
      }}
    />
  );
}
