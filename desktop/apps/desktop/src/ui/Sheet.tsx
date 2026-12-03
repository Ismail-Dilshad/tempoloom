// The small settings forms that open from a button (the player's Custom size, the details panel's Modify), one
// quiet design for both (ui/cc/sheet.css): a title, the fields, then Cancel and Apply. Enter applies, Escape or
// Cancel leaves everything as it was.
import type {ReactNode} from 'react';
import {SoftNumber} from '@/ui/SoftNumber';

export function Sheet({
  title,
  ok = true,
  submit = 'Apply',
  cancel = 'Cancel',
  onCancel,
  onSubmit,
  className = '',
  children,
}: {
  title: string;
  ok?: boolean;
  /** The submit button's name. */
  submit?: string;
  /** The cancel button's name (null: none, for a sheet whose changes apply as they are made). */
  cancel?: string | null;
  onCancel: () => void;
  onSubmit: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      className={`cc cc-sheet ${className}`}
      onSubmit={e => {
        e.preventDefault();
        if (ok) onSubmit();
      }}
    >
      <h3 className="cc-sheet-title">{title}</h3>
      <div className="cc-sheet-body">{children}</div>
      <footer className="cc-sheet-foot">
        {cancel !== null && (
          <button type="button" className="cc-btn sm ghost" onClick={onCancel}>
            {cancel}
          </button>
        )}
        <button type="submit" className="cc-btn sm primary" disabled={!ok}>
          {submit}
        </button>
      </footer>
    </form>
  );
}

/** A size is 16 to 8192 pixels each way. */
export const sizeOk = (w: number, h: number) => [w, h].every(v => Number.isFinite(v) && v >= 16 && v <= 8192);

/** A width and a height in pixels, with the ratio they make shown as they are typed. */
export function SizeFields({w, h, onW, onH, ids, step = 1}: {w: number; h: number; onW: (v: number) => void; onH: (v: number) => void; ids: [string, string]; step?: number}) {
  const field = (id: string, label: string, value: number, set: (v: number) => void, first = false) => (
    <div className="cc-sheet-field">
      <label htmlFor={id}>{label}</label>
      <span className="cc-sheet-input cc-input-surface">
        <SoftNumber id={id} value={value} min={16} max={8192} step={step} autoFocus={first} onInput={set} />
        <span aria-hidden="true">px</span>
      </span>
    </div>
  );
  return (
    <div className="cc-sheet-size">
      {field(ids[0], 'Width', w, onW, true)}
      <span className="cc-sheet-x" aria-hidden="true">
        ×
      </span>
      {field(ids[1], 'Height', h, onH)}
      <output className="cc-sheet-ratio" aria-live="polite">
        {sizeOk(w, h) ? `Ratio ${ratioText(w, h)}` : 'Use 16 to 8192 pixels'}
      </output>
    </div>
  );
}

/** A ratio in small whole numbers (16:9), or as a decimal when there are none (1.39:1). */
function ratioText(w: number, h: number): string {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(Math.round(w), Math.round(h));
  const a = Math.round(w) / g;
  const b = Math.round(h) / g;
  return a <= 32 && b <= 32 ? `${a}:${b}` : `${(w / h).toFixed(2)}:1`;
}
