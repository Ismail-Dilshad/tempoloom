// The parts every Settings page is built from, so the pages look and behave alike: a page with its title (and a
// footer of actions), pills for a small choice, flat rows that open in place, a label with its control, one soft
// panel for what stands apart (a form, a video found, a teaching running), a switch and a spinner. Nothing here
// draws a box inside another box: rows are open lines that soften on hover, and a panel is a fill, not a frame.
import type {ComponentPropsWithoutRef, ReactNode} from 'react';
import {Icon, type IconName} from '@/ui/Icon';

/** A Settings page: its title and what it is for, something beside the title (`aside`), the page, and a
 * footer of actions along the bottom (`foot`). */
export function SetPage({title, note, aside, foot, className = '', children}: {title: string; note?: ReactNode; aside?: ReactNode; foot?: ReactNode; className?: string; children: ReactNode}) {
  return (
    <div className={`cc-set-body ${className}`}>
      <header className="cc-set-heading">
        <div>
          <h3>{title}</h3>
          {note && <p className="cc-set-note">{note}</p>}
        </div>
        {aside}
      </header>
      {children}
      {foot && <footer className="cc-set-foot">{foot}</footer>}
    </div>
  );
}

export interface Pill<T extends string> {
  id: T;
  label: ReactNode;
  icon?: IconName;
  /** How many it holds, shown after the label. */
  count?: number;
}

/** A small choice (one of a few), as pills. */
export function Pills<T extends string>({label, value, options, onChange, disabled, className = ''}: {label: string; value: T; options: Pill<T>[]; onChange: (id: T) => void; disabled?: boolean; className?: string}) {
  return (
    <div className={`cc-set-pills ${className}`} role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} disabled={disabled} onClick={() => onChange(o.id)}>
          {o.icon && <Icon name={o.icon} />}
          <span>{o.label}</span>
          {o.count != null && <small className="cc-set-count">{o.count}</small>}
        </button>
      ))}
    </div>
  );
}

/** A list of rows. */
export function Rows({label, className = '', children}: {label?: string; className?: string; children: ReactNode}) {
  return (
    <ul className={`cc-set-rows ${className}`} aria-label={label}>
      {children}
    </ul>
  );
}

/** A row that opens in place: a mark (an icon) if it has one, its title and a line about it, a word at the end
 * (`tag`; `active` marks the one in use), and what it shows when open (`children`). */
export function Row({open, onToggle, mark, markOn, title, caption, tag, active, label, disabled, children}: {
  open: boolean;
  onToggle: () => void;
  mark?: IconName;
  /** The mark is tinted (something of yours). */
  markOn?: boolean;
  title: ReactNode;
  caption?: ReactNode;
  tag?: ReactNode;
  active?: boolean;
  /** The row's name for assistive tech, when its text is not enough. */
  label?: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="cc-set-entry" data-open={open ? '' : undefined}>
      <button type="button" className="cc-set-row" data-mark={mark ? '' : undefined} aria-expanded={open} aria-label={label} disabled={disabled} onClick={onToggle}>
        {mark && (
          <span className="cc-set-mark" data-on={markOn ? '' : undefined} aria-hidden="true">
            <Icon name={mark} />
          </span>
        )}
        <span className="cc-set-row-text">
          <b dir="auto">{title}</b>
          {caption && (
            <span className="cc-set-row-caption" dir="auto">
              {caption}
            </span>
          )}
        </span>
        {tag != null && (
          <span className="cc-set-row-tag" data-active={active ? '' : undefined}>
            {tag}
          </span>
        )}
        <Icon name="chevron-down" />
      </button>
      {open && children}
    </li>
  );
}

/** A row's place in a list, holding something else for now (a form, while it is changed). */
export function RowSlot({children}: {children: ReactNode}) {
  return (
    <li className="cc-set-entry" data-open="">
      {children}
    </li>
  );
}

/** What an open row shows below its title, lined up with the title. */
export function RowMore({className = '', children}: {className?: string; children: ReactNode}) {
  return <div className={`cc-set-more ${className}`}>{children}</div>;
}

/** A label and its control on one line (no box around it). */
export function Line({title, note, children}: {title: ReactNode; note?: ReactNode; children: ReactNode}) {
  return (
    <div className="cc-set-line">
      <span className="cc-set-line-text">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {children}
    </div>
  );
}

/** One soft panel: something that stands apart on the page. */
export function Panel({className = '', ...rest}: ComponentPropsWithoutRef<'section'>) {
  return <section className={`cc-set-panel ${className}`} {...rest} />;
}

/** An on/off switch; `children` is shown beside it. */
export function Switch({on, onChange, label, disabled, className = '', children}: {on: boolean; onChange: (on: boolean) => void; label?: string; disabled?: boolean; className?: string; children?: ReactNode}) {
  return (
    <button type="button" role="switch" className={`cc-switch ${className}`} aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="cc-track" aria-hidden="true" />
      {children}
    </button>
  );
}

/** Something is happening. */
export function Spinner({small}: {small?: boolean}) {
  return <span className={`cc-set-spin${small ? ' sm' : ''}`} aria-hidden="true" />;
}
