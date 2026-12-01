// The timeline: tracks, clips, the playhead and the edit tools. Clips the AI changed carry a mark
// until you keep or undo them, so manual and automatic edits sit side by side.
import {
  Eye,
  Lock,
  Magnet,
  MousePointer2,
  Scissors,
  SquareSplitHorizontal,
  Trash2,
  Volume2,
  ZoomIn,
  ZoomOut,
  Type,
  AudioLines,
  Clapperboard,
  Layers,
} from 'lucide-react';
import type {ReactNode} from 'react';
import {IconButton} from '@/ui/components';
import type {Clip, Media, Project, TrackKind} from '@/types/project';
import './Timeline.css';

const PX_PER_SECOND = 48;
const TRACK_ICON: Record<TrackKind, ReactNode> = {
  video: <Clapperboard />,
  audio: <AudioLines />,
  text: <Type />,
  overlay: <Layers />,
};

function clipName(clip: Clip, media: Media[]): string {
  return clip.text ?? media.find(m => m.id === clip.media)?.name ?? 'Clip';
}

export function Timeline({project, time, selected, onSelect, aiMarked}: {
  project: Project;
  time: number;
  selected: string | undefined;
  onSelect: (id: string) => void;
  aiMarked: Set<string>;
}) {
  const length = Math.max(30, Math.ceil(project.clips.reduce((a, c) => Math.max(a, c.start + c.dur), 0)) + 6);
  const ticks = Array.from({length: Math.ceil(length / 5) + 1}, (_, i) => i * 5);
  return (
    <section className="timeline" aria-label="Timeline">
      <div className="tl-toolbar" role="toolbar" aria-label="Edit tools">
        <IconButton label="Select" pressed>
          <MousePointer2 />
        </IconButton>
        <IconButton label="Blade (split)">
          <Scissors />
        </IconButton>
        <IconButton label="Split at playhead">
          <SquareSplitHorizontal />
        </IconButton>
        <IconButton label="Delete">
          <Trash2 />
        </IconButton>
        <span className="tl-sep" />
        <IconButton label="Magnetic timeline" pressed>
          <Magnet />
        </IconButton>
        <span className="tl-legend">
          <i className="mark-you" /> You <i className="mark-ai" /> AI, waiting for review
        </span>
        <span className="spacer" />
        <IconButton label="Zoom out">
          <ZoomOut />
        </IconButton>
        <input className="tl-zoom" type="range" aria-label="Zoom" defaultValue={50} />
        <IconButton label="Zoom in">
          <ZoomIn />
        </IconButton>
      </div>

      <div className="tl-body">
        <div className="tl-heads">
          <div className="tl-ruler-spacer" />
          {project.tracks.map(track => (
            <div key={track.id} className={`tl-head ${track.kind}`}>
              <span className="tl-head-icon">{TRACK_ICON[track.kind]}</span>
              <span className="tl-head-name">{track.name ?? track.kind}</span>
              <span className="tl-head-tools">
                <IconButton label={`Lock ${track.name ?? track.kind}`}>
                  <Lock />
                </IconButton>
                <IconButton label={track.kind === 'audio' ? `Mute ${track.name ?? ''}` : `Hide ${track.name ?? ''}`}>
                  {track.kind === 'audio' ? <Volume2 /> : <Eye />}
                </IconButton>
              </span>
            </div>
          ))}
        </div>

        <div className="tl-scroll">
          <div className="tl-content" style={{width: length * PX_PER_SECOND}}>
            <div className="tl-ruler" aria-hidden="true">
              {ticks.map(t => (
                <span key={t} className="tl-tick" style={{left: t * PX_PER_SECOND}}>
                  {`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`}
                </span>
              ))}
            </div>
            {project.tracks.map(track => (
              <div key={track.id} className={`tl-lane ${track.kind}`}>
                {project.clips
                  .filter(c => c.track === track.id)
                  .map(c => (
                    <button
                      key={c.id}
                      type="button"
                      className={`tl-clip ${track.kind}${selected === c.id ? ' sel' : ''}${aiMarked.has(c.id) ? ' ai' : ''}`}
                      style={{left: c.start * PX_PER_SECOND, width: c.dur * PX_PER_SECOND}}
                      onClick={() => onSelect(c.id)}
                      aria-pressed={selected === c.id}
                    >
                      <span className="tl-clip-name">{clipName(c, project.media)}</span>
                      {track.kind === 'audio' && <span className="tl-wave" aria-hidden="true" />}
                    </button>
                  ))}
              </div>
            ))}
            <div className="tl-playhead" style={{left: time * PX_PER_SECOND}} aria-hidden="true" />
          </div>
        </div>
      </div>
    </section>
  );
}
