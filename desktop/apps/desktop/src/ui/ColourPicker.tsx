import {useLayoutEffect, useRef, useState, type PointerEvent} from 'react';
import {parseGradient, gradientBackground, gradientTypes, type GradientType} from '@/lib/background';
import {Icon} from './Icon';

const historyKey = 'cutecut.recent-colours';
const channels = ['Red', 'Green', 'Blue'] as const;
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function recentColours(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    if (!Array.isArray(saved)) return [];
    const paints = saved.filter((item): item is string => typeof item === 'string' && (isHex(item) || !!parseGradient(item)));
    return [...new Set(paints.map(item => item.toLowerCase()))].slice(0, 8);
  } catch {
    return [];
  }
}

function channelValue(hex: string, index: number, value: number) {
  const offset = 1 + index * 2;
  return hex.slice(0, offset) + value.toString(16).padStart(2, '0') + hex.slice(offset + 2);
}

function parseEntry(text: string, rgb: boolean): string | null {
  if (!rgb) {
    const hex = text.startsWith('#') ? text : '#' + text;
    return isHex(hex) ? hex.toLowerCase() : null;
  }
  if (!/^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/.test(text)) return null;
  const values = text.split(',').map(Number);
  return values.every(n => n <= 255) ? '#' + values.map(n => n.toString(16).padStart(2, '0')).join('') : null;
}

interface Props {
  id: string;
  label: string;
  value: string;
  custom?: boolean;
  allowGradient?: boolean;
  onPreview?: (value: string | null) => void;
  onChange: (value: string) => void;
}

export function ColourPicker({id, label, value, custom, allowGradient, onPreview, onChange}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={trigger} type="button" id={id} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        className={custom ? 'cc-sheet-pick' : 'cc-dot-pick'} data-tooltip={custom ? 'Custom colour' : label}
        style={custom ? undefined : {background: value}} onClick={() => setOpen(true)}>
        {custom && <Icon name="plus" />}
      </button>
      {open && trigger.current && (
        <ColourEditor allowGradient={allowGradient} anchor={trigger.current} label={label} value={value} onPreview={onPreview} onChange={onChange} close={() => setOpen(false)} />
      )}
    </>
  );
}

