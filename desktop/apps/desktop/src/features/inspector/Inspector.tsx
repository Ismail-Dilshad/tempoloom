// The details panel (ed-props) in CuteCut's design (ui/cc/props.css). With no clip selected it shows the project:
// its frame drawn at its ratio and colour with the size, rate and length, then what it holds, and Modify (frame
// size, rate and background colour) in a small popup. With one clip its tabs take the title's place, drawn as
// the library's tools in a row (Text, Layout, Video or Image, Audio, Speed, Adjust; filters are chosen in the
// library): rows of a slider, a number box and, for what can move,
// a keyframe diamond, all lined up in one grid. Sliders preview while dragged and make one change (one undo)
// when let go; on a locked track everything is shown but cannot change. Several clips selected offer copy,
// duplicate and delete.
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {Sheet, SizeFields, sizeOk} from '@/ui/Sheet';
import {timecode} from '@/lib/time';
import {alignTo, boxOf, type Side} from '@/features/player/stage';
import type {Playback} from '@/features/player/playback';
import {useTime} from '@/features/player/usePlayback';
import {KEYFRAMED, kfIndexAt, setValue, toggleKf, valueAt, type KfKey} from '@/features/player/keyframes';
import {KfBar, KfLane} from './KeyframePanel';
import {NumberBox, Panel, Section, fill, tabKeys} from './parts';
import {retext} from '@/features/captions/captions';
import type {IconName} from '@/ui/Icon';
import type {Adjust, Clip, Crop, Project} from '@/types/project';

export interface ProjectDetails {
  name: string;
  media: number;
  clips: number;
  tracks: number;
  ratio: string;
  width: number;
  height: number;
  fps: number;
  duration: string;
}

interface Props {
  project: ProjectDetails;
  /** The project as saved, for the selected clips. */
  saved: Project;
  /** The playhead: keyframed values are shown and set where it is. */
  playback: Playback;
  selection: string[];
  /** Shows a changed clip while a slider moves (null: back to the saved one). */
  onPreview: (clip: Clip | null) => void;
  /** Saves a changed clip as one step. */
  onChange: (clip: Clip) => void;
  onFormat: (width: number, height: number, fps: number) => void;
  /** The colour behind every picture (null: black). */
  onBackground: (color: string | null) => void;
  onSelectionAction: (action: 'copy' | 'duplicate' | 'delete') => void;
}

export function Inspector({project, saved, playback, selection, onPreview, onChange, onFormat, onBackground, onSelectionAction}: Props) {
  const clips = saved.clips.filter(c => selection.includes(c.id));
  if (clips.length > 1)
    return (
      <Panel title={`${clips.length} clips selected`}>
        <div className="cc-props-body">
          <Section title="Selection">
            <div className="cc-actions">
              <button type="button" className="cc-btn sm" onClick={() => onSelectionAction('copy')}>
                <Icon name="copy" /> Copy
              </button>
              <button type="button" className="cc-btn sm" onClick={() => onSelectionAction('duplicate')}>
                <Icon name="layers" /> Duplicate
              </button>
              <button type="button" className="cc-btn sm cc-danger" onClick={() => onSelectionAction('delete')}>
                <Icon name="trash-2" /> Delete
              </button>
            </div>
            <p className="cc-note">Select one clip to see and change its properties.</p>
          </Section>
        </div>
      </Panel>
    );
  const clip = clips[0];
  if (clip) return <ClipProperties key={clip.id} clip={clip} project={saved} playback={playback} onPreview={onPreview} onChange={onChange} />;
  return <ProjectView project={project} background={saved.background} onFormat={onFormat} onBackground={onBackground} />;
}

/** A colour's name for people: Black for the default, else its #rrggbb. */
const colourName = (c?: string) => c ?? 'Black';

