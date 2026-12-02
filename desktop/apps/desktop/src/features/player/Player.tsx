// The player (ed-view) in CuteCut's design (src/ui/cc/player.css): the title, the selected clip's buttons
// (hold in place, reset) and the preview menu (scopes, safe areas, loop, save frame); the stage with the
// picture, where a layer is picked, moved, scaled and turned by hand (stage.ts), and an invitation while the
// project is empty; and the controls (time, sound meter while playing, shuttle speed, Play, the preview's
// volume, ratio with a custom size, full screen). The frame always fits the stage by itself, as the web
// editor's fit() does (the largest whole-pixel size of the project's ratio with 6 px around it), and eases to
// a new ratio.
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import {Icon} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {Sheet, SizeFields, sizeOk} from '@/ui/Sheet';
import {timecode} from '@/lib/time';
import type {Clip, Id, Project} from '@/types/project';
import type {Playback} from './playback';
import {useEnd, usePlayState, useTime} from './usePlayback';
import {boxOf, hitsAt, originalSize, pick, resetPicture, rotationFor, scaleFor, snapMove, type Box} from './stage';
import {Scopes} from './Scopes';
import {at, setValue} from './keyframes';
import {openClipMenu} from '@/features/timeline/clipMenu';

/** The web editor's aspect ratios and the frame size each starts with (ED_RATIOS), in its menu's groups. */
export const RATIOS: Record<string, [number, number]> = {
  '16:9': [1280, 720],
  '4:3': [1280, 960],
  '2.35:1': [1504, 640],
  '2:1': [1440, 720],
  '1.85:1': [1480, 800],
  '9:16': [720, 1280],
  '3:4': [1080, 1440],
  '5.8-inch': [1126, 2436],
  '1:1': [1080, 1080],
  '4:5': [1080, 1350],
};
const RATIO_GROUPS = [
  ['original', 'custom'],
  ['16:9', '4:3', '2.35:1', '2:1', '1.85:1'],
  ['9:16', '3:4', '5.8-inch', '1:1', '4:5'],
];

/** The ratio a frame size is, by the menu's names (null: none of them). */
export function ratioOf(w: number, h: number): string | null {
  return Object.entries(RATIOS).find(([, [rw, rh]]) => Math.abs(rw / rh - w / h) < 0.01)?.[0] ?? null;
}

/** The meter's segments from the bottom, as the web editor's ED_METER_SEGMENTS: where each lights (dBFS). */
const SEGMENTS: {db: number; colour: string}[] = [
  {db: -60, colour: '#35c46a'},
  {db: -32, colour: '#35c46a'},
  {db: -12, colour: '#f2c037'},
  {db: -3, colour: '#ef4444'},
];

interface Props {
  /** The project as shown (with a change being previewed). */
  project: Project;
  playback: Playback;
  selection: Id[];
  onSelect: (ids: Id[]) => void;
  /** A clip changed on the picture, shown before it is saved (null: back to the saved one). */
  onPreview: (clip: Clip | null) => void;
  /** Saves a clip changed on the picture (one undo step). */
  onChange: (clip: Clip) => void;
  /** Changes the frame size (from the ratio menu). */
  onRatio: (width: number, height: number) => void;
  onSaveFrame: () => void;
  /** How far an export is (0..1), or null when none runs. */
  exporting?: number | null;
  onCancelExport?: () => void;
}

