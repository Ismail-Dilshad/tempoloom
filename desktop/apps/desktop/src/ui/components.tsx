// Shared building blocks. Areas of the editor (features/) compose these; styles are in base.css.
import type {ReactNode} from 'react';

export function Panel({title, actions, children, className = '', label}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <section className={`panel ${className}`} aria-label={label}>
      {(title || actions) && (
        <header className="panel-head">
          {title && <h2 className="panel-title">{title}</h2>}
          <span className="spacer" />
          {actions}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function IconButton({label, children, pressed, onClick}: {
  label: string;
  children: ReactNode;
  pressed?: boolean;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
}

/** Tabs that only change what is shown (selection is the parent's state). */
export function Tabs<T extends string>({items, value, onChange, label, text}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  text?: boolean;
}) {
  return (
    <div className={`tabs${text ? ' text' : ''}`} role="tablist" aria-label={label}>
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          role="tab"
          className="tab"
          aria-selected={item.id === value}
          onClick={() => onChange(item.id)}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A labelled slider row (display only in step 1). */
export function SliderField({label, value, min = 0, max = 100, unit = ''}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
}) {
  const id = `f-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} defaultValue={value} />
      <output htmlFor={id}>
        {value}
        {unit}
      </output>
    </div>
  );
}
