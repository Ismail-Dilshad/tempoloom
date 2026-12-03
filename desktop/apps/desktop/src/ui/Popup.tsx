// A dropdown by the button that opened it, as the web editor's Pop: the one dropdown surface, placed
// under the button (or above when there is no room), closed by a click elsewhere, Escape or Tab, and
// walked with the arrow keys.
import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

interface Props {
  id?: string;
  anchor: HTMLElement;
  label: string;
  role?: 'menu' | 'dialog';
  align?: 'start' | 'center' | 'end';
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}

export function Popup({id, anchor, label, role = 'menu', align = 'start', onClose, children}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({left: -9999, top: -9999});

  useLayoutEffect(() => {
    const pop = el.current;
    if (!pop) return;
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight, below = innerHeight - r.bottom - 8;
    const up = below < h && r.top > below;
    const left = align === 'end' ? r.right - w : align === 'center' ? r.left + r.width / 2 - w / 2 : r.left;
    setAt({
      left: Math.max(8, Math.min(left, innerWidth - w - 8)),
      top: up ? Math.max(8, r.top - h - 6) : Math.min(innerHeight - h - 8, r.bottom + 6),
    });
    if (role === 'menu') {
      const selected = pop.querySelector<HTMLElement>('.pop-item[aria-checked=true]:not(:disabled)');
      (selected ?? pop.querySelector<HTMLElement>('.pop-item:not(:disabled)'))?.focus();
    }
    anchor.setAttribute('aria-expanded', 'true');
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop.contains(t) && !anchor.contains(t)) onClose(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      anchor.setAttribute('aria-expanded', 'false');
    };
  }, [anchor, align, role, onClose]);

  const keys = (e: React.KeyboardEvent) => {
    const items = [...(el.current?.querySelectorAll<HTMLElement>('.pop-item:not(:disabled)') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if (e.key === 'Tab') onClose(true);
    else if (role === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };

  return createPortal(
    <div ref={el} id={id} className="pop dropdown-surface" role={role} aria-label={label} style={{position: 'fixed', left: at.left, top: at.top}} onKeyDown={keys}>
      {children}
    </div>,
    anchor.closest('[aria-modal=true]') ?? document.body,
  );
}
