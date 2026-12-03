// The timeline, in CuteCut's design (ui/cc/timeline.css): one quiet tool bar (undo and redo, the everyday
// edits, a marker; then the magnet and snap, Find, More and the zoom), the track headers, the cover, the ruler
// with markers, the lanes and the playhead. What is less often needed lives in menus: More (zoom to the
// selection, fit tracks, in and out, Check timeline), the clip's right-click menu (ripple delete, group, mute,
// detach audio and the rest) and the track's menu (the mixer). A click selects (Ctrl or Shift adds), a drag
// moves, the edges trim; the tool bar's edits are run by the editor (App), which shares them with the shortcuts.
import {useShallow} from 'zustand/react/shallow';
import {useEditor} from '@/app/store';
import {prevOf, transitionName} from '@/features/player/transitions';
import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject} from 'react';
import type {Playback} from '@/features/player/playback';
import {editsFor, neighbours, planGroupMove, planMove, planRipple, planRoll, planSlide, planSlip, planTrim, proTrim, withLayout, type Feedback, type Layout, type ProTrim} from './editing';
import {closeGap, diff, gapAt, rangeSpan, replaceMedia} from './actions';
import {ContextMenu, type MenuEntry} from '@/ui/ContextMenu';
import {TimelineFind} from './TimelineFind';
import {onClipMenu, onTimelineCheck} from './clipMenu';
import {Cover} from './Cover';
import {project as shell} from '@/lib/ipc';
import {kfIndexAt, kfTimes, toggleKf} from '@/features/player/keyframes';
import {checkTimeline, dynZoom, isAudio, keyframeControls, LABELS, labelColour, SCREEN_LAYOUTS, screenPictures, setLabel, splitScreen, withMates} from './tools';
import {Mixer, TrackMenu} from './TrackMenu';
import {Icon, type IconName} from '@/ui/Icon';
import {fill} from '@/ui/range';
import {parseTime, precise, timecode} from '@/lib/time';
import {useTime} from '@/features/player/usePlayback';
import {MAIN_TRACK, type Clip, type Edit, type Id, type Project, type Track} from '@/types/project';
import type {Issue} from './tools';

/** The edits the tool bar asks the editor for. */
export type TimelineAction =
  | 'split'
  | 'duplicate'
  | 'delete'
  | 'ripple-delete'
  | 'trim-start'
  | 'trim-end'
  | 'marker'
  | 'mute-clip'
  | 'freeze'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'select-all'
  | 'mark-in'
  | 'mark-out'
  | 'clear-range'
  | 'go-in'
  | 'go-out'
  | 'prev-cut'
  | 'next-cut'
  | 'detach'
  | 'fit-fill'
  | 'export-range'
  | 'paste-attributes'
  | 'group'
  | 'ungroup'
  | 'split-all'
  | 'select-forward'
  | 'select-back'
  | 'swap-prev'
  | 'swap-next';


/** What the timeline draws inside clips: picture thumbnails and sound peaks, per media file. */
export interface MediaPreview {
  /** Picture addresses, one every `every` seconds of the file. */
  thumbs: string[];
  every: number;
  /** Sound level 0 to 1, `peaksPerSecond` of them a second. */
  peaks: number[];
  peaksPerSecond: number;
}

interface Tool {
  data: Record<string, string>;
  label: string;
  tip: string;
  icon: IconName;
  disabled?: boolean;
  pressed?: boolean;
  popup?: 'menu' | 'dialog';
  onClick?: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}

const tool = (key: string, value: string, label: string, tip: string, icon: IconName, more: Partial<Tool> = {}): Tool => ({
  data: {[`data-${key}`]: value},
  label,
  tip,
  icon,
  ...more,
});

interface Props {
  project: Project;
  selection: Id[];
  onSelect: (clips: Id[]) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAction: (action: TimelineAction) => void;
  /** Applies timeline edits as one step; resolves once the shell has answered. */
  onEdit: (edits: Edit[]) => Promise<unknown>;
  playback: Playback;
  previews?: Record<Id, MediaPreview>;
  /** A short message (a toast). */
  onNotice?: (message: string, bad?: boolean) => void;
  /** How many clips are copied (for Paste in the menus). */
  clipboard?: number;
  /** The first copied clip's id (Paste attributes needs another clip selected). */
  copiedId?: Id;
  /** The selected cut (the clip after it), and choosing one (null: none). */
  cut?: Id | null;
  onCut?: (id: Id | null) => void;
}

/** The tool bar's everyday edits, in groups. */
const groups = (p: Props, hasSel: boolean): {label: string; tools: Tool[]}[] => {
  const act = (a: TimelineAction) => () => p.onAction(a);
  const has = p.project.clips.length > 0;
  return [
    {
      label: 'History',
      tools: [
        tool('undo', '', 'Undo', 'Undo (Ctrl+Z)', 'undo-2', {disabled: !p.canUndo, onClick: p.onUndo}),
        tool('redo', '', 'Redo', 'Redo (Ctrl+Shift+Z)', 'redo-2', {disabled: !p.canRedo, onClick: p.onRedo}),
      ],
    },
    {
      label: 'Clip edits',
      tools: [
        tool('split', '', 'Split', 'Split (Ctrl+B)', 'square-split-horizontal', {disabled: !has, onClick: act('split')}),
        tool('trim', 'start', 'Delete left', 'Delete left of the playhead (Q)', 'arrow-left-to-line', {disabled: !has, onClick: act('trim-start')}),
        tool('trim', 'end', 'Delete right', 'Delete right of the playhead (W)', 'arrow-right-to-line', {disabled: !has, onClick: act('trim-end')}),
        tool('del', '', 'Delete', 'Delete (Del)', 'trash-2', {disabled: !hasSel, onClick: act('delete')}),
        tool('dup', '', 'Duplicate', 'Duplicate (Ctrl+D)', 'copy', {disabled: !hasSel, onClick: act('duplicate')}),
        tool('freeze', '', 'Freeze frame', 'Freeze frame (Shift+F)', 'snowflake', {disabled: !has, onClick: act('freeze')}),
        tool('marker', '', 'Marker', 'Marker at the playhead (M)', 'flag', {onClick: act('marker')}),
      ],
    },
  ];
};

/** How close (on screen) an edge must come to another to snap. */
const SNAP_PX = 8;
/** Pixels a second: from a long film in view to a millisecond about two pixels wide. */
const ZOOM_MIN = 4;
const ZOOM_MAX = 2000;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
/** The zoom slider moves evenly through the zoom (each step multiplies it by the same amount). */
const SLIDER = 1000;
const toSlider = (z: number) => Math.round((SLIDER * Math.log(z / ZOOM_MIN)) / Math.log(ZOOM_MAX / ZOOM_MIN));
const fromSlider = (v: number) => ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, v / SLIDER);

function ToolButton({t, className = 'cc-btn icon sm ghost'}: {t: Tool; className?: string}) {
  return (
    <button
      type="button"
      className={className}
      {...t.data}
      aria-label={t.label}
      data-tooltip={t.tip}
      disabled={t.disabled}
      aria-pressed={t.pressed}
      aria-haspopup={t.popup}
      onClick={t.onClick}
    >
      <Icon name={t.icon} />
    </button>
  );
}

/** A track's own colour, when it has one: its head, band, lane and clips take it (timeline.css). */
const tint = (t: Track): {'data-tinted'?: string; style?: CSSProperties} => {
  const hex = labelColour(t.color);
  return hex ? {'data-tinted': '', style: {'--tc': hex} as CSSProperties} : {};
};