function ProjectView({project, background, onFormat, onBackground}: {project: ProjectDetails; background?: string; onFormat: Props['onFormat']; onBackground: Props['onBackground']}) {
  const [modifyAt, setModifyAt] = useState<HTMLElement | null>(null);
  return (
    <Panel
      title="Details"
      tools={
        <>
          <button type="button" className="cc-btn sm" data-project-view="" aria-haspopup="dialog" aria-expanded="false" onClick={e => setModifyAt(modifyAt ? null : e.currentTarget)}>
            <Icon name="sliders-horizontal" />
            <span>Modify</span>
          </button>
          {modifyAt && <FormatPop anchor={modifyAt} project={project} background={background} onFormat={onFormat} onBackground={onBackground} onClose={() => setModifyAt(null)} />}
        </>
      }
    >
      <div className="cc-props-body cc-idle" data-props-view="project">
        <span className="cc-idle-icon" aria-hidden="true">
          <Icon name="sliders-horizontal" />
        </span>
        <h3>No clip selected</h3>
        <p>Select a clip on the timeline to change it.</p>
        <p className="cc-idle-spec">
          <span>{project.ratio}</span>
          <span>{`${project.width} × ${project.height}`}</span>
          <span>{`${project.fps} fps`}</span>
          {background && (
            <span>
              <i className="cc-dot" style={{background}} aria-hidden="true" />
              {colourName(background)}
            </span>
          )}
        </p>
      </div>
    </Panel>
  );
}

const RATES = [24, 25, 30, 50, 60];
/** Background colours to pick with one click (any other from the colour chooser). */
const BACKGROUNDS: [string, string][] = [
  ['#000000', 'Black'],
  ['#ffffff', 'White'],
  ['#16141f', 'Night'],
  ['#2a1f4d', 'Plum'],
  ['#7b5cff', 'Purple'],
  ['#f2e8dc', 'Cream'],
];

/** Modify: the frame size, the frame rate and the colour behind the pictures. */
function FormatPop({
  anchor,
  project,
  background,
  onFormat,
  onBackground,
  onClose,
}: {
  anchor: HTMLElement;
  project: ProjectDetails;
  background?: string;
  onFormat: Props['onFormat'];
  onBackground: Props['onBackground'];
  onClose: () => void;
}) {
  const [w, setW] = useState(project.width);
  const [h, setH] = useState(project.height);
  const [fps, setFps] = useState(project.fps);
  const [bg, setBg] = useState(background ?? '#000000');
  const even = (v: number) => Math.max(16, Math.min(8192, Math.round(v / 2) * 2));
  const preset = BACKGROUNDS.find(([c]) => c === bg.toLowerCase());
  return (
    <Popup anchor={anchor} label="Project settings" role="dialog" align="end" onClose={onClose}>
      <Sheet
        title="Project settings"
        ok={sizeOk(w, h)}
        onCancel={onClose}
        onSubmit={() => {
          if (even(w) !== project.width || even(h) !== project.height || fps !== project.fps) onFormat(even(w), even(h), fps);
          const color = bg.toLowerCase() === '#000000' ? null : bg.toLowerCase();
          if (color !== (background ?? null)) onBackground(color);
          onClose();
        }}
      >
        <SizeFields w={w} h={h} onW={setW} onH={setH} ids={['ed-fmt-w', 'ed-fmt-h']} step={2} />
        <div className="cc-sheet-field">
          <span id="ed-fmt-fps">Frame rate</span>
          <div className="cc-sheet-seg" role="radiogroup" aria-labelledby="ed-fmt-fps">
            {[...new Set([...RATES, project.fps])]
              .sort((a, b) => a - b)
              .map(r => (
                <button key={r} type="button" role="radio" aria-checked={fps === r} onClick={() => setFps(r)}>
                  {r}
                  <small>fps</small>
                </button>
              ))}
          </div>
        </div>
        <div className="cc-sheet-field">
          <span id="ed-fmt-bg-label">
            Background <b>{preset ? preset[1] : bg.toUpperCase()}</b>
          </span>
          <div className="cc-sheet-colours" role="radiogroup" aria-labelledby="ed-fmt-bg-label">
            {BACKGROUNDS.map(([c, name]) => (
              <button key={c} type="button" role="radio" aria-checked={bg.toLowerCase() === c} aria-label={name} data-tooltip={name} style={{background: c}} onClick={() => setBg(c)} />
            ))}
            <span className={`cc-sheet-pick${preset ? '' : ' on'}`} data-tooltip="Any colour">
              <input id="ed-fmt-bg" type="color" aria-label="Background" value={bg} onChange={e => setBg(e.target.value)} />
              <Icon name="plus" />
            </span>
          </div>
        </div>
      </Sheet>
    </Popup>
  );
}

