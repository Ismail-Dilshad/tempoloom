// Keyframes, right where the values are. A property's diamond adds or takes away a keyframe at the playhead,
// and a value changed there goes into its keyframe. Once a property moves, a thin lane under its row shows the
// clip from start to end with its keyframes on it: click the lane to go there, click a keyframe to go to it,
// drag it to move it in time, double-click it to take it away. One slim bar on top of the tab goes to the
// keyframe before or after the playhead and sets how the keyframes there ease on to the next. Each change is
// one undo.
import {useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import {Icon} from '@/ui/Icon';
import {timecode} from '@/lib/time';
import type {Clip, Ease} from '@/types/project';
import {EASES, KF_NAMES, easeOf, kfIndexAt, kfNeighbours, moveKf, removeKf, setEaseOf, type KfKey} from '@/features/player/keyframes';

const SHORT: Record<string, string> = {smooth: 'Smooth', linear: 'Linear', in: 'In', out: 'Out', hold: 'Hold'};

/** The bar over a tab whose properties move: previous and next keyframe, where the playhead is, and easing. */
export function KfBar({clip, keys, time, onChange, onSeek}: {clip: Clip; keys: KfKey[]; time: number; onChange: (c: Clip) => void; onSeek: (t: number) => void}) {
  const moving = keys.filter(k => clip.keyframes?.[k]?.length);
  if (!moving.length) return null;
  let prev: number | null = null;
  let next: number | null = null;
  for (const k of moving) {
    const n = kfNeighbours(clip, k, time);
    if (n.prev !== null && (prev === null || n.prev > prev)) prev = n.prev;
    if (n.next !== null && (next === null || n.next < next)) next = n.next;
  }
  const on = moving.filter(k => kfIndexAt(clip, k, time) >= 0);
  // the keyframes at the playhead that something follows: their easing
  const easing = moving.filter(k => easeOf(clip, k, time) !== null);
  const ease = easing.length ? easeOf(clip, easing[0]!, time) : null;
  const setAll = (e: Ease) => onChange(easing.reduce((c, k) => setEaseOf(c, k, time, e), clip));
  return (
    <div className="cc-kfbar" role="group" aria-label="Keyframes" data-kfbar="">
      <button type="button" className="cc-kfbar-step" aria-label="Previous keyframe" data-tooltip="Previous keyframe" disabled={prev === null} onClick={() => prev !== null && onSeek(prev)}>
        <Icon name="chevron-left" />
      </button>
      <span className={`cc-kfbar-where${on.length ? ' on' : ''}`} aria-live="polite">
        <Icon name="diamond" />
        {on.length ? 'On a keyframe' : 'Between keyframes'}
      </span>
      <button type="button" className="cc-kfbar-step" aria-label="Next keyframe" data-tooltip="Next keyframe" disabled={next === null} onClick={() => next !== null && onSeek(next)}>
        <Icon name="chevron-right" />
      </button>
      {ease !== null && (
        <div className="cc-kfbar-ease" role="group" aria-label="Easing to the next keyframe">
          {EASES.map(([v, label]) => (
            <button key={v} type="button" data-ease={v} aria-label={label} aria-pressed={!Array.isArray(ease) && ease === v} onClick={() => setAll(v)}>
              {SHORT[v]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface LaneProps {
  clip: Clip;
  k: KfKey;
  /** The playhead (timeline seconds). */
  time: number;
  fps: number;
  locked: boolean;
  onPreview: (clip: Clip | null) => void;
  onChange: (clip: Clip) => void;
  onSeek: (t: number) => void;
}

/** One property's keyframes along the clip, under its row. */
export function KfLane({clip, k, time, fps, locked, onPreview, onChange, onSeek}: LaneProps) {
  const [draft, setDraft] = useState<Clip | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const c = draft ?? clip;
  const f = c.keyframes?.[k] ?? [];
  const dur = c.dur || 1;
  const pct = (t: number) => `${(Math.max(0, Math.min(dur, t)) / dur) * 100}%`;
  const lt = time - c.start;
  const at = kfIndexAt(c, k, time);
  const tAt = (clientX: number) => {
    const r = lane.current!.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - r.left) / (r.width || 1))) * dur;
    return Math.round(t * fps) / fps;
  };

  const press = (e: ReactPointerEvent, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    onSeek(clip.start + f[i]!.t);
    if (locked || e.button !== 0) return;
    const sx = e.clientX;
    let moved = false;
    let index = i;
    let cur = clip;
    let frame = 0;
    let lastX = sx;
    // one move per frame, however fast the pointer reports
    const step = () => {
      frame = 0;
      const list = cur.keyframes![k]!;
      const min = index > 0 ? list[index - 1]!.t + 1 / fps : 0;
      const max = index < list.length - 1 ? list[index + 1]!.t - 1 / fps : cur.dur;
      const t = Math.max(min, Math.min(max, tAt(lastX)));
      if (Math.abs(t - list[index]!.t) < 1e-6) return;
      const r = moveKf(cur, k, index, t, list[index]!.v);
      cur = r.clip;
      index = r.index;
      setDraft(cur);
      onPreview(cur);
      onSeek(cur.start + t);
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - sx) < 3) return;
      moved = true;
      lastX = ev.clientX;
      if (!frame) frame = requestAnimationFrame(step);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (frame) cancelAnimationFrame(frame);
      if (!moved) return;
      step();
      setDraft(null);
      onPreview(null);
      onChange(cur);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div
      ref={lane}
      className="cc-kflane"
      data-kflane={k}
      role="group"
      aria-label={`${KF_NAMES[k]} keyframes`}
      onPointerDown={e => {
        if (e.button === 0) onSeek(clip.start + tAt(e.clientX));
      }}
    >
      <span className="cc-kflane-track" aria-hidden="true" />
      {lt >= 0 && lt <= c.dur && <span className="cc-kflane-head" aria-hidden="true" style={{left: pct(lt)}} />}
      {f.map((x, i) => (
        <button
          key={i}
          type="button"
          className={`cc-kflane-dot${i === at ? ' on' : ''}`}
          data-kfi={i}
          style={{left: pct(x.t)}}
          aria-label={`${KF_NAMES[k]} keyframe at ${timecode(x.t, fps)}`}
          data-tooltip={timecode(x.t, fps)}
          onPointerDown={e => press(e, i)}
          onDoubleClick={() => !locked && onChange(removeKf(clip, k, i))}
        />
      ))}
    </div>
  );
}
