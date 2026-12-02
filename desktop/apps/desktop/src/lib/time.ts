// Times as the web editor writes them.

/** hh:mm:ss:ff, as the player and the details show durations (the web editor's edTimecode). */
export function timecode(seconds: number, fps: number): string {
  const frames = Math.floor(Math.max(0, seconds) * fps + 1e-7);
  const whole = Math.floor(frames / fps);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60, frames % fps].map(n => String(n).padStart(2, '0')).join(':');
}

/** mm:ss.mmm (h:mm:ss.mmm past an hour), as the timeline shows times to the millisecond; `decimals` keeps
 *  fewer places (0: none). */
export function precise(seconds: number, decimals = 3): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const whole = Math.floor(ms / 1000);
  const [h, m, sec] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const base = `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return decimals ? `${base}.${String(ms % 1000).padStart(3, '0').slice(0, decimals)}` : base;
}

/** A typed time in seconds: 62.5, 1:02.5 or 0:01:02.500, or with `fps` a timecode 00:01:02:15 (hh:mm:ss:ff);
 *  null when it is not one. */
export function parseTime(text: string, fps?: number): number | null {
  const parts = text.trim().split(':');
  if (fps && parts.length === 4) return parts.every(x => /^\d+$/.test(x)) ? Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]) + Number(parts[3]) / fps : null;
  if (parts.length > 3 || !parts.slice(0, -1).every(x => /^\d+$/.test(x)) || !/^\d+(\.\d*)?$|^\.\d+$/.test(parts.at(-1)!)) return null;
  return parts.reduce((t, x) => t * 60 + Number(x), 0);
}

/** mm:ss, as media tiles show their length. */
export function short(seconds: number): string {
  const t = Math.max(0, seconds);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}

/** The time of day a moment fell at (hh:mm:ss, this computer's clock), for "Auto saved". */
export function clock(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
}