type AdjKey = keyof Adjust;
type CropSide = keyof Crop;
type Key = 'scale' | 'x' | 'y' | 'rotation' | 'opacity' | 'volume' | 'fade_in' | 'fade_out' | 'size' | 'speed' | 'stroke' | `adj_${AdjKey}` | `crop_${CropSide}`;
const CROP: [CropSide, string][] = [
  ['left', 'Left'],
  ['top', 'Top'],
  ['right', 'Right'],
  ['bottom', 'Bottom'],
];
const OPPOSITE: Record<CropSide, CropSide> = {left: 'right', right: 'left', top: 'bottom', bottom: 'top'};
/** The Align buttons: where, the label and the icon (as the web's). */
const ALIGN: [Side, string, IconName][] = [
  ['left', 'Left', 'align-start-vertical'],
  ['hcenter', 'Centre', 'align-center-vertical'],
  ['right', 'Right', 'align-end-vertical'],
  ['top', 'Top', 'align-start-horizontal'],
  ['vcenter', 'Middle', 'align-center-horizontal'],
  ['bottom', 'Bottom', 'align-end-horizontal'],
];

/** The colour sliders, as the web editor's ED_ADJ: key, label, range. */
const ADJ: [AdjKey, string, number, number][] = [
  ['brightness', 'Brightness', -100, 100],
  ['contrast', 'Contrast', -100, 100],
  ['saturation', 'Saturation', -100, 100],
  ['hue', 'Hue', -180, 180],
  ['temperature', 'Temperature', -100, 100],
  ['vignette', 'Vignette', 0, 100],
  ['blur', 'Blur', 0, 30],
];

/** A clip at another speed: the same part of the file, so it gets longer or shorter (as the web editor). */
export function withSpeed(c: Clip, speed: number, fileLength: number | undefined): Clip {
  const max = fileLength != null ? (fileLength - (c.source_in ?? 0)) / speed : Infinity;
  const dur = Math.max(0.1, Math.min((c.dur * (c.speed ?? 1)) / speed, max));
  const next: Clip = {...c, dur, speed: speed === 1 ? undefined : speed};
  // Fades cannot be longer than the clip.
  if ((next.fade_in ?? 0) + (next.fade_out ?? 0) > dur) {
    next.fade_in = next.fade_in ? Math.min(next.fade_in, dur / 2) : undefined;
    next.fade_out = next.fade_out ? Math.min(next.fade_out, dur / 2) : undefined;
  }
  return next;
}

interface Row {
  key: Key;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Shown value from the stored one, and back. */
  show: (v: number) => number;
  store: (v: number) => number;
  suffix: string;
  def: number;
}

const pct = {show: (v: number) => Math.round(v * 100), store: (v: number) => v / 100, suffix: '%'};
const raw = {show: (v: number) => Math.round(v * 100) / 100, store: (v: number) => v};

const isKf = (k: string): k is KfKey => (KEYFRAMED as readonly string[]).includes(k);