export function Player({project, playback, selection, onSelect, onPreview, onChange, onRatio, onSaveFrame, exporting = null, onCancelExport}: Props) {
  const {width, height, fps} = project;
  const time = useTime(playback);
  const end = useEnd(playback);
  const {playing, loop, muted, rate, volume} = usePlayState(playback);
  const canvas = useCallback((cv: HTMLCanvasElement | null) => playback.setCanvas(cv), [playback]);
  const stage = useRef<HTMLDivElement>(null);
  const frameEl = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState({width: 10, height: 10});
  const [guides, setGuides] = useState(false);
  const [scopes, setScopes] = useState(false);
  const [ratioAt, setRatioAt] = useState<HTMLElement | null>(null);
  const [volumeAt, setVolumeAt] = useState<HTMLElement | null>(null);
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const [custom, setCustom] = useState(false);
  // A new ratio eases the frame to its new size (a panel being dragged does not: it follows at once).
  const [easing, setEasing] = useState(false);
  const firstSize = useRef(true);
  useEffect(() => {
    if (firstSize.current) {
      firstSize.current = false;
      return;
    }
    setEasing(true);
    const t = setTimeout(() => setEasing(false), 260);
    return () => clearTimeout(t);
  }, [width, height]);
  const [turning, setTurning] = useState<number | null>(null);
  const closeRatio = useCallback(() => {
    setRatioAt(null);
    setCustom(false);
  }, []);
  const closeVolume = useCallback(() => setVolumeAt(null), []);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const ratio = ratioOf(width, height);
  const original = originalSize(project);
  const isOriginal = !!original && original[0] === width && original[1] === height;

  const fit = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const s = Math.min((r.width - 12) / width, (r.height - 12) / height);
    setFrame({width: Math.max(10, Math.floor(width * s)), height: Math.max(10, Math.floor(height * s))});
  }, [width, height]);

  useLayoutEffect(() => {
    fit();
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // The sound meter: two channels of four segments lit by the level while playing, with a falling peak mark
  // (as the web editor's drawMeter); the tooltip gives the peak.
  useEffect(() => {
    const peaks = [0, 0];
    const draw = () => {
      const cv = meter.current;
      const g = cv?.getContext('2d');
      if (!cv || !g) return;
      const live = playback.playing;
      const levels = playback.levels();
      const channel = cv.width / 2;
      const step = cv.height / SEGMENTS.length;
      g.clearRect(0, 0, cv.width, cv.height);
      levels.forEach((p, i) => {
        const db = p > 0 ? 20 * Math.log10(p) : -90;
        const level = Math.max(0, Math.min(1, (db + 60) / 60));
        peaks[i] = live ? Math.max(level, peaks[i]! - 0.006) : 0;
        const peak = peaks[i]! > 0 ? SEGMENTS.findLastIndex(s => s.db <= peaks[i]! * 60 - 60) : -1;
        SEGMENTS.forEach((s, k) => {
          g.fillStyle = level > 0 && db >= s.db ? s.colour : k === peak ? '#777777' : '#3d3d3d';
          g.fillRect(i * channel + 1, cv.height - (k + 1) * step + 1, channel - 2, step - 2);
        });
      });
      const top = Math.max(...levels);
      cv.title = live && top > 0 ? `Peak ${(20 * Math.log10(top)).toFixed(1)} dBFS` : 'Sound level';
    };
    draw();
    return playback.subscribe(draw);
  }, [playback]);

  const fullScreen = () => {
    const el = stage.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => {});
  };

  // ----- Editing on the picture -----
  const one = selection.length === 1 ? project.clips.find(c => c.id === selection[0]) : undefined;
  const mediaOf = (c: Clip) => (c.media ? project.media.find(m => m.id === c.media) : undefined);
  const visual = (c: Clip | undefined) => !!c && (c.text !== undefined || (!!mediaOf(c) && mediaOf(c)!.kind !== 'audio'));
  const trackLocked = (c: Clip) => !!project.tracks.find(t => t.id === c.track)?.locked;
  const box = (c: Clip): Box => {
    const m = mediaOf(c);
    const live = playback.sizeOf(c.id);
    return boxOf(at(c, time), live[0] ? live : m?.width && m.height ? [m.width, m.height] : null, width, height);
  };
  const shownAt = one && visual(one) && time >= one.start && time < one.start + one.dur && !project.tracks.find(t => t.id === one.track)?.hidden;
  const editable = exporting === null;
  const scale = frame.width / width;

  /** The point under the pointer, in frame pixels from its centre. */
  const pointAt = (clientX: number, clientY: number) => {
    const r = frameEl.current!.getBoundingClientRect();
    const k = r.width / width || 1;
    return {x: (clientX - r.left) / k - width / 2, y: (clientY - r.top) / k - height / 2, k};
  };

  /** Follows a drag until release: each move gives the clip as it would be; release saves the last one. */
  const follow = (e: ReactPointerEvent, step: (ev: PointerEvent) => Clip | null, onClick?: () => void) => {
    const [x0, y0] = [e.clientX, e.clientY];
    let last: Clip | null = null;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      moved = true;
      const next = step(ev);
      if (next) {
        last = next;
        onPreview(next);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setTurning(null);
      if (last) onChange(last);
      else {
        onPreview(null);
        if (!moved) onClick?.();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onFramePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !editable) return;
    const {x, y, k} = pointAt(e.clientX, e.clientY);
    const hits = hitsAt(project, time, x, y, box);
    const top = pick(hits, one?.id, e.altKey);
    if (!top) {
      if (selection.length) onSelect([]);
      return;
    }
    if (e.altKey) return onSelect([top.id]);
    // A click picks the front layer; a drag on the selected clip moves it, even under another layer.
    const target = one && hits.some(c => c.id === one.id) ? one : top;
    const now = at(target, time);
    const base = {x: now.x ?? 0, y: now.y ?? 0};
    let picked = false;
    follow(
      e,
      ev => {
        if (!picked) {
          picked = true;
          if (one?.id !== target.id) onSelect([target.id]);
        }
        if (target.position_locked) return null;
        // With keyframes, the move goes into the keyframe at the playhead (as in the web editor).
        const to = snapMove(base.x + (ev.clientX - e.clientX) / k, base.y + (ev.clientY - e.clientY) / k, width, height);
        return setValue(setValue(target, 'x', to.x, time), 'y', to.y, time);
      },
      () => one?.id !== top.id && onSelect([top.id]),
    );
  };

  const onHandle = (e: ReactPointerEvent, kind: 'scale' | 'rotate') => {
    if (e.button !== 0 || !one) return;
    e.stopPropagation();
    e.preventDefault();
    const b = box(one);
    const {x, y, k} = pointAt(e.clientX, e.clientY);
    const now = at(one, time);
    const [s0, r0] = [now.scale ?? 1, now.rotation ?? 0];
    const d0 = Math.hypot(x - b.cx, y - b.cy);
    const a0 = Math.atan2(y - b.cy, x - b.cx);
    const r = frameEl.current!.getBoundingClientRect();
    follow(e, ev => {
      const qx = (ev.clientX - r.left) / k - width / 2 - b.cx;
      const qy = (ev.clientY - r.top) / k - height / 2 - b.cy;
      if (kind === 'scale') {
        return setValue(one, 'scale', scaleFor(s0, d0, Math.hypot(qx, qy)), time);
      }
      const deg = rotationFor(r0, a0, Math.atan2(qy, qx), ev.shiftKey, ev.altKey);
      setTurning(deg);
      return setValue(one, 'rotation', deg, time);
    });
  };

  const onFrameMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!editable) return;
    const {x, y} = pointAt(e.clientX, e.clientY);
    const hits = hitsAt(project, time, x, y, box);
    const c = one && hits.some(h => h.id === one.id) ? one : pick(hits, undefined, false);
    if (!c) return;
    if (!selection.includes(c.id)) onSelect([c.id]);
    openClipMenu(c.id, e.clientX, e.clientY);
  };

  const sel = shownAt && one ? box(one) : null;
  const held = !!one?.position_locked;
  const canEdit = !!one && editable && !trackLocked(one);
  const resettable = !!one && mediaOf(one)?.kind !== 'audio' && !!mediaOf(one);
  const changed = !!one && (one.x || one.y || (one.scale ?? 1) !== 1 || one.rotation || (one.opacity ?? 1) !== 1);

  return (
    <section className="ed-panel ed-view cc cc-view" aria-label="Player">
      <header className="cc-view-head">
        <h2 className="cc-title">Player</h2>
        <div className="cc-view-tools" role="group" aria-label="Selected clip actions" hidden={!visual(one)}>
          <button
            type="button"
            className="cc-btn icon sm ghost"
            data-position-lock=""
            aria-label={held ? 'Unlock position' : 'Lock position'}
            data-tooltip={held ? 'Unlock position' : 'Lock position'}
            aria-pressed={held}
            disabled={!canEdit}
            onClick={() => one && onChange({...one, position_locked: held ? undefined : true})}
          >
            <Icon name={held ? 'lock' : 'lock-open'} />
          </button>
          <button
            type="button"
            className="cc-btn icon sm ghost"
            data-reset-video=""
            aria-label="Reset video settings"
            data-tooltip="Reset video settings"
            hidden={!resettable}
            disabled={!canEdit || held || !changed}
            onClick={() => one && onChange(resetPicture(one))}
          >
            <Icon name="rotate-ccw" />
          </button>
        </div>
        <button
          type="button"
          className="cc-btn icon sm ghost"
          data-preview-menu=""
          aria-label="Preview options"
          aria-haspopup="menu"
          aria-expanded="false"
          data-tooltip="Preview options"
          onClick={e => setMenuAt(menuAt ? null : e.currentTarget)}
        >
          <Icon name="ellipsis" />
        </button>
        {menuAt && (
          <Popup anchor={menuAt} label="Preview options" align="end" onClose={closeMenu}>
            <button type="button" className="pop-item" role="menuitemcheckbox" data-scopes="" aria-checked={scopes} onClick={() => setScopes(v => !v)}>
              <span>Scopes</span>
            </button>
            <button type="button" className="pop-item" role="menuitemcheckbox" data-guides="" aria-checked={guides} onClick={() => setGuides(v => !v)}>
              <span>Safe areas</span>
            </button>
            <button type="button" className="pop-item" role="menuitemcheckbox" data-loop="" aria-checked={loop} onClick={() => playback.setLoop(!loop)}>
              <span>Loop playback</span>
              <kbd>Shift+L</kbd>
            </button>
            <hr role="separator" />
            <button
              type="button"
              className="pop-item"
              role="menuitem"
              data-frame=""
              onClick={() => {
                closeMenu();
                onSaveFrame();
              }}
            >
              <Icon name="image" />
              <span>Save frame</span>
            </button>
          </Popup>
        )}
      </header>
      <div className={`ed-stage cc-stage${project.clips.length ? '' : ' cc-stage-empty'}`} ref={stage} onDoubleClick={e => !(e.target as Element).closest('.ed-frame') && fullScreen()}>
        {!project.clips.length && (
          <div className={`cc-view-empty${light(project.background) ? ' on-light' : ''}`}>
            <span className="cc-view-empty-icon" aria-hidden="true">
              <Icon name="film" />
            </span>
            <h3>Your video plays here</h3>
            <p>Add media from the library to begin.</p>
          </div>
        )}
        <output className="ed-rotation-readout cc-turn" hidden={turning === null}>
          {turning}°
        </output>
        <div
          ref={frameEl}
          className={`ed-frame${guides ? ' guides' : ''}${easing ? ' cc-frame-ease' : ''}`}
          style={{width: `${frame.width}px`, height: `${frame.height}px`, background: project.background ?? '#000'}}
          onPointerDown={onFramePointerDown}
          onContextMenu={onFrameMenu}
        >
          <canvas ref={canvas} className="ed-preview-canvas" aria-label="Preview" width={width} height={height} />
          {scopes && <Scopes playback={playback} />}
          <div className="ed-guides" aria-hidden="true">
            <i className="g-top" />
            <i className="g-right" />
            <i className="g-bottom" />
          </div>
          {sel && (
            <div
              className={`ed-tf${held || !canEdit ? ' ed-tf-held' : ''}`}
              data-tf={sel.id}
              style={{
                left: `${(width / 2 + sel.cx) * scale}px`,
                top: `${(height / 2 + sel.cy) * scale}px`,
                width: `${sel.w * scale}px`,
                height: `${sel.h * scale}px`,
                transform: `translate(-50%, -50%) rotate(${sel.rot}deg)`,
              }}
            >
              {canEdit && !held && (
                <>
                  {(['nw', 'ne', 'sw', 'se'] as const).map(corner => (
                    <i key={corner} className={`ed-tf-h ed-tf-${corner}`} data-handle="scale" aria-hidden="true" onPointerDown={e => onHandle(e, 'scale')} />
                  ))}
                  <i className="ed-tf-rot" data-handle="rotate" aria-hidden="true" onPointerDown={e => onHandle(e, 'rotate')} />
                </>
              )}
            </div>
          )}
        </div>
        <div className="ed-export cc-export" hidden={exporting === null} role="status">
          <div className="cc-export-card">
            <b>Exporting… {Math.floor((exporting ?? 0) * 100)}%</b>
            <span className="cc-export-bar" aria-hidden="true">
              <span style={{width: `${Math.floor((exporting ?? 0) * 100)}%`}} />
            </span>
            <span className="cc-note">You can keep working; the export uses the project as it was when it started.</span>
            <button type="button" className="cc-btn sm" data-cancel-export="" onClick={onCancelExport}>
              Cancel
            </button>
          </div>
        </div>
      </div>
      <div className="cc-controls">
        <div className="cc-controls-info">
          <span className="cc-time" dir="ltr">
            <b>{timecode(time, fps)}</b>
            <span className="cc-time-end">
              {' '}
              / <span>{timecode(end, fps)}</span>
            </span>
          </span>
          <canvas ref={meter} className="cc-meter" width={40} height={32} role="img" aria-label="Sound level" hidden={!playing} />
          <span className="cc-rate" hidden={!playing || rate === 1}>
            {playing && rate !== 1 ? `${rate < 0 ? '◀ ' : ''}${Math.abs(rate)}×` : ''}
          </span>
        </div>
        <button
          type="button"
          className="cc-play"
          data-play=""
          aria-label={playing ? 'Pause' : 'Play'}
          data-tooltip={`${playing ? 'Pause' : 'Play'} (Space)`}
          onClick={() => playback.toggle()}
        >
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div className="cc-controls-tools">
          <button
            type="button"
            className="cc-btn icon sm ghost"
            data-preview-audio=""
            aria-label="Preview volume"
            aria-pressed={muted}
            data-tooltip={`${muted ? 'Unmute' : 'Mute'} preview · right-click for volume`}
            onClick={() => {
              closeVolume();
              playback.setMuted(!muted);
            }}
            onContextMenu={e => {
              e.preventDefault();
              closeMenu();
              setVolumeAt(e.currentTarget);
            }}
          >
            <Icon name={muted || volume === 0 ? 'volume-x' : 'volume-2'} />
          </button>
          {volumeAt && (
            <Popup anchor={volumeAt} label="Preview audio" role="dialog" align="end" onClose={closeVolume}>
              <div className="cc cc-vol">
                <label>
                  <span className="cc-vol-head">
                    Preview volume <output aria-hidden="true">{Math.round(volume * 100)}%</output>
                  </span>
                  <input
                    type="range"
                    className="cc-range"
                    style={{'--cc-fill': `${Math.round(volume * 100)}%`} as React.CSSProperties}
                    min={0}
                    max={100}
                    autoFocus
                    aria-label="Preview audio volume"
                    aria-valuetext={`${Math.round(volume * 100)}%`}
                    value={Math.round(volume * 100)}
                    onChange={e => playback.setVolume(Number(e.target.value) / 100)}
                  />
                </label>
              </div>
            </Popup>
          )}
          <button
            type="button"
            className="cc-btn sm cc-select cc-ratio"
            data-ratio-menu=""
            aria-label="Aspect ratio"
            aria-haspopup="menu"
            aria-expanded="false"
            data-tooltip={`Aspect ratio (${isOriginal ? 'Original' : (ratio ?? 'Custom')})`}
            onClick={e => setRatioAt(ratioAt ? null : e.currentTarget)}
          >
            <span>{isOriginal ? 'Original' : (ratio ?? 'Custom')}</span>
            <Icon name="chevron-down" />
          </button>
          {ratioAt && custom && (
            <Popup anchor={ratioAt} label="Custom size" role="dialog" align="end" onClose={closeRatio}>
              <CustomSize
                width={width}
                height={height}
                onDone={size => {
                  closeRatio();
                  if (size) onRatio(size[0], size[1]);
                }}
              />
            </Popup>
          )}
          {ratioAt && !custom && (
            <Popup anchor={ratioAt} label="Aspect ratio options" align="end" onClose={closeRatio}>
              {RATIO_GROUPS.map((group, gi) => (
                <div key={gi} role="none">
                  {gi > 0 && <hr role="separator" />}
                  {group.map(r => {
                    const size = r === 'original' ? original : r === 'custom' ? null : RATIOS[r]!;
                    const checked = r === 'original' ? isOriginal : r === 'custom' ? !isOriginal && !ratio : !isOriginal && r === ratio;
                    const k = size ? 16 / Math.max(...size) : 0;
                    return (
                      <button
                        key={r}
                        type="button"
                        className="pop-item"
                        role="menuitemradio"
                        aria-checked={checked}
                        data-preview-ratio={r}
                        disabled={r === 'original' && !original}
                        onClick={() => {
                          if (r === 'custom') return setCustom(true);
                          closeRatio();
                          if (size && !checked) onRatio(size[0], size[1]);
                        }}
                      >
                        <span>{r === 'original' ? 'Original' : r === 'custom' ? 'Custom size…' : r}</span>
                        {size && r !== 'original' && (
                          <i className="ed-ratio-shape" aria-hidden="true" style={{width: `${Math.round(size[0] * k)}px`, height: `${Math.round(size[1] * k)}px`}} />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </Popup>
          )}
          <button type="button" className="cc-btn icon sm ghost" data-full="" aria-label="Full screen" data-tooltip="Full screen" onClick={fullScreen}>
            <Icon name="maximize-2" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** A custom frame size: a width and a height in pixels (16 to 8192, made even for the encoder). Enter applies,
 *  Escape or Cancel leaves the size as it was. */
/** A colour light enough that text on it should be dark (for the empty frame's invitation). */
function light(color?: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(color ?? '');
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
}

function CustomSize({width, height, onDone}: {width: number; height: number; onDone: (size: [number, number] | null) => void}) {
  const [w, setW] = useState(width);
  const [h, setH] = useState(height);
  const even = (v: number) => Math.max(16, Math.min(8192, Math.round(v / 2) * 2));
  return (
    <Sheet
      title="Custom size"
      ok={sizeOk(w, h)}
      onCancel={() => onDone(null)}
      onSubmit={() => onDone(even(w) !== width || even(h) !== height ? [even(w), even(h)] : null)}
    >
      <SizeFields w={w} h={h} onW={setW} onH={setH} ids={['ed-custom-width', 'ed-custom-height']} />
    </Sheet>
  );
}