/** A clip's picture strip has one cell per this many pixels (the web editor's ED_TIMELINE_THUMB_WIDTH). */
const THUMB = 50;
/** Lane heights by kind, as the web editor's ED_H. */
const HEIGHT: Record<string, number> = {video: 60, main: 68, text: 46, overlay: 60, audio: 54};
const KINDS: Record<Track['kind'], {label: string; icon: IconName}> = {
  video: {label: 'Video', icon: 'layers'},
  overlay: {label: 'Video', icon: 'layers'},
  text: {label: 'Text', icon: 'align-left'},
  audio: {label: 'Audio', icon: 'music'},
};

/** The tracks the timeline shows, top to bottom: text and overlays, the main track, then sound.
 *  A track shows once it has clips; the main track always does. */
function shownTracks(p: Project): Track[] {
  // Every project starts with a text and an audio track; empty, they stay out of the way. Tracks you add show
  // even while empty, so you can drop clips on them.
  const used = (t: Track) => t.id === MAIN_TRACK || !['t1', 'a1'].includes(t.id) || p.clips.some(c => c.track === t.id);
  const rank = (t: Track) => (t.id === MAIN_TRACK ? 1 : t.kind === 'audio' ? 2 : 0);
  return p.tracks
    .filter(used)
    .map((t, i) => ({t, i}))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map(x => x.t);
}

const laneHeight = (t: Track) => (t.id === MAIN_TRACK ? HEIGHT.main : (HEIGHT[t.kind] ?? 44));

/** Ruler labels: a step that leaves room for the text at this zoom; below a second, hundredths of a second
 *  with milliseconds on, else whole frames. */