/** The properties of one clip, in tabs. */
function ClipProperties({
  clip,
  project,
  playback,
  onPreview,
  onChange,
}: {
  clip: Clip;
  project: Project;
  playback: Playback;
  onPreview: Props['onPreview'];
  onChange: Props['onChange'];
}) {
  const time = useTime(playback);
  const media = clip.media ? project.media.find(m => m.id === clip.media) : undefined;
  const isText = !media && clip.text !== undefined;
  const picture = isText || media?.kind === 'video' || media?.kind === 'image';
  const sound = media?.kind === 'audio' || (media?.kind === 'video' && media.has_audio);
  const W = project.width;
  const H = project.height;
  const maxFade = Math.max(0.1, Math.floor((clip.dur / 2) * 10) / 10);
  const rows: Record<Key, Row> = {
    scale: {key: 'scale', label: 'Scale', min: 10, max: 400, step: 1, ...pct, def: 1},
    x: {key: 'x', label: 'Position X', min: -W, max: W, step: 1, ...raw, suffix: 'px', def: 0},
    y: {key: 'y', label: 'Position Y', min: -H, max: H, step: 1, ...raw, suffix: 'px', def: 0},
    rotation: {key: 'rotation', label: 'Rotation', min: -180, max: 180, step: 1, ...raw, suffix: '°', def: 0},
    opacity: {key: 'opacity', label: 'Opacity', min: 0, max: 100, step: 1, ...pct, def: 1},
    volume: {key: 'volume', label: 'Volume', min: 0, max: 200, step: 1, ...pct, def: 1},
    fade_in: {key: 'fade_in', label: 'Fade in', min: 0, max: maxFade, step: 0.1, ...raw, suffix: 's', def: 0},
    fade_out: {key: 'fade_out', label: 'Fade out', min: 0, max: maxFade, step: 0.1, ...raw, suffix: 's', def: 0},
    size: {key: 'size', label: 'Size', min: 12, max: 300, step: 1, ...raw, suffix: 'px', def: 64},
    speed: {key: 'speed', label: 'Speed', min: 0.25, max: 4, step: 0.05, ...raw, suffix: '×', def: 1},
    stroke: {key: 'stroke', label: 'Outline', min: 0, max: 20, step: 1, ...raw, suffix: 'px', def: 0},
    ...(Object.fromEntries(
      CROP.map(([k, label]) => [`crop_${k}`, {key: `crop_${k}` as Key, label, min: 0, max: 90, step: 1, ...pct, def: 0}]),
    ) as Record<`crop_${CropSide}`, Row>),
    ...(Object.fromEntries(
      ADJ.map(([k, label, min, max]) => [`adj_${k}`, {key: `adj_${k}` as Key, label, min, max, step: 1, ...raw, suffix: '', def: 0}]),
    ) as Record<`adj_${AdjKey}`, Row>),
  };
  // the clip's tabs: id, name and icon (drawn as the library's tools, in a row)
  const tabs: [string, string, IconName][] = [
    ...(isText ? [['text', 'Text', 'align-left'] as [string, string, IconName]] : []),
    ...(picture ? [media?.kind === 'image' ? ['basic', 'Image', 'image'] : isText ? ['basic', 'Layout', 'move'] : ['basic', 'Video', 'film']] as [string, string, IconName][] : []),
    ...(sound ? [['audio', 'Audio', 'music'] as [string, string, IconName]] : []),
    ...(media && media.kind !== 'image' ? [['speed', 'Speed', 'gauge'] as [string, string, IconName]] : []),
    ...(media && media.kind !== 'audio' ? [['adjust', 'Adjust', 'sliders-horizontal'] as [string, string, IconName]] : []),
  ];
  const [tab, setTab] = useState<string>(tabs[0]?.[0] ?? 'basic');
  const [local, setLocal] = useState<Clip>(clip);
  // A new saved clip (after undo, or the slider's change came back) replaces the local copy.
  useEffect(() => setLocal(clip), [clip]);

  const locked = !!project.tracks.find(t => t.id === clip.track)?.locked;
  const value = (k: Key) =>
    (k.startsWith('adj_')
      ? local.adj?.[k.slice(4) as AdjKey]
      : k.startsWith('crop_')
        ? local.crop?.[k.slice(5) as CropSide]
        : isKf(k)
          ? valueAt(local, k, time)
          : (local[k as keyof Clip] as number | undefined)) ?? rows[k].def;
  const fileLength = media?.kind === 'image' ? undefined : media?.duration;
  /** Saves a changed copy of the clip. */
  const save = (next: Clip) => {
    setLocal(next);
    if (JSON.stringify(next) !== JSON.stringify(clip)) onChange(next);
  };
  const set = (k: Key, shown: number, commit: boolean) => {
    const r = rows[k];
    const v = Math.max(r.store(r.min), Math.min(r.store(r.max), r.store(shown)));
    const unset = Math.abs(v - r.def) < 1e-9 && k !== 'size';
    let next: Clip;
    if (k === 'speed') next = withSpeed(local, v, fileLength);
    else if (k.startsWith('crop_')) {
      // An edge and the one across from it leave at least 5% of the picture.
      const side = k.slice(5) as CropSide;
      const crop: Crop = {...local.crop, [side]: Math.min(v, 0.95 - (local.crop?.[OPPOSITE[side]] ?? 0)) || undefined};
      for (const key of Object.keys(crop) as CropSide[]) if (!crop[key]) delete crop[key];
      next = {...local, crop: Object.keys(crop).length ? crop : undefined};
    } else if (k.startsWith('adj_')) {
      const adj: Adjust = {...local.adj, [k.slice(4)]: unset ? undefined : v};
      for (const key of Object.keys(adj) as AdjKey[]) if (adj[key] === undefined) delete adj[key];
      next = {...local, adj: Object.keys(adj).length ? adj : undefined};
    } else if (isKf(k)) next = setValue(local, k, v, time);
    else next = {...local, [k]: unset ? undefined : v};
    setLocal(next);
    if (commit) {
      onPreview(null);
      if (JSON.stringify(next) !== JSON.stringify(clip)) onChange(next);
    } else onPreview(next);
  };
  const seek = (t: number) => playback.seek(t);
  /** A row: the name, a slider, a number box with its unit and, for what can move, a keyframe diamond (and,
   *  once it moves, its keyframes along the clip underneath). */
  const row = (k: Key, end?: ReactNode) => {
    const r = rows[k];
    const shown = r.show(value(k));
    const on = isKf(k) && kfIndexAt(local, k, time) >= 0;
    const moves = isKf(k) && !!local.keyframes?.[k]?.length;
    return (
      <div className={`cc-row${moves ? ' moves' : ''}`} key={k}>
        <label htmlFor={`ed-${k}`}>{r.label}</label>
        <input
          type="range"
          className="cc-range"
          style={fill(shown, r.min, r.max, k === 'scale' ? r.min : r.show(r.def))}
          data-k={k}
          min={r.min}
          max={r.max}
          step={r.step}
          value={shown}
          aria-label={r.label}
          onChange={e => set(k, Number(e.target.value), false)}
          onPointerUp={e => set(k, Number((e.target as HTMLInputElement).value), true)}
          onKeyUp={e => set(k, Number((e.target as HTMLInputElement).value), true)}
        />
        <span className="cc-num">
          <NumberBox id={`ed-${k}`} value={shown} min={r.min} max={r.max} step={r.step} onCommit={v => set(k, v, true)} />
          {r.suffix && <i>{r.suffix}</i>}
        </span>
        {isKf(k) ? (
          <button
            type="button"
            className={`cc-kf${local.keyframes?.[k]?.length ? ' has' : ''}`}
            data-kf={k}
            aria-label={`${r.label} keyframe`}
            data-tooltip={`${on ? 'Remove' : 'Add'} ${r.label.toLowerCase()} keyframe`}
            aria-pressed={on}
            onClick={() => save(toggleKf(local, k, time))}
          >
            <Icon name="diamond" />
          </button>
        ) : (
          (end ?? <span aria-hidden="true" />)
        )}
        {moves && <KfLane clip={local} k={k} time={time} fps={project.fps} locked={locked} onPreview={onPreview} onChange={save} onSeek={seek} />}
      </div>
    );
  };
  const kfBar = (keys: KfKey[]) => <KfBar clip={local} keys={keys} time={time} onChange={save} onSeek={seek} />;
  /** Saves a few properties at once (undefined: back to the default). */
  const patch = (changes: Partial<Clip>) => {
    const next = {...local, ...changes};
    for (const key of Object.keys(changes) as (keyof Clip)[]) if (next[key] === undefined) delete next[key];
    save(next);
  };
  /** A colour dot at a row's end: the picture follows while it is chosen, saved when the chooser closes. */
  const colourDot = (key: 'color' | 'stroke_color' | 'box_color', label: string, def: string) => (
    <span className="cc-dot-pick" key={key} data-tooltip={label} style={{background: local[key] ?? def}}>
      <input
        id={`ed-${key}`}
        type="color"
        aria-label={label}
        value={local[key] ?? def}
        onChange={e => {
          const next = {...local, [key]: e.target.value};
          setLocal(next);
          onPreview(next);
        }}
        onBlur={() => {
          onPreview(null);
          if (local[key] !== clip[key]) onChange(local);
        }}
      />
    </span>
  );
  /** An on/off switch saved at once, in its own row. */
  const toggle = (key: 'muted', label: string, on: boolean, change: () => void) => (
    <div className="cc-row" key={key}>
      <span className="cc-label">{label}</span>
      <button type="button" role="switch" className="cc-switch cc-span" data-switch={key} aria-checked={on} aria-label={label} onClick={change}>
        <span className="cc-track" aria-hidden="true" />
      </button>
    </div>
  );
  /** An on/off switch with its name beside it, to share a row. */
  const inlineSwitch = (key: 'shadow' | 'text_box', label: string, on: boolean, change: () => void) => (
    <button type="button" role="switch" className="cc-switch" data-switch={key} aria-checked={on} aria-label={label} onClick={change}>
      <span className="cc-track" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
  /** A group of icon buttons (align, flip). */
  const seg = (group: string, items: {id: string; label: string; icon: IconName; pressed?: boolean; attrs: Record<string, string>; onClick: () => void}[]) => (
    <div className="cc-seg" role="group" aria-label={group}>
      {items.map(it => (
        <button key={it.id} type="button" {...it.attrs} aria-pressed={it.pressed} aria-label={it.label} data-tooltip={it.label} onClick={it.onClick}>
          <Icon name={it.icon} />
        </button>
      ))}
    </div>
  );
  /** Fade in and fade out side by side. */
  const fadeRow = (
    <div className="cc-row" key="fade">
      <span className="cc-label">Fade</span>
      <div className="cc-pair cc-span">
        {(['fade_in', 'fade_out'] as const).map(k => {
          const r = rows[k];
          return (
            <span className="cc-num" key={k}>
              <b className="cc-num-tag" aria-hidden="true">
                {k === 'fade_in' ? 'In' : 'Out'}
              </b>
              <NumberBox id={`ed-${k}`} label={r.label} value={r.show(value(k))} min={r.min} max={r.max} step={r.step} onCommit={v => set(k, v, true)} />
              <i>s</i>
            </span>
          );
        })}
      </div>
    </div>
  );
  const mediaBox = () => boxOf(local, media?.width && media.height ? [media.width, media.height] : null, W, H);
  /** Takes properties back to their defaults, their keyframes with them. */
  const reset = (keys: (keyof Clip)[]) => () => {
    const next = {...local};
    for (const k of keys) delete next[k];
    const kfs = {...next.keyframes};
    for (const k of keys) delete kfs[k];
    if (Object.keys(kfs).length) next.keyframes = kfs;
    else delete next.keyframes;
    save(next);
  };
  const section = (title: string, keys: Key[], resets?: (keyof Clip)[], extra?: ReactNode) => (
    <Section title={title} onReset={resets && reset(resets)}>
      {keys.map(k => row(k))}
      {extra}
    </Section>
  );
  const ids = tabs.map(([id]) => id);

  return (
    <Panel
      tabs={
        <nav className="cc-rail" role="tablist" aria-label="Clip properties" aria-orientation="horizontal" onKeyDown={tabKeys(ids, tab, setTab)}>
          {tabs.map(([id, label, icon]) => (
            <button key={id} type="button" role="tab" id={`ed-ptab-${id}`} aria-controls="ed-prop-panel" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-ptab={id} onClick={() => setTab(id)}>
              <span className="cc-rail-icon" aria-hidden="true">
                <Icon name={icon} />
              </span>
              <span className="cc-rail-label">{label}</span>
            </button>
          ))}
        </nav>
      }
    >
      <div className={`cc-props-body${locked ? ' locked' : ''}`} id="ed-prop-panel" role="tabpanel" aria-labelledby={`ed-ptab-${tab}`}>
        {locked && (
          <p className="cc-lock">
            <Icon name="lock" /> This track is locked.
          </p>
        )}
        <fieldset className="cc-fields" disabled={locked}>
          {tab === 'text' && isText && (
            <>
              <Section title="Text">
                <TextBox value={local.text ?? ''} onCommit={text => save(retext(local, text))} />
              </Section>
              <Section title="Type">
                {row('size', colourDot('color', 'Colour', '#ffffff'))}
                <div className="cc-row cc-row-tools">
                  {seg(
                    'Text alignment',
                    (['left', 'center', 'right'] as const).map(a => ({
                      id: a,
                      label: `Align ${a}`,
                      icon: a === 'left' ? 'align-left' : a === 'center' ? 'align-center' : 'align-right',
                      pressed: (local.align ?? 'center') === a,
                      attrs: {'data-align': a},
                      onClick: () => patch({align: a === 'center' ? undefined : a}),
                    })),
                  )}
                  <div className="cc-seg" role="group" aria-label="Letters">
                    <button type="button" role="switch" className="cc-aa" data-switch="upper" aria-checked={!!local.upper} aria-label="Capitals" data-tooltip="Capitals" onClick={() => patch({upper: local.upper ? undefined : true})}>
                      AA
                    </button>
                  </div>
                </div>
              </Section>
              {section(
                'Outline and shadow',
                [],
                ['stroke', 'stroke_color', 'shadow', 'text_box', 'box_color'],
                <>
                  {row('stroke', colourDot('stroke_color', 'Outline colour', '#000000'))}
                  <div className="cc-row cc-row-tools">
                    {inlineSwitch('shadow', 'Shadow', local.shadow !== false, () => patch({shadow: local.shadow === false ? undefined : false}))}
                    <span className="cc-inline">
                      {inlineSwitch('text_box', 'Background', !!local.text_box, () => patch({text_box: local.text_box ? undefined : true}))}
                      {local.text_box && colourDot('box_color', 'Box colour', '#000000')}
                    </span>
                  </div>
                </>,
              )}
            </>
          )}
          {tab === 'basic' && picture && (
            <>
              {kfBar(['x', 'y', 'scale', 'rotation', 'opacity'])}
              {section(
                'Transform',
                ['scale', 'x', 'y', 'rotation'],
                ['scale', 'x', 'y', 'rotation', 'flip_h', 'flip_v'],
                media && (
                  <div className="cc-row cc-row-tools">
                    {seg(
                      'Align to canvas',
                      ALIGN.map(([side, label, icon]) => ({
                        id: side,
                        label: `Align ${label.toLowerCase()}`,
                        icon,
                        attrs: {'data-frame-align': side},
                        onClick: () => {
                          const at = alignTo(local, mediaBox(), side, W, H);
                          patch({x: at.x || undefined, y: at.y || undefined});
                        },
                      })),
                    )}
                    {seg(
                      'Flip clip',
                      (
                        [
                          ['flip_h', 'Flip horizontally', 'flip-horizontal-2'],
                          ['flip_v', 'Flip vertically', 'flip-vertical-2'],
                        ] as const
                      ).map(([key, label, icon]) => ({
                        id: key,
                        label,
                        icon,
                        pressed: !!local[key],
                        attrs: {'data-flip': key},
                        onClick: () => patch({[key]: local[key] ? undefined : true}),
                      })),
                    )}
                  </div>
                ),
              )}
              {media && section('Crop', CROP.map(([k]) => `crop_${k}` as Key), ['crop'])}
              {sound ? section('Opacity', ['opacity'], ['opacity']) : section('Opacity and fade', ['opacity'], ['opacity', 'fade_in', 'fade_out'], fadeRow)}
            </>
          )}
          {tab === 'speed' && (
            <Section title="Speed">
              {row('speed')}
              <div className="cc-row">
                <span className="cc-label">Presets</span>
                <div className="cc-chips cc-span" role="group" aria-label="Speed presets">
                  {[0.5, 1, 1.5, 2, 3].map(sp => (
                    <button key={sp} type="button" className="cc-chip" data-speed={sp} aria-pressed={(local.speed ?? 1) === sp} onClick={() => set('speed', sp, true)}>
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>
              <div className="cc-row">
                <span className="cc-label">Length</span>
                <span className="cc-val cc-span">{timecode(local.dur, project.fps)}</span>
              </div>
              <p className="cc-note">The sound keeps its pitch. The clip shows the same part of the file, so it gets shorter or longer.</p>
            </Section>
          )}
          {tab === 'adjust' && (
            <>
              {section(
                'Adjust',
                ADJ.map(([k]) => `adj_${k}` as Key),
                ['adj'],
              )}
            </>
          )}
          {tab === 'audio' && sound && (
            <>
              {kfBar(['volume'])}
              <Section title="Sound" onReset={reset(['volume', 'muted', 'fade_in', 'fade_out'])}>
                {toggle('muted', 'Mute', !!local.muted, () => patch({muted: local.muted ? undefined : true}))}
                {row('volume')}
                {fadeRow}
              </Section>
            </>
          )}
        </fieldset>
      </div>
    </Panel>
  );
}

/** The text of a text clip: saved when the box loses focus, or with Ctrl+Enter. */
function TextBox({value, onCommit}: {value: string; onCommit: (text: string) => void}) {
  const [text, setText] = useState(value);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      ref={box}
      className="cc-textarea"
      aria-label="Text"
      dir="auto"
      rows={3}
      maxLength={2000}
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) box.current?.blur();
      }}
    />
  );
}
