import {useCallback, useId, useRef, useState} from 'react';
import {Icon} from './Icon';
import {Popup} from './Popup';

interface Props<T extends string | number> {
  label: string;
  value: T | undefined;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  compact?: boolean;
}

export function Dropdown<T extends string | number>({label, value, options, onChange, compact}: Props<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);
  return (
    <>
      <button ref={trigger} type="button" className={`cc-btn cc-select ${compact ? 'sm' : 'cc-select-field'}`}
        aria-label={label} aria-haspopup="menu" aria-controls={open ? id : undefined} aria-expanded={open}
        disabled={!options.length} onClick={() => setOpen(!open)} onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}>
        <span>{options.find(([key]) => key === value)?.[1] ?? value ?? '—'}</span>
        <Icon name="chevron-down" />
      </button>
      {open && trigger.current && (
        <Popup id={id} anchor={trigger.current} label={label} align={compact ? 'end' : 'start'} onClose={close}>
          {options.map(([key, name]) => (
            <button key={key} type="button" className="pop-item" role="menuitemradio" aria-checked={value === key}
              onClick={() => { close(true); onChange(key); }}>
              <span>{name}</span>
            </button>
          ))}
        </Popup>
      )}
    </>
  );
}