function rulerStep(zoom: number, fps: number, ms: boolean): number {
  const fine = ms ? [0.01, 0.02, 0.05, 0.1, 0.2, 0.5] : [1, 2, 5, 10, 15].map(f => f / fps).filter(x => x < 1);
  return [...fine, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(x => x * zoom >= 72) ?? 600;
}
/** A ruler label: minutes and seconds, with the tenths or hundredths (milliseconds on) or the frame the step needs. */
function rulerLabel(t: number, step: number, fps: number, ms: boolean): string {
  if (step >= 1) return precise(t, 0);
  if (ms) return precise(t, step >= 0.1 ? 1 : 2);
  const f = Math.round((t - Math.floor(t + 1e-6)) * fps) % fps;
  return `${precise(t + 1e-6, 0)}:${String(f).padStart(2, '0')}`;
}

/** The playhead's time above the track heads, as a timecode (hh:mm:ss:ff) or, with milliseconds on, to the
 *  millisecond: click it and type a time (1:02.5, 62.5 or 00:01:02:15) to go there. */
function PlayheadClock({pb, fps, ms}: {pb: Playback; fps: number; ms: boolean}) {
  const t = useTime(pb);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="cc-input-surface cc-tl-clock"
      aria-label="Playhead time"
      data-tooltip="Type a time to go there"
      spellCheck={false}
      inputMode="decimal"
      value={draft ?? (ms ? precise(t) : timecode(t, fps))}
      onFocus={e => {
        const el = e.currentTarget;
        setDraft(ms ? precise(pb.time) : timecode(pb.time, fps));
        requestAnimationFrame(() => el.select());
      }}
      onChange={e => setDraft(e.target.value)}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const v = parseTime(draft ?? '', fps);
          if (v !== null) pb.seek(v);
          setDraft(null);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export function Timeline(props: Props) {
  const {project: saved, selection, onSelect, playback} = props;
  // the magnet and snap toggles live in the editor's store
  const {magnet, snap, setMagnet, setSnap, ms, setMs} = useEditor(
    useShallow(st => ({magnet: st.magnet, snap: st.snap, setMagnet: st.setMagnet, setSnap: st.setSnap, ms: st.ms, setMs: st.setMs})),
  );
  /** A time as the timeline shows it: to the millisecond with milliseconds on, else a timecode. */
  const at = (t: number) => (ms ? precise(t) : timecode(t, saved.fps));
  const [zoom, setZoomRaw] = useState(40);
  // While a clip is dragged, the timeline draws where it would land (and the clips it pushes).
  const [draft, setDraft] = useState<Layout | null>(null);
  const [trackMenu, setTrackMenu] = useState<{track: Track; anchor: HTMLElement} | null>(null);
  const [mixer, setMixer] = useState(false);
  const [menu, setMenuRaw] = useState<{x: number; y: number; label: string; items: MenuEntry[]; n: number} | null>(null);
  // Each menu opened is a new one (a right-click while a menu is open shows the new clip's menu, not the old list).
  const opened = useRef(0);
  const setMenu = (m: {x: number; y: number; label: string; items: MenuEntry[]} | null) => setMenuRaw(m && {...m, n: ++opened.current});
  const [findAt, setFindAt] = useState<HTMLElement | null>(null);
  const [moreAt, setMoreAt] = useState<HTMLElement | null>(null);
  /** Lane heights you dragged (not saved with the project), and Fit tracks (all lanes share the height). */
  const [heights, setHeights] = useState<Record<Id, number>>({});
  /** Check timeline's results in the review panel above the tracks; dismissed ones stay hidden for this project. */
  const [review, setReview] = useState<{issues: Issue[] | null; back?: () => void} | null>(null);
  const dismissed = useRef<{project: string; keys: Set<string>}>({project: '', keys: new Set()});
  const runCheck = useRef((range: boolean, back?: () => void) => void [range, back]);
  runCheck.current = (range, back) => {
    setReview({issues: null, back});
    const at = rangeSpan(saved);
    void shell
      .missingMedia()
      .catch(() => [] as string[])
      .then(missing => setReview({issues: checkTimeline(saved, range ? at : null, missing), back}));
  };
  useEffect(() => onTimelineCheck((range, back) => runCheck.current(range, back)), []);
  /** Where the main track's head is, so the cover sits beside it. */
  const [coverAt, setCoverAt] = useState<{top: number; height: number} | null>(null);
  /** A pro trim picked from the clip menu's Trim tools…, for the next drag on that clip (Esc cancels). */
  const armed = useRef<{id: Id; tool: ProTrim} | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && armed.current) armed.current = null;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [marquee, setMarquee] = useState<{x: number; y: number; w: number; h: number} | null>(null);
  const notice = (r: Project | string) => {
    if (typeof r === 'string') props.onNotice?.(r);
    else void applyProject(r);
  };
  const applyProject = async (next: Project) => {
    const edits = diff(saved, next);
    if (!edits.length) return true;
    await props.onEdit(edits);
    return true;
  };
  /** While dragging: where it snapped (the guide line) and the dragged edge's time by the pointer. */
  const [feedback, setFeedback] = useState<{snap: number | null; time: number; x: number; y: number; label: string} | null>(null);
  const p = draft ? withLayout(saved, draft) : saved;
  const tracks = shownTracks(p);
  const end = p.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
  // The timeline runs a little past the last clip, and fills the panel when the project is short.
  const width = Math.max(968, Math.ceil((end + 10) * zoom));
  const step = rulerStep(zoom, saved.fps, ms);
  const ruler = Array.from({length: Math.floor(width / zoom / step) + 1}, (_, k) => Math.round(k * step * 1000) / 1000).map(s => ({left: s * zoom, label: rulerLabel(s, step, saved.fps, ms)}));
  const empty = !p.clips.length;
  const body = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  usePlayhead(playback, body, scroll, inner, head, zoom);
  const seekFrom = useSeek(playback, inner, p.fps, zoom);
  const selected = new Set(selection);
  const firstSel = saved.clips.find(c => selected.has(c.id));
  const mediaOf = (c?: Clip) => (c?.media ? saved.media.find(m => m.id === c.media) : undefined);
  const canDetach = !!firstSel && mediaOf(firstSel)?.kind === 'video' && !!mediaOf(firstSel)?.has_audio && saved.tracks.find(t => t.id === firstSel.track)?.kind !== 'audio';
  const span = rangeSpan(saved);
  const heightOf = (t: Track): number => heights[t.id] ?? laneHeight(t) ?? 44;
  const timeAt = (clientX: number) => Math.max(0, (clientX - (inner.current?.getBoundingClientRect().left ?? 0)) / zoom);

  /** The menu for a clip (right-click): edits that apply to it or the selection, in the web editor's order. */
  const clipMenu = (c: Clip): MenuEntry[] => {
    const m = mediaOf(c);
    const lockedOf = (x: Clip) => !!saved.tracks.find(t => t.id === x.track)?.locked;
    const locked = lockedOf(c);
    const a = (action: TimelineAction) => () => props.onAction(action);
    const sameKind = saved.media.filter(x => x.id !== c.media && (m?.kind === 'audio' ? x.kind !== 'image' : x.kind !== 'audio'));
    // The selection the menu works on: the clip's own when it is selected (the menu selects it otherwise).
    const chosenIds = selected.has(c.id) ? selection : withMates(saved, c.id);
    const chosen = saved.clips.filter(x => chosenIds.includes(x.id));
    const unlocked = chosen.filter(x => !lockedOf(x));
    const editable = chosen.length <= 1 && !locked;
    const visual = !isAudio(saved, c);
    const hasSound = !!m && m.kind !== 'image';
    const pictures = screenPictures(saved, chosenIds);
    const {prev, next} = neighbours(saved, c.id);
    const t = playback.time;
    const keyframes: MenuEntry[] = keyframeControls(saved, c).map(([k, name]) => ({
      label: `${kfIndexAt(c, k, t) >= 0 ? 'Remove' : 'Add'} ${name.toLowerCase()} keyframe`,
      icon: 'diamond',
      run: () => {
        const now = playback.time;
        if (now < c.start || now > c.start + c.dur) return props.onNotice?.('Put the playhead on an unlocked clip to set a keyframe.');
        void applyProject({...saved, clips: saved.clips.map(x => (x.id === c.id ? toggleKf(x, k, now) : x))});
      },
    }));
    const arm = (tool: ProTrim, gesture: string) => () => {
      armed.current = {id: c.id, tool};
      props.onNotice?.(`${gesture} Press Esc to cancel.`);
    };
    const label = (value: string | null) => () => notice(setLabel(saved, unlocked.map(x => x.id), value));
    const items: MenuEntry[] = [{label: 'Copy', icon: 'copy', kbd: 'Ctrl+C', run: a('copy')}];
    if (unlocked.length && unlocked.length === chosen.length) items.push({label: 'Cut', icon: 'scissors', kbd: 'Ctrl+X', run: a('cut')});
    if (props.clipboard) {
      items.push({label: 'Paste', icon: 'copy', kbd: 'Ctrl+V', run: a('paste')});
      if (unlocked.length === chosen.length && unlocked.some(x => x.id !== props.copiedId))
        items.push({label: 'Paste attributes…', icon: 'sliders-horizontal', kbd: 'Ctrl+Alt+V', run: a('paste-attributes')});
    }
    if (unlocked.length) items.push('-');
    if (editable) {
      items.push({
        label: 'Trim tools…',
        icon: 'arrow-left-to-line',
        submenu: [
          {label: 'Ripple trim', icon: 'arrow-left-to-line', kbd: 'Alt + edge', run: arm('ripple', 'Drag a trim edge of this clip.')},
          {label: 'Roll trim', icon: 'square-split-horizontal', kbd: 'Ctrl + edge', run: arm('roll', 'Drag the seam between two clips.'), disabled: !prev && !next},
          '-',
          {label: 'Slip clip', icon: 'sliders-horizontal', kbd: 'Alt + clip', run: arm('slip', 'Drag the clip body to shift its source.'), disabled: !c.media},
          {label: 'Slide clip', kbd: 'Ctrl + Alt + clip', run: arm('slide', 'Drag the clip body to adjust the neighboring cuts.'), disabled: !prev && !next},
        ],
      });
      if (visual)
        items.push({
          label: c.position_locked ? 'Unlock position' : 'Lock position',
          icon: c.position_locked ? 'lock-open' : 'lock',
          run: () => void applyProject({...saved, clips: saved.clips.map(x => (x.id === c.id ? {...x, position_locked: x.position_locked ? undefined : true} : x))}),
        });
      if (visual || hasSound)
        items.push({
          label: 'Keyframes…',
          icon: 'diamond',
          submenu: keyframes,
        });
      if (m)
        items.push({
          label: 'Replace media…',
          icon: 'refresh-cw',
          disabled: !sameKind.length,
          submenu: sameKind.slice(0, 12).map(x => ({
            label: x.name,
            icon: x.kind === 'image' ? 'image' : x.kind === 'audio' ? 'music' : 'film',
            run: () => notice(replaceMedia(saved, c.id, x.id)),
          })),
        });
      if (m && m.kind !== 'image') items.push({label: 'Fit to fill', icon: 'sliders-horizontal', run: a('fit-fill')});
      if (visual && m && !c.position_locked)
        items.push({
          label: 'Dynamic zoom…',
          icon: 'zoom-in',
          submenu: [
            {label: 'Zoom in', icon: 'zoom-in', run: () => zoomClip(c.id, 1)},
            {label: 'Zoom out', icon: 'zoom-out', run: () => zoomClip(c.id, -1)},
          ],
        });
    }
    if (pictures.length > 1)
      items.push({
        label: 'Split screen…',
        icon: 'layers',
        submenu: SCREEN_LAYOUTS.map(([kind, name]) => ({
          label: name,
          run: () => {
            const r = splitScreen(saved, chosenIds, kind);
            if (typeof r === 'string') return props.onNotice?.(r);
            void applyProject(r.project).then(() => props.onNotice?.(`Split screen: ${r.count} pictures`));
          },
        })),
      });
    if (unlocked.length)
      items.push({
        label: 'Clip colour…',
        icon: 'palette',
        submenu: [
          ...LABELS.map(([value, name, colour]): MenuEntry => ({label: name, lead: <i className="ed-swatch" style={{background: colour}} />, run: label(value)})),
          {label: 'Default', icon: 'x', run: label(null)},
        ],
      });
    // The desktop's own edits, also on the tool bar and the keys.
    items.push(
      '-',
      {label: 'Split', icon: 'square-split-horizontal', kbd: 'Ctrl+B', run: a('split'), disabled: locked},
      {label: 'Duplicate', icon: 'copy', kbd: 'Ctrl+D', run: a('duplicate'), disabled: locked},
    );
    if (m?.kind === 'video') items.push({label: 'Freeze frame', icon: 'snowflake', kbd: 'Shift+F', run: a('freeze'), disabled: locked});
    if (chosen.length > 1 && unlocked.length === chosen.length) items.push({label: 'Group clips', icon: 'link-2', kbd: 'Ctrl+G', run: a('group')});
    if (chosen.some(x => x.group)) items.push({label: 'Ungroup', icon: 'link-2', kbd: 'Ctrl+Shift+G', run: a('ungroup')});
    if (canDetach && firstSel?.id === c.id) items.push({label: 'Detach audio', icon: 'audio-lines', run: a('detach'), disabled: locked});
    if (m && m.kind !== 'image') items.push({label: c.muted ? 'Unmute clip' : 'Mute clip', icon: c.muted ? 'volume-2' : 'volume-x', run: a('mute-clip'), disabled: locked});
    items.push(
      '-',
      {label: 'Delete', icon: 'trash-2', kbd: 'Del', run: a('delete'), disabled: locked, danger: true},
      {label: 'Ripple delete', icon: 'scissors', kbd: 'Shift+Del', run: a('ripple-delete'), disabled: locked, danger: true},
    );
    return items;
  };

  const zoomClip = (id: Id, dir: 1 | -1) => {
    const r = dynZoom(saved, id, dir);
    if (r) void applyProject(r).then(() => props.onNotice?.(dir < 0 ? 'Dynamic zoom: out' : 'Dynamic zoom: in'));
  };

  /** The menu for empty timeline space: the gap there, paste, markers, cuts, in and out, select all. */
  const spaceMenu = (track: Id | undefined, t: number): MenuEntry[] => {
    const a = (action: TimelineAction) => () => props.onAction(action);
    const gap = track ? gapAt(saved, track, t) : null;
    return [
      ...(gap && track ? [{label: 'Delete gap', icon: 'trash-2' as const, run: () => notice(closeGap(saved, track, t))}, '-' as const] : []),
      {label: props.clipboard ? `Paste (${props.clipboard})` : 'Paste', icon: 'copy', kbd: 'Ctrl+V', run: a('paste'), disabled: !props.clipboard},
      {label: 'Add a marker', icon: 'flag', kbd: 'M', run: a('marker')},
      {label: 'Previous cut', icon: 'arrow-left-to-line', kbd: 'Up', run: a('prev-cut')},
      {label: 'Next cut', icon: 'arrow-right-to-line', kbd: 'Down', run: a('next-cut')},
      '-',
      {label: 'Mark in', icon: 'arrow-left-to-line', kbd: 'I', run: a('mark-in')},
      {label: 'Mark out', icon: 'arrow-right-to-line', kbd: 'O', run: a('mark-out')},
      {label: 'Clear in and out', icon: 'x', kbd: 'Alt+X', run: a('clear-range'), disabled: !saved.range},
      '-',
      {label: 'Select all', icon: 'layers', kbd: 'Ctrl+A', run: a('select-all')},
    ];
  };

  // The cover sits beside the main track's head (as the web's drawTimeline places it).
  useLayoutEffect(() => {
    const h = body.current?.querySelector<HTMLElement>(`.ed-head[data-track="${MAIN_TRACK}"]`);
    const next = h ? {top: h.offsetTop, height: h.offsetHeight} : null;
    setCoverAt(o => (o?.top === next?.top && o?.height === next?.height ? o : next));
  });

  // The player opens this menu for the layer under the pointer.
  const menuFor = useRef((id: Id, x: number, y: number) => void [id, x, y]);
  menuFor.current = (id, x, y) => {
    const c = saved.clips.find(k => k.id === id);
    if (c) setMenu({x, y, label: 'Clip', items: clipMenu(c)});
  };
  useEffect(() => onClipMenu((id, x, y) => menuFor.current(id, x, y)), []);

  const onContextMenu = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault();
    const el = (e.target as Element).closest<HTMLElement>('.ed-clip');
    const c = el ? saved.clips.find(x => x.id === el.dataset.cid) : undefined;
    if (c) {
      if (!selected.has(c.id)) onSelect(withMates(saved, c.id));
      setMenu({x: e.clientX, y: e.clientY, label: 'Clip', items: clipMenu(c)});
    } else {
      const t = timeAt(e.clientX);
      playback.seek(t);
      const track = (e.target as Element).closest<HTMLElement>('.ed-lane[data-track]')?.dataset.track;
      setMenu({x: e.clientX, y: e.clientY, label: 'Timeline', items: spaceMenu(track, t)});
    }
  };

  /** A box dragged over empty space selects the clips it touches (with Ctrl or Shift, adds to the selection). */
  const startMarquee = (e: ReactPointerEvent<HTMLDivElement>) => {
    const sc = scroll.current;
    if (e.button !== 0 || (e.target as Element).closest('.ed-clip, .ed-ruler, .ed-join, .ed-marker') || !inner.current || !sc) return;
    // a press on the scroll bars scrolls
    const box = sc.getBoundingClientRect();
    if (sc.clientWidth > 0 && (e.clientX - box.left >= sc.clientWidth || e.clientY - box.top >= sc.clientHeight)) return;
    const add = e.ctrlKey || e.shiftKey || e.metaKey;
    const before = add ? selection : [];
    const r0 = inner.current.getBoundingClientRect();
    const [x0, y0] = [e.clientX - r0.left, e.clientY - r0.top];
    let moved = false;
    const move = (ev: PointerEvent) => {
      const r = inner.current!.getBoundingClientRect();
      const [x1, y1] = [ev.clientX - r.left, ev.clientY - r.top];
      if (!moved && Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) return;
      moved = true;
      const box = {x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0)};
      setMarquee(box);
      const hit = [...(lanes.current?.querySelectorAll<HTMLElement>('.ed-clip') ?? [])]
        .filter(el => {
          const b = el.getBoundingClientRect();
          const [l, t] = [b.left - r.left, b.top - r.top];
          return l < box.x + box.w && l + b.width > box.x && t < box.y + box.h && t + b.height > box.y;
        })
        .map(el => el.dataset.cid!)
        .filter(id => !saved.tracks.find(t => t.id === saved.clips.find(c => c.id === id)?.track)?.locked);
      onSelect([...new Set([...before, ...hit])]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!moved && !add) onSelect([]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Drags a lane's bottom edge (on its header) to make it taller or shorter. */
  const resizeLane = (e: ReactPointerEvent<HTMLElement>, t: Track) => {
    e.preventDefault();
    e.stopPropagation();
    const [y0, h0] = [e.clientY, heightOf(t)];
    const move = (ev: PointerEvent) => setHeights(h => ({...h, [t.id]: Math.round(Math.max(32, Math.min(180, h0 + ev.clientY - y0)))}));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Zooms keeping a moment where it is on screen: the one under the pointer, or the playhead. */
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  // where the view is going: several wheel steps can come before the timeline has drawn the new zoom
  const scrollTo = useRef<number | null>(null);
  const setZoom = (z: number, clientX?: number) => {
    const next = clampZoom(z);
    const [sc, inn, cur] = [scroll.current, inner.current, zoomNow.current];
    if (next === cur) return;
    if (sc && inn) {
      const left = scrollTo.current ?? sc.scrollLeft;
      // the moment kept in place (under the pointer, or the playhead) and how far into the view it is
      const origin = inn.getBoundingClientRect().left + sc.scrollLeft;
      const x = clientX === undefined ? playback.time * cur - left : clientX - origin;
      const t = clientX === undefined ? playback.time : Math.max(0, (left + x) / cur);
      scrollTo.current = Math.max(0, t * next - x);
    }
    zoomNow.current = next;
    setZoomRaw(next);
  };
  // the view moves once the timeline has its new width (the layout effect runs after that render)
  useLayoutEffect(() => {
    if (scrollTo.current === null || !scroll.current) return;
    scroll.current.scrollLeft = scrollTo.current;
    scrollTo.current = null;
  }, [zoom]);
  const zoomBy = useRef(setZoom);
  zoomBy.current = setZoom;
  const fit = () => {
    const w = scroll.current?.clientWidth ?? 900;
    setZoomRaw(clampZoom((w - 40) / Math.max(end, 1)));
    if (scroll.current) scroll.current.scrollLeft = 0;
  };
  const fitBy = useRef(fit);
  fitBy.current = fit;
  // Ctrl+wheel (or a pinch) zooms around the pointer, smoothly; Ctrl+= and Ctrl+- zoom, Ctrl+0 fits.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      zoomBy.current(zoomNow.current * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.003), e.clientX);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.target as Element | null)?.closest?.('input, textarea, [contenteditable=true]')) return;
      if (e.key === '=' || e.key === '+') zoomBy.current(zoomNow.current * 1.25);
      else if (e.key === '-' || e.key === '_') zoomBy.current(zoomNow.current / 1.25);
      else if (e.key === '0') fitBy.current();
      else return;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, {passive: false});
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const zoomToSelection = () => {
    if (!firstSel) return;
    const w = scroll.current?.clientWidth ?? 900;
    const z = clampZoom((w - 80) / firstSel.dur);
    setZoomRaw(z);
    requestAnimationFrame(() => scroll.current && (scroll.current.scrollLeft = Math.max(0, firstSel.start * z - 40)));
  };
  /** More: the view and the in and out tools, and the check. */
  const moreItems: MenuEntry[] = [
    {label: 'Zoom to selection', icon: 'scan', run: zoomToSelection, disabled: !firstSel},
    '-',
    {label: 'Mark in', icon: 'arrow-left-to-line', kbd: 'I', run: () => props.onAction('mark-in')},
    {label: 'Mark out', icon: 'arrow-right-to-line', kbd: 'O', run: () => props.onAction('mark-out')},
    {label: 'Go to in', kbd: 'Shift+I', run: () => props.onAction('go-in'), disabled: saved.range?.in == null},
    {label: 'Go to out', kbd: 'Shift+O', run: () => props.onAction('go-out'), disabled: saved.range?.out == null},
    {label: 'Clear in and out', icon: 'x', kbd: 'Alt+X', run: () => props.onAction('clear-range'), disabled: !saved.range},
    {label: 'Export in to out…', icon: 'upload', run: () => props.onAction('export-range'), disabled: !span},
    '-',
    {label: 'Check timeline', icon: 'search', run: () => runCheck.current(!!span)},
  ];

  /** Lock, hide or mute a track. */
  const toggleTrack = (t: Track, key: 'locked' | 'hidden' | 'muted') => {
    const next = {...saved, tracks: saved.tracks.map(x => (x.id === t.id ? {...x, [key]: !x[key]} : x))};
    void props.onEdit(diff(saved, next));
  };

  /** Drags a clip (move) or one of its handles (trim). Nothing is sent until the pointer is let go. A grouped
   *  clip brings its group (Alt: the clip alone). With a modifier, or a tool picked from Trim tools…, the drag is a
   *  pro trim: Alt + edge ripples, Ctrl + edge rolls, Alt + body slips, Ctrl + Alt + body slides. */
  const grab = (e: ReactPointerEvent<HTMLElement>, c: Clip) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (saved.tracks.find(t => t.id === c.track)?.locked) {
      onSelect([c.id]);
      return props.onNotice?.('This track is locked.');
    }
    const side = (e.target as Element).closest<HTMLElement>('.ed-h')?.dataset.h as 'l' | 'r' | undefined;
    const ctrl = e.ctrlKey || e.metaKey;
    const chosen = armed.current?.id === c.id ? armed.current.tool : null;
    armed.current = null;
    const pro = proTrim(!!side, e.altKey, (ctrl && !!side) || (ctrl && e.altKey), chosen);
    const mates = withMates(saved, c.id, e.altKey);
    if ((e.shiftKey || ctrl) && !pro) {
      onSelect(selected.has(c.id) ? selection.filter(id => !mates.includes(id)) : [...new Set([...selection, ...mates])]);
      return;
    }
    if (chosen && !!side === (chosen === 'slip' || chosen === 'slide')) {
      armed.current = {id: c.id, tool: chosen};
      return props.onNotice?.(side ? 'Drag the body of the clip for this tool.' : 'Drag a trim edge for this tool.');
    }
    const {prev, next} = neighbours(saved, c.id);
    if (pro === 'roll' && !(side === 'r' ? next : prev)) return props.onNotice?.('Roll trim needs clips touching at the cut.');
    if (pro === 'slip' && !c.media) return;
    // Dragging one of several selected clips moves them all; a click without a drag selects just this one (and its group).
    const group = !side && !pro && selected.has(c.id) && selection.length > 1 && !(e.altKey && selection.length > 1) ? selection : null;
    if (!group && (!selected.has(c.id) || selection.length !== mates.length || e.altKey)) onSelect(mates);
    const moving = !group && !side && !pro && mates.length > 1 ? mates : group;
    const [x0, y0] = [e.clientX, e.clientY];
    const sound = ms && saved.tracks.find(t => t.id === c.track)?.kind === 'audio' && !moving;
    const opts = () => ({magnet, snap, fps: sound ? 1000 : saved.fps, playhead: playback.time, snapWithin: SNAP_PX / zoom});
    const laneAt = (y: number) =>
      [...(lanes.current?.querySelectorAll<HTMLElement>('.ed-lane') ?? [])].find(l => {
        const r = l.getBoundingClientRect();
        return y >= r.top && y < r.bottom;
      })?.dataset.track;
    let layout: Layout | null = null;
    const move = (ev: PointerEvent) => {
      if (!layout && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      const dt = (ev.clientX - x0) / zoom;
      const fb: Feedback = {snap: null};
      const edgeAt = side === 'l' ? c.start + dt : c.start + c.dur + dt;
      layout =
        pro === 'ripple' && side
          ? planRipple(saved, c.id, side, edgeAt, opts(), fb)
          : pro === 'roll' && side
            ? planRoll(saved, c.id, side, edgeAt, opts())
            : pro === 'slip'
              ? planSlip(saved, c.id, dt, opts())
              : pro === 'slide'
                ? planSlide(saved, c.id, dt, opts())
                : side
                  ? planTrim(saved, c.id, side, edgeAt, opts(), fb)
                  : moving
                    ? planGroupMove(saved, moving, dt, opts(), fb)
                    : planMove(saved, c.id, laneAt(ev.clientY) ?? c.track, c.start + dt, opts(), fb);
      setDraft(layout);
      // The guide line where it snapped, and the time of the edge being dragged (the source in for a slip).
      const moved = layout[c.id];
      if (pro === 'slip') {
        setFeedback({snap: null, time: moved?.source_in ?? c.source_in ?? 0, x: ev.clientX, y: ev.clientY, label: 'Source in'});
        return;
      }
      const edge = moved ? (side === 'r' ? moved.start + moved.dur : moved.start) : side === 'r' ? c.start + c.dur : c.start;
      setFeedback({snap: fb.snap, time: edge, x: ev.clientX, y: ev.clientY, label: side ? (side === 'l' ? 'In' : 'Out') : 'Start'});
    };
    const up = async () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const edits = layout ? editsFor(saved, layout) : [];
      if (group && !layout) onSelect(mates);
      if (edits.length) await props.onEdit(edits);
      setDraft(null);
      setFeedback(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <section className="ed-panel ed-tl cc cc-tl" aria-label="Timeline">
      {trackMenu && (
        <TrackMenu
          track={trackMenu.track}
          anchor={trackMenu.anchor}
          project={saved}
          onApply={applyProject}
          onMixer={() => setMixer(true)}
          onClose={() => setTrackMenu(null)}
        />
      )}
      {mixer && <Mixer project={saved} onApply={applyProject} onClose={() => setMixer(false)} />}
      {menu && <ContextMenu key={menu.n} x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />}
      {findAt && (
        <TimelineFind
          anchor={findAt}
          project={saved}
          onClose={() => setFindAt(null)}
          onPick={c => {
            onSelect([c.id]);
            playback.seek(c.start);
            if (scroll.current) scroll.current.scrollLeft = Math.max(0, c.start * zoom - 80);
          }}
        />
      )}
      {moreAt && (
        <ContextMenu x={moreAt.getBoundingClientRect().right - 220} y={moreAt.getBoundingClientRect().bottom + 4} label="More timeline tools" onClose={() => setMoreAt(null)} items={moreItems} />
      )}
      <header className="ed-tools cc-tl-bar">
        {groups(props, selection.length > 0).map(g => (
          <div key={g.label} className="ed-timeline-tools cc-tl-group" role="group" aria-label={g.label}>
            {g.tools.map(t => (
              <ToolButton key={t.label} t={t} />
            ))}
          </div>
        ))}
        <div className="ed-timeline-tools cc-tl-group cc-tl-end" role="group" aria-label="Snapping">
          <ToolButton t={tool('magnet', '', 'Main track magnet', 'Main track magnet: no gaps on the main track', 'link-2', {pressed: magnet, onClick: () => setMagnet(!magnet)})} />
          <ToolButton t={tool('snap', '', 'Snap', 'Snap to edges and markers', 'magnet', {pressed: snap, onClick: () => setSnap(!snap)})} />
        </div>
        <div className="ed-timeline-tools cc-tl-group" role="group" aria-label="Find and more">
          <ToolButton t={tool('timeline-find', '', 'Find in timeline', 'Find in timeline (Ctrl+F)', 'search', {popup: 'dialog', disabled: empty, onClick: e => setFindAt(e.currentTarget)})} />
          <ToolButton t={tool('timeline-more', '', 'More timeline tools', 'Zoom to selection, fit tracks, in and out, Check timeline', 'ellipsis', {popup: 'menu', onClick: e => setMoreAt(e.currentTarget)})} />
        </div>
        <div className="ed-timeline-tools cc-tl-group cc-tl-zoom" role="group" aria-label="Timeline zoom">
          <ToolButton t={tool('zoom', '-1', 'Zoom out', 'Zoom out (Ctrl+-)', 'zoom-out', {onClick: () => setZoom(zoom / 1.25), disabled: zoom <= ZOOM_MIN})} />
          <input
            type="range"
            className="cc-tl-zoom-slider ed-zoom"
            min={0}
            max={SLIDER}
            step={1}
            value={toSlider(zoom)}
            aria-label="Zoom"
            aria-valuetext={`${Math.round(zoom)} pixels a second`}
            data-tooltip="Zoom (Ctrl + wheel)"
            onChange={e => setZoom(fromSlider(Number(e.target.value)))}
            style={fill(toSlider(zoom), 0, SLIDER)}
          />
          <ToolButton t={tool('zoom', '1', 'Zoom in', 'Zoom in (Ctrl+=)', 'zoom-in', {onClick: () => setZoom(zoom * 1.25), disabled: zoom >= ZOOM_MAX})} />
          <ToolButton t={tool('zoom-fit', '', 'Fit timeline', 'Fit timeline (Ctrl+0)', 'maximize-2', {onClick: fit, disabled: empty})} />
        </div>
      </header>
      <section className="ed-review-panel" aria-label="Timeline review" hidden={!review}>
        {review && (
          <>
            <header>
              <h3>Check timeline</h3>
              <button type="button" className="cc-btn icon sm ghost" data-review-close="" aria-label="Close timeline review" onClick={() => setReview(null)}>
                <Icon name="x" />
              </button>
            </header>
            {(() => {
              if (dismissed.current.project !== saved.id) dismissed.current = {project: saved.id, keys: new Set()};
              const keys = dismissed.current.keys;
              const open = (review.issues ?? []).filter(i => !keys.has(JSON.stringify(i)));
              return (
                <>
                  <p className="ed-review-status" role="status">
                    {review.issues === null ? 'Checking…' : open.length ? `${open.length} issue${open.length === 1 ? '' : 's'} to check` : 'No issues to review.'}
                  </p>
                  {review.issues && (
                    <div className="ed-review-list">
                      {open.map(issue => (
                        <div key={JSON.stringify(issue)} className="ed-review-cut">
                          <span dir="auto">{issue.text}</span>
                          <button
                            type="button"
                            className="cc-btn sm"
                            data-jump=""
                            onClick={() => {
                              playback.pause();
                              playback.seek(issue.time);
                              if (scroll.current) scroll.current.scrollLeft = Math.max(0, issue.time * zoom - 80);
                            }}
                          >
                            {timecode(issue.time, saved.fps)}
                          </button>
                          <button
                            type="button"
                            className="cc-btn sm ghost"
                            data-dismiss=""
                            onClick={() => {
                              keys.add(JSON.stringify(issue));
                              setReview(r => r && {...r});
                            }}
                          >
                            Dismiss
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {review.back && (
                    <button
                      type="button"
                      className="cc-btn sm primary"
                      onClick={() => {
                        const back = review.back!;
                        setReview(null);
                        back();
                      }}
                    >
                      Back to export
                    </button>
                  )}
                </>
              );
            })()}
          </>
        )}
      </section>
      <div
        ref={body}
        className="ed-tl-body"
        data-empty={empty ? '' : undefined}
      >
        <aside className="ed-heads-wrap" aria-label="Tracks">
          <div className="ed-heads-corner">
            <h3>Tracks</h3>
            <PlayheadClock pb={playback} fps={saved.fps} ms={ms} />
            <button
              type="button"
              className="cc-tl-ms"
              data-ms=""
              aria-pressed={ms}
              aria-label="Show milliseconds"
              data-tooltip={ms ? 'Milliseconds on: times to the millisecond' : 'Show milliseconds'}
              onClick={() => setMs(!ms)}
            >
              ms
            </button>
          </div>
          <div
            className="ed-heads-viewport"
            onPointerDown={e => {
              // a press beside the heads (not on a button) clears the selection too
              if (e.button === 0 && !(e.target as Element).closest('button, .ed-head-rz')) onSelect([]);
            }}
          >
            <div className="ed-heads">
              <div className="ed-head-gap" />
              {tracks.map(t => (
                <TrackHead
                  key={t.id}
                  t={t}
                  height={heightOf(t)}
                  onResize={e => resizeLane(e, t)}
                  onToggle={key => toggleTrack(t, key)}
                  onMenu={anchor => setTrackMenu({track: t, anchor})}
                />
              ))}
              <div className="ed-head-gap" />
            </div>
          </div>
        </aside>
        <section className="ed-cover-strip" aria-labelledby="ed-cover-title">
          <h3 className="ed-cover-heading" id="ed-cover-title">
            Cover
          </h3>
          <div className="ed-cover-viewport">
            {/* each track's band between its head and its lane, so every track reads as one container */}
            {!empty && (
              <div className="cc-bands" aria-hidden="true">
                <div className="cc-band-gap" />
                {tracks.map(t => (
                  <div key={t.id} className={`cc-band${t.id === MAIN_TRACK ? ' main' : ''}`} data-kind={t.id === MAIN_TRACK ? 'main' : t.kind} {...tint(t)} style={{height: `${heightOf(t)}px`, ...tint(t).style}} />
                ))}
              </div>
            )}
            <Cover
              projectId={saved.id}
              projectName={saved.name}
              hasClips={!empty}
              playback={playback}
              place={empty ? null : coverAt}
              onNotice={(m, bad) => props.onNotice?.(m, bad)}
            />
          </div>
        </section>
        <div
          ref={scroll}
          className="ed-scroll"
          onPointerDown={startMarquee}
          onContextMenu={onContextMenu}
          onScroll={e => {
            const t = `translateY(${-e.currentTarget.scrollTop}px)`;
            const tl = e.currentTarget.closest('.ed-tl');
            for (const el of tl?.querySelectorAll<HTMLElement>('.ed-heads, .ed-cover, .cc-bands') ?? []) el.style.transform = t;
          }}
        >
          <div ref={inner} className="ed-inner" data-zoom={zoom} style={{width: `${width}px`}}>
            <div className="ed-snap-guide" aria-hidden="true" hidden={feedback?.snap == null} style={{left: `${(feedback?.snap ?? 0) * zoom}px`}} />
            {feedback && inner.current && (
              <div
                className="ed-drag-time"
                aria-hidden="true"
                style={{
                  left: `${feedback.x - inner.current.getBoundingClientRect().left + 12}px`,
                  top: `${feedback.y - inner.current.getBoundingClientRect().top + 12}px`,
                }}
              >
                {feedback.label} <b>{at(feedback.time)}</b>
              </div>
            )}
            <div className="ed-ruler" onPointerDown={e => seekFrom(e, false)} style={{'--ed-tick': `${(step * zoom) / 5}px`} as CSSProperties}>
              {ruler.map(r => (
                <span key={r.label} style={{left: `${r.left}px`}}>
                  {r.label}
                </span>
              ))}
              {saved.range && (saved.range.in != null || saved.range.out != null) && (
                <i
                  className="ed-range"
                  style={{
                    left: `${(saved.range.in ?? 0) * zoom}px`,
                    width: `${Math.max(2, ((saved.range.out ?? Math.max(end, saved.range.in ?? 0)) - (saved.range.in ?? 0)) * zoom)}px`,
                  }}
                  title={`In ${timecode(saved.range.in ?? 0, p.fps)} · Out ${timecode(saved.range.out ?? end, p.fps)}`}
                >
                  {saved.range.in != null && <b className="ed-rmark ed-rmark-in" />}
                  {saved.range.out != null && <b className="ed-rmark ed-rmark-out" />}
                </i>
              )}
              {(p.markers ?? []).map((m, i) => (
                <i
                  key={i}
                  className={`ed-marker${m.name ? ' named' : ''}`}
                  data-mk={i}
                  style={{left: `${m.t * zoom}px`}}
                  title={`${m.name ?? 'Marker'} ${at(m.t)}`}
                  onPointerDown={e => {
                    e.stopPropagation();
                    playback.seek(m.t);
                  }}
                >
                  {m.name && <span>{m.name}</span>}
                </i>
              ))}
            </div>
            {marquee && <div className="ed-marquee" style={{left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h}} />}
            <div
              ref={lanes}
              className="ed-lanes"
            >
              <div className="ed-lane-new" data-new="top" />
              {tracks.map(t => (
                <div
                  key={t.id}
                  className={`ed-lane${t.id === MAIN_TRACK ? ' main' : ''}${t.locked ? ' locked' : ''}${t.hidden ? ' hidden' : ''}`}
                  data-track={t.id}
                  data-kind={t.id === MAIN_TRACK ? 'main' : t.kind}
                  data-tinted={tint(t)['data-tinted']}
                  style={{height: `${heightOf(t)}px`, ...tint(t).style}}
                >
                  {p.clips
                    .filter(c => c.track === t.id)
                    .map(c => (
                      <ClipView
                        key={c.id}
                        c={c}
                        kind={t.kind}
                        p={p}
                        zoom={zoom}
                        selected={selected.has(c.id)}
                        dragging={!!draft?.[c.id]}
                        preview={c.media ? props.previews?.[c.media] : undefined}
                        onGrab={grab}
                      />
                    ))}
                  {(t.kind === 'video' || t.kind === 'audio') &&
                    p.clips
                      .filter(c => c.track === t.id && !!prevOf(p, c))
                      .map(c => (
                        <button
                          key={`j${c.id}`}
                          type="button"
                          className={`ed-join${c.trans ? ' on' : ''}${props.cut === c.id ? ' sel' : ''}`}
                          data-join={c.id}
                          style={{left: `${c.start * zoom}px`}}
                          aria-label="Transition"
                          title={c.trans ? transitionName(c.trans.type) : t.kind === 'audio' ? 'Add a crossfade' : 'Add a transition'}
                          onPointerDown={e => e.stopPropagation()}
                          onClick={e => {
                            e.stopPropagation();
                            props.onCut?.(c.id);
                          }}
                        >
                          {c.trans && <Icon name="blend" />}
                        </button>
                      ))}
                  {t.id === MAIN_TRACK && empty && (
                    <span className="ed-lane-hint">
                      <Icon name="film" /> Drag media here and start creating
                    </span>
                  )}
                </div>
              ))}
              <div className="ed-lane-new" data-new="bottom" />
            </div>
          </div>
        </div>
        <div ref={head} className="ed-playhead" aria-hidden="true" onPointerDown={e => seekFrom(e, true)}>
          <i />
        </div>
      </div>
    </section>
  );
}

interface HeadProps {
  t: Track;
  height: number;
  onResize: (e: ReactPointerEvent<HTMLElement>) => void;
  onToggle: (key: 'locked' | 'hidden' | 'muted') => void;
  onMenu: (anchor: HTMLElement) => void;
}

function TrackHead({t, height, onResize, onToggle, onMenu}: HeadProps) {
  const main = t.id === MAIN_TRACK;
  const kind = KINDS[t.kind];
  const toggles: {key: 'locked' | 'hidden' | 'muted'; label: string; icon: IconName}[] = [
    {key: 'locked', label: `${t.locked ? 'Unlock' : 'Lock'} track`, icon: t.locked ? 'lock' : 'lock-open'},
    {key: 'hidden', label: `${t.hidden ? 'Show' : 'Hide'} track`, icon: t.hidden ? 'eye-off' : 'eye'},
    {key: 'muted', label: `${t.muted ? 'Unmute' : 'Mute'} track`, icon: t.muted ? 'volume-x' : 'volume-2'},
  ];
  return (
    <div
      className={`ed-head${main ? ' main' : ''}`}
      data-kind={main ? 'main' : t.kind}
      data-tinted={tint(t)['data-tinted']}
      style={{height: `${height}px`, ...tint(t).style}}
      data-track={t.id}
      data-unnamed={t.name ? undefined : ''}
      onContextMenu={e => {
        e.preventDefault();
        onMenu(e.currentTarget.querySelector<HTMLElement>('[data-track-menu]') ?? e.currentTarget);
      }}
    >
      <i className="ed-head-rz" data-hrz="" data-tooltip="Drag to resize" onPointerDown={onResize} />
      {/* the track's name, beside its icon */}
      <span className="ed-track-label cc-head-label" aria-hidden="true" dir="auto">
        {t.name ?? (main ? 'Main' : kind.label)}
      </span>
      <span
        className="ed-head-name"
        role="img"
        aria-label={t.name ?? (main ? 'Main' : kind.label)}
        data-tooltip="Right-click for track options"
        onDoubleClick={e => onMenu(e.currentTarget.closest('.ed-head')?.querySelector<HTMLElement>('[data-track-menu]') ?? e.currentTarget)}
      >
        <Icon name={main ? 'film' : kind.icon} />
      </span>
      <span className="ed-head-tools">
        {toggles
          .filter(x => x.key !== 'hidden' || t.kind !== 'audio')
          .filter(x => x.key !== 'muted' || t.kind !== 'text')
          .map(x => (
            <button key={x.key} type="button" data-tk={x.key} aria-pressed={!!t[x.key]} aria-label={x.label} data-tooltip={x.label} onClick={() => onToggle(x.key)}>
              <Icon name={x.icon} />
            </button>
          ))}
        <button type="button" data-track-menu="" aria-haspopup="menu" aria-label="Track options" onClick={e => onMenu(e.currentTarget)}>
          <Icon name="ellipsis" />
        </button>
      </span>
    </div>
  );
}

interface ClipProps {
  c: Clip;
  kind: Track['kind'];
  p: Project;
  zoom: number;
  selected: boolean;
  dragging: boolean;
  preview?: MediaPreview;
  onGrab: (e: ReactPointerEvent<HTMLElement>, c: Clip) => void;
}

/** One clip, with the web editor's clip markup: a picture strip or sound wave, its label and trim handles. */
function ClipView({c, kind, p, zoom, selected, dragging, preview, onGrab}: ClipProps) {
  const media = c.media ? p.media.find(m => m.id === c.media) : undefined;
  const name = c.text ?? media?.name ?? 'Clip';
  const w = c.dur * zoom;
  const sourceIn = c.source_in ?? 0;
  const label = (icon: IconName | null, duration = '') => (
    <span className="ed-clip-label" title={name + (c.muted ? ' (audio muted)' : '') + (c.position_locked ? ' (position locked)' : '')}>
      {c.group && (
        <b className="ed-linked" title="Grouped">
          <Icon name="link-2" />
        </b>
      )}
      {c.position_locked && <Icon name="lock" />}
      {c.muted ? <Icon name="volume-x" /> : icon && <Icon name={icon} />}
      <span className="ed-clip-name" dir="auto">
        {name}
      </span>
      {duration && <span className="ed-clip-duration">{duration}</span>}
    </span>
  );
  const cells = Math.max(1, Math.ceil(w / THUMB));
  const thumbAt = (i: number) => {
    if (!preview?.thumbs.length) return null;
    const src = sourceIn + ((i + 0.5) / cells) * c.dur * (c.speed ?? 1);
    return preview.thumbs[Math.min(preview.thumbs.length - 1, Math.floor(src / preview.every))] ?? null;
  };
  // The sound in this clip's part of the file, one bar per 2 px.
  const wave = (() => {
    if (!preview?.peaks.length) return null;
    const bars = Math.max(1, Math.min(1024, Math.ceil(w / 2)));
    const v = Math.min(1, c.volume ?? 1);
    let d = '';
    for (let i = 0; i < bars; i++) {
      const src = sourceIn + ((i + 0.5) / bars) * c.dur * (c.speed ?? 1);
      const pk = (preview.peaks[Math.floor(src * preview.peaksPerSecond)] ?? 0) * v;
      if (pk > 0.005) d += `M${i} ${50 - pk * 48}h.7v${pk * 96}h-.7Z`;
    }
    return {bars, d};
  })();
  return (
    <div
      className={`ed-clip ${kind === 'overlay' ? 'video overlay' : kind}${selected ? ' sel' : ''}${c.label ? ' labelled' : ''}`}
      data-cid={c.id}
      role="button"
      tabIndex={-1}
      aria-label={name}
      aria-pressed={selected}
      style={{left: `${c.start * zoom}px`, width: `${w}px`, ...(c.label ? ({'--lc': labelColour(c.label)} as CSSProperties) : {})}}
      data-dragging={dragging ? '' : undefined}
      onPointerDown={e => onGrab(e, c)}
    >
      {kind === 'audio' ? (
        <>
          {wave && (
            <svg className="ed-wave" viewBox={`0 0 ${wave.bars} 100`} preserveAspectRatio="none" aria-hidden="true">
              <path d={wave.d} />
            </svg>
          )}
          {label('music')}
        </>
      ) : kind === 'text' ? (
        label('align-left')
      ) : (
        <>
          <div className="ed-strip">
            {Array.from({length: cells}, (_, i) => {
              const src = media?.kind === 'image' ? preview?.thumbs[0] : thumbAt(i);
              return src ? <img key={i} src={src} alt="" /> : <i key={i} />;
            })}
          </div>
          {wave && media?.has_audio && (
            <svg className="ed-video-wave" viewBox={`0 0 ${wave.bars} 100`} preserveAspectRatio="none" aria-hidden="true">
              <path d={wave.d} />
            </svg>
          )}
          {label(null, w >= 100 ? timecode(c.dur, p.fps) : '')}
        </>
      )}
      {(c.fade_in ?? 0) > 0 && <i className="ed-fz l" style={{width: `${(c.fade_in ?? 0) * zoom}px`}} />}
      {(c.fade_out ?? 0) > 0 && <i className="ed-fz r" style={{width: `${(c.fade_out ?? 0) * zoom}px`}} />}
      {/* The selected clip shows where its keyframes are. */}
      {selected && kfTimes(c).map(t => <i key={t} className="ed-kf" data-kft={t} style={{left: `${t * zoom}px`}} />)}
      <i className="ed-h l" data-h="l" />
      <i className="ed-h r" data-h="r" />
    </div>
  );
}

type Ref<T> = RefObject<T | null>;

/** Keeps the playhead over the time the clock says, as the web editor's positionTimelineHead: hidden
 *  when that time is scrolled out of view, and the view follows it while playing. It is moved directly,
 *  not through React, since it changes every frame. */
function usePlayhead(pb: Playback, body: Ref<HTMLDivElement>, scroll: Ref<HTMLDivElement>, inner: Ref<HTMLDivElement>, head: Ref<HTMLDivElement>, zoom: number) {
  useLayoutEffect(() => {
    const [b, sc, inn, h] = [body.current, scroll.current, inner.current, head.current];
    if (!b || !sc || !inn || !h) return;
    const place = () => {
      let left = inn.getBoundingClientRect().left + pb.time * zoom;
      let x = left - sc.getBoundingClientRect().left - sc.clientLeft;
      if (pb.playing && sc.clientWidth > 0 && x > sc.clientWidth - 24) {
        // Page forward so the playhead stays in view while playing.
        sc.scrollLeft += x - 48;
        left = inn.getBoundingClientRect().left + pb.time * zoom;
        x = left - sc.getBoundingClientRect().left - sc.clientLeft;
      }
      h.hidden = x < 0 || x > sc.clientWidth;
      h.style.transform = `translateX(${left - b.getBoundingClientRect().left}px)`;
      h.style.bottom = `${sc.offsetHeight - sc.clientHeight}px`;
    };
    place();
    const stop = pb.subscribe(place);
    sc.addEventListener('scroll', place, {passive: true});
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(sc);
    return () => {
      stop();
      sc.removeEventListener('scroll', place);
      ro?.disconnect();
    };
  }, [pb, body, scroll, inner, head, zoom]);
}

/** Seeking from the ruler or the playhead: press to jump there (the ruler), then drag to scrub. Grabbing the
 *  playhead while playing pauses, as in the web editor. Times land on whole frames. */
function useSeek(pb: Playback, inner: Ref<HTMLDivElement>, fps: number, zoom: number) {
  return (e: ReactPointerEvent<HTMLElement>, grabbingHead: boolean) => {
    const el = inner.current;
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    const timeAt = (x: number) => Math.round((Math.max(0, x - el.getBoundingClientRect().left) / zoom) * fps) / fps;
    const offset = grabbingHead ? timeAt(e.clientX) - pb.time : 0;
    if (grabbingHead) pb.pause();
    else pb.seek(timeAt(e.clientX));
    const move = (ev: PointerEvent) => pb.seek(timeAt(ev.clientX) - offset);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}
