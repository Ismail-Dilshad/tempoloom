// A modal dialog with the web app's markup (#modal .modal .dialog), so its styles apply: a dimmed,
// blurred backdrop and the dialog in the middle. The content brings its own header and close button.
// Escape or the backdrop closes it, Tab stays inside it, and focus goes back where it was when it closes.
import {useEffect, useRef, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

interface Props {
  /** The dialog's name for screen readers (its title). */
  label: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({label, wide, onClose, children}: Props) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('input, select, button[type=submit]')?.focus();
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation(); // the editor's shortcuts stay off while a dialog is open
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
    if (e.key !== 'Tab' || !box.current) return;
    const controls = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
    const first = controls[0];
    const last = controls.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  return createPortal(
    <div id="modal">
      <div className="modal" role="dialog" aria-modal="true" aria-label={label} onKeyDown={onKeyDown} onMouseDown={e => e.target === e.currentTarget && onClose()}>
        <div ref={box} className={`dialog${wide ? ' wide' : ''}`}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
