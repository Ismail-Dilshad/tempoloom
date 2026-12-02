// A number field that is quick to type into, used by the details panel's rows and the settings popups. Clicking
// it (or tabbing to it) empties it, with the current value still shown faintly as a placeholder, so a new number
// can be typed at once. Leaving it empty puts the value back; Enter or leaving it with a number saves that number;
// Escape puts the value back.
import {useRef, useState} from 'react';

interface Props {
  id: string;
  /** The field's name when no <label> names it. */
  label?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  autoFocus?: boolean;
  required?: boolean;
  /** Each number as it is typed (the popups follow along). */
  onInput?: (v: number) => void;
  /** The number when it is entered: Enter, or leaving the field (the details panel saves it then). */
  onCommit?: (v: number) => void;
}

export function SoftNumber({id, label, value, min, max, step, autoFocus, required, onInput, onCommit}: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  // what is typed, read when the field is left (the state may not have caught up yet)
  const typed = useRef('');
  const type = (t: string) => {
    typed.current = t;
    setText(t);
  };
  const shown = String(value);
  const finish = () => {
    const t = typed.current.trim();
    const v = Number(t);
    if (t !== '' && Number.isFinite(v) && v !== value) onCommit?.(v);
    type('');
    setEditing(false);
  };
  return (
    <input
      type="number"
      id={id}
      aria-label={label}
      min={min}
      max={max}
      step={step}
      required={required}
      autoFocus={autoFocus}
      value={editing ? text : shown}
      placeholder={shown}
      onFocus={() => {
        type('');
        setEditing(true);
      }}
      onChange={e => {
        type(e.target.value);
        setEditing(true);
        const v = e.target.valueAsNumber;
        if (e.target.value !== '' && Number.isFinite(v)) onInput?.(v);
      }}
      onBlur={finish}
      onKeyDown={e => {
        if (e.key === 'Enter' && onCommit) {
          e.preventDefault();
          finish();
          e.currentTarget.blur();
        } else if (e.key === 'Escape' && editing && typed.current !== '') {
          // the first Escape puts the value back; a second one goes on to close what holds the field
          e.stopPropagation();
          type('');
        }
      }}
    />
  );
}
