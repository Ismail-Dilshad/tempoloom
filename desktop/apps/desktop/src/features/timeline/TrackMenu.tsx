// A track's menu (its ⋯ button or a right-click on its header), as the web editor's: rename, add tracks,
// delete the track, and the mixer. Each change is worked out on a copy of the project and sent as edits,
// so it is one undo.
import {useState} from 'react';
import {Icon} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {Modal} from '@/ui/Modal';
import {Sheet} from '@/ui/Sheet';
import {SoftNumber} from '@/ui/SoftNumber';
import {fill} from '@/ui/range';
import {RenamePop} from '@/features/topbar/MainMenu';
import {MAIN_TRACK, type Project, type Track} from '@/types/project';
import {newId} from './actions';
import {LABELS} from './tools';

type Kind = 'overlay' | 'text' | 'audio';

/** The project with a new empty track: pictures just above `near` (or the main track), text on top, sound at the bottom. */
export function addTrack(p: Project, kind: Kind, near?: Track): Project {
  const track: Track = {id: newId(), kind};
  const tracks = [...p.tracks];
  if (kind === 'text') tracks.unshift(track);
  else if (kind === 'audio') tracks.push(track);
  else {
    const above = near && near.kind !== 'audio' && near.kind !== 'text' ? near.id : MAIN_TRACK;
    tracks.splice(Math.max(0, tracks.findIndex(t => t.id === above)), 0, track);
  }
  return {...p, tracks};
}

/** The project without a track and its clips (not the main track). */
export function removeTrack(p: Project, id: string): Project {
  if (id === MAIN_TRACK) return p;
  return {...p, tracks: p.tracks.filter(t => t.id !== id), clips: p.clips.filter(c => c.track !== id)};
}

const label = (t: Track) => t.name ?? (t.id === MAIN_TRACK ? 'Main' : {video: 'Video', overlay: 'Video', text: 'Text', audio: 'Audio'}[t.kind]);

interface Props {
  track: Track;
  anchor: HTMLElement;
  project: Project;
  onApply: (next: Project) => Promise<boolean>;
  onMixer: () => void;
  onClose: () => void;
}

export function TrackMenu({track, anchor, project, onApply, onMixer, onClose}: Props) {
  const [renaming, setRenaming] = useState(false);
  const clips = project.clips.filter(c => c.track === track.id).length;
  const main = track.id === MAIN_TRACK;
  if (renaming)
    return (
      <RenamePop
        anchor={anchor}
        value={track.name ?? ''}
        save={name => onApply({...project, tracks: project.tracks.map(t => (t.id === track.id ? {...t, name: name.slice(0, 30)} : t))})}
        onClose={onClose}
      />
    );
  const item = (icon: Parameters<typeof Icon>[0]['name'], text: string, run: () => void, opts: {danger?: boolean; disabled?: boolean} = {}) => (
    <button
      type="button"
      className={`pop-item${opts.danger ? ' danger' : ''}`}
      role="menuitem"
      disabled={opts.disabled}
      onClick={() => {
        run();
      }}
    >
      <Icon name={icon} />
      <span>{text}</span>
    </button>
  );
  const apply = (next: Project) => {
    onClose();
    void onApply(next);
  };
  // the whole track's colour: its head, its band and its lane, and the clips on it (or back to its kind's own)
  const colour = (value: string | null) => {
    const next: Track = {...track};
    if (value) next.color = value;
    else delete next.color;
    apply({...project, tracks: project.tracks.map(t => (t.id === track.id ? next : t))});
  };
  return (
    <Popup anchor={anchor} label={`${label(track)} track`} onClose={onClose}>
      {item('align-left', 'Rename…', () => setRenaming(true))}
      <div className="cc-track-colours" role="group" aria-label="Track colour">
        <span>Track colour</span>
        <div>
          <button type="button" className="cc-swatch none" aria-label="Default colour" aria-pressed={!track.color} data-tooltip="Default" onClick={() => colour(null)}>
            <Icon name="x" />
          </button>
          {LABELS.map(([value, name, hex]) => (
            <button
              key={value}
              type="button"
              className="cc-swatch"
              aria-label={`${name} track`}
              aria-pressed={track.color === value}
              data-tooltip={name}
              style={{background: hex}}
              onClick={() => colour(value)}
            />
          ))}
        </div>
      </div>
      <hr role="separator" />
      {item('film', 'Add picture track', () => apply(addTrack(project, 'overlay', track)))}
      {item('captions', 'Add text track', () => apply(addTrack(project, 'text')))}
      {item('music', 'Add audio track', () => apply(addTrack(project, 'audio')))}
      <hr role="separator" />
      {item('volume-2', 'Mixer…', () => {
        onClose();
        onMixer();
      })}
      {item('trash-2', main ? 'The main track stays' : clips ? `Delete track and its ${clips} clip${clips > 1 ? 's' : ''}` : 'Delete track', () => apply(removeTrack(project, track.id)), {
        danger: true,
        disabled: main,
      })}
    </Popup>
  );
}

