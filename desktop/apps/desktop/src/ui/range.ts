// The shared slider's fill (ui/cc/base.css .cc-range), used by the details panel, the timeline's zoom and the
// mixer.
import type {CSSProperties} from 'react';

/** A slider's fill: from where it rests (0, or the middle of a two-way slider) to the value. */
export function fill(value: number, min: number, max: number, rest = 0): CSSProperties {
  const at = (v: number) => `${(((Math.max(min, Math.min(max, v)) - min) / (max - min || 1)) * 100).toFixed(2)}%`;
  const a = at(Math.max(min, Math.min(rest, value)));
  const b = at(Math.max(rest, value));
  return {'--cc-a': min < 0 && max > 0 ? a : '0%', '--cc-b': min < 0 && max > 0 ? b : at(value)} as CSSProperties;
}
