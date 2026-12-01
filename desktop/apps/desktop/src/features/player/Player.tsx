// The player: the frame (drawn by the GPU compositor from step 4) and the transport controls.
import {Maximize2, Play, Repeat, SkipBack, SkipForward, Volume2} from 'lucide-react';
import type {CSSProperties} from 'react';
import {Panel, IconButton} from '@/ui/components';
import {timecode} from '@/lib/sample';
import './Player.css';

export function Player({width, height, time, duration}: {width: number; height: number; time: number; duration: number}) {
  return (
    <Panel
      label="Player"
      className="player"
      title="Player"
      actions={<span className="player-format">{`${width}×${height}`}</span>}
    >
      <div className="stage">
        {/* the compositor's surface goes here; a still stands in for it */}
        <div className="frame" style={{'--ar': width / height} as CSSProperties} role="img" aria-label="Preview frame">
          <span className="frame-title">Meet Loom</span>
          <span className="safe-area" aria-hidden="true" />
        </div>
      </div>
      <div className="transport">
        <span className="tc">
          <b>{timecode(time)}</b> / {timecode(duration)}
        </span>
        <div className="transport-buttons">
          <IconButton label="Back one frame">
            <SkipBack />
          </IconButton>
          <button type="button" className="play" aria-label="Play">
            <Play />
          </button>
          <IconButton label="Forward one frame">
            <SkipForward />
          </IconButton>
        </div>
        <div className="transport-right">
          <IconButton label="Loop">
            <Repeat />
          </IconButton>
          <IconButton label="Volume">
            <Volume2 />
          </IconButton>
          <IconButton label="Full screen">
            <Maximize2 />
          </IconButton>
        </div>
      </div>
    </Panel>
  );
}