/** The mixer: each track with sound, its volume (0 to 200%) and mute, as the details panel's rows. A volume is
 *  saved when the slider is let go or the number is typed; each change applies at once, so Done just closes. */
export function Mixer({project, onApply, onClose}: {project: Project; onApply: (next: Project) => Promise<boolean>; onClose: () => void}) {
  const sound = project.tracks.filter(t => t.kind !== 'text');
  const [levels, setLevels] = useState<Record<string, number>>({});
  const set = (t: Track, patch: Partial<Track>) => void onApply({...project, tracks: project.tracks.map(x => (x.id === t.id ? {...x, ...patch} : x))});
  return (
    <Modal label="Mixer" onClose={onClose}>
      <Sheet title="Mixer" submit="Done" cancel={null} onCancel={onClose} onSubmit={onClose} className="cc-mixer">
        <p className="cc-sheet-note">Each track's volume, for every clip on it, in the player and the export.</p>
        {sound.map(t => {
          const shown = levels[t.id] ?? Math.round((t.volume ?? 1) * 100);
          const commit = (v: number) => {
            setLevels(l => {
              const {[t.id]: _, ...rest} = l;
              return rest;
            });
            const volume = Math.max(0, Math.min(2, v / 100));
            if (volume !== (t.volume ?? 1)) set(t, {volume: volume === 1 ? undefined : volume});
          };
          return (
            <div className="cc-mix-row" key={t.id} data-mixer-track={t.id}>
              <span className="cc-mix-name" dir="auto">
                {label(t)}
              </span>
              <input
                type="range"
                className="cc-range"
                min={0}
                max={200}
                step={1}
                value={shown}
                style={fill(shown, 0, 200)}
                aria-label={`${label(t)} volume`}
                onChange={e => setLevels(l => ({...l, [t.id]: Number(e.target.value)}))}
                onPointerUp={e => commit(Number((e.target as HTMLInputElement).value))}
                onKeyUp={e => commit(Number((e.target as HTMLInputElement).value))}
              />
              <span className="cc-input-surface cc-sheet-input cc-mix-num">
                <SoftNumber id={`ed-mix-${t.id}`} value={shown} min={0} max={200} step={1} label={`${label(t)} volume in percent`} onCommit={commit} />
                <span aria-hidden="true">%</span>
              </span>
              <button
                type="button"
                className="cc-btn icon sm ghost"
                aria-pressed={!!t.muted}
                aria-label={`${t.muted ? 'Unmute' : 'Mute'} ${label(t)}`}
                data-tooltip={t.muted ? 'Unmute' : 'Mute'}
                onClick={() => set(t, {muted: !t.muted})}
              >
                <Icon name={t.muted ? 'volume-x' : 'volume-2'} />
              </button>
            </div>
          );
        })}
      </Sheet>
    </Modal>
  );
}