function ColourEditor({anchor, label, value, allowGradient, onPreview, onChange, close}: Omit<Props, 'id'> & {anchor: HTMLElement; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original] = useState(() => isHex(value) || (allowGradient && parseGradient(value)) ? value.toLowerCase() : '#000000');
  const initial = parseGradient(original);
  const initialStops = initial?.stops;
  const [type, setType] = useState<GradientType>(initial?.type ?? 'Horizontal');
  const [stops, setStops] = useState<[string, string]>(() => initialStops ?? [original, original === '#ffffff' ? '#000000' : '#ffffff']);
  const [gradient, setGradient] = useState(!!initialStops);
  const [active, setActive] = useState<0 | 1>(0);
  const colour = stops[active];
  const paint = gradient ? gradientBackground(type, ...stops) : colour;
  const [rgb, setRgb] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (rgb ? [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16)).join(', ') : colour);
  const [recent] = useState(() => recentColours().filter(item => allowGradient || isHex(item)));
  const preview = useRef(onPreview);
  preview.current = onPreview;
  const valid = draft === null || parseEntry(text, rgb) !== null;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const left = r.left >= el.offsetWidth + 16 ? r.left - el.offsetWidth - 8 : r.right + 8;
      el.style.left = Math.max(8, Math.min(left, innerWidth - el.offsetWidth - 8)) + 'px';
      el.style.top = Math.max(8, Math.min(r.top, innerHeight - el.offsetHeight - 8)) + 'px';
    };
    place();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(el);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      observer?.disconnect();
      el.close();
      preview.current?.(null);
      anchor.focus({preventScroll: true});
    };
  }, [anchor]);

  useLayoutEffect(() => {
    preview.current?.(paint === original ? null : paint);
  }, [original, paint]);

  const restore = (item: string) => {
    const saved = parseGradient(item);
    setGradient(!!saved);
    setType(saved?.type ?? 'Horizontal');
    setStops(saved?.stops ?? [item, item === '#ffffff' ? '#000000' : '#ffffff']);
    setActive(0);
    setDraft(null);
  };
  const choose = (next: string) => {
    setStops(active === 0 ? [next, stops[1]] : [stops[0], next]);
    setDraft(null);
  };
  // The spectrum has six hue segments, with white above the midpoint and black below.
  const sampleSpectrum = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (n: number) => Math.max(0, Math.min(1, n));
    const hue = 6 * fraction((event.clientX - bounds.left) / bounds.width);
    const light = 1 - fraction((event.clientY - bounds.top) / bounds.height);
    const chroma = 1 - Math.abs(2 * light - 1);
    const rgb = [0, 4, 2].map(offset => {
      const k = (hue + offset) % 6;
      const pure = fraction(Math.abs(k - 3) - 1);
      return Math.round(255 * (light + chroma * (pure - 0.5))).toString(16).padStart(2, '0');
    });
    choose('#' + rgb.join(''));
  };
  const apply = () => {
    if (!valid) return;
    try {
      localStorage.setItem(historyKey, JSON.stringify([paint, ...recentColours().filter(c => c !== paint)].slice(0, 8)));
    } catch { /* The picker also works without persistent storage. */ }
    if (paint !== original) onChange(paint);
    close();
  };

  return (
    <dialog ref={dialog} className="cc cc-colour-editor" aria-label={label + ' colour picker'}
      onCancel={e => { e.preventDefault(); close(); }}
      onClick={e => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
      }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); apply(); }
      }}>
      <header><strong>{label}</strong><button type="button" className="cc-colour-original" aria-label="Restore original colour"
        title="Restore original colour" style={{background: original}} onClick={() => restore(original)} /><span aria-label="Selected colour" style={{background: paint}} /></header>
      <div className="cc-colour-spectrum" aria-hidden="true"
        onPointerDown={e => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          sampleSpectrum(e);
        }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) sampleSpectrum(e); }} />
      {allowGradient && <div className="cc-colour-modes" role="group" aria-label="Fill">
        <button type="button" aria-pressed={!gradient} onClick={() => { setGradient(false); setDraft(null); }}>Solid</button>
        <button type="button" aria-pressed={gradient} onClick={() => { setGradient(true); setDraft(null); }}>Gradient</button>
      </div>}
      {gradient && <div className="cc-colour-modes" role="group" aria-label="Gradient type">
        {gradientTypes.map(shape => <button key={shape} type="button" aria-pressed={type === shape} onClick={() => setType(shape)}>{shape}</button>)}
      </div>}
      {gradient && <div className="cc-colour-stops" style={{background: paint}} role="group" aria-label="Gradient stops">
        {([0, 1] as const).map(i => <button key={i} type="button" aria-label={i ? 'End colour' : 'Start colour'} aria-pressed={active === i}
          style={{background: stops[i]}} onClick={() => { setActive(i); setDraft(null); }} />)}
      </div>}
      {channels.map((name, index) => {
        const amount = parseInt(colour.slice(1 + index * 2, 3 + index * 2), 16);
        return <label className="cc-colour-channel" key={name}>
          <span>{name}</span>
          <input type="range" min={0} max={255} value={amount} aria-label={name}
            style={{background: `linear-gradient(to right, ${channelValue(colour, index, 0)}, ${channelValue(colour, index, 255)})`}}
            onChange={e => choose(channelValue(colour, index, Number(e.target.value)))} />
          <output>{amount}</output>
        </label>;
      })}
      <div className="cc-colour-entry">
        <div className="cc-colour-modes" role="group" aria-label="Colour notation">
          {['Hex', 'RGB'].map((mode, i) => <button type="button" key={mode} aria-pressed={rgb === Boolean(i)}
            onClick={() => { setRgb(Boolean(i)); setDraft(null); }}>{mode}</button>)}
        </div>
        <input className="cc-input-surface" aria-label={rgb ? 'RGB colour' : 'Hex colour'} dir="ltr" autoComplete="off" spellCheck={false}
          value={text} aria-invalid={!valid} onChange={e => {
            const raw = e.target.value;
            const next = parseEntry(raw, rgb);
            if (next) choose(next);
            setDraft(raw);
          }} />
      </div>
      {recent.length > 0 && <div className="cc-colour-recent" role="group" aria-label="Recent colours">
        <span>Recent</span>{recent.map(item => {
          const saved = parseGradient(item);
          const name = saved ? `${saved.type} gradient, ${saved.stops.join(' to ')}` : item;
          return <button type="button" key={item} aria-label={name} title={name} style={{background: item}}
            aria-pressed={paint === item} onClick={() => restore(item)} />;
        })}
      </div>}
      <footer><button type="button" className="cc-btn sm ghost" onClick={close}>Cancel</button>
        <button type="button" className="cc-btn sm primary" disabled={!valid} onClick={apply}>Use colour</button></footer>
    </dialog>
  );
}
