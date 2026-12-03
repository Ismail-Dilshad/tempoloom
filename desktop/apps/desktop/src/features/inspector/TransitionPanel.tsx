// The details of a selected cut, in the details panel's design (parts.tsx): its transition and how long it takes
// (0.2 to 2 s). Choosing, removing or using a transition on every cut is the library's Transitions tab.
import {useEffect, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {AUDIO_TRANSITIONS, LENGTH, TRANSITIONS} from '@/features/player/transitions';
import {Panel, Section, fill} from './parts';
import type {Clip} from '@/types/project';

interface Props {
  /** The clip after the cut (the transition is its `trans`). */
  clip: Clip;
  /** Shows a length while the slider moves (null: back to the saved one), and saves one. */
  onPreview: (clip: Clip | null) => void;
  onLength: (dur: number) => void;
}

export function TransitionPanel({clip, onPreview, onLength}: Props) {
  const tr = clip.trans;
  const [dur, setDur] = useState(tr?.dur ?? LENGTH.initial);
  useEffect(() => setDur(tr?.dur ?? LENGTH.initial), [tr?.dur]);
  const name = tr && [...TRANSITIONS, ...AUDIO_TRANSITIONS].find(([id]) => id === tr.type)?.[1];
  const commit = (v: number) => {
    onPreview(null);
    if (tr && v !== tr.dur) onLength(v);
  };
  return (
    <Panel title="Transition">
      <div className="cc-props-body">
        {tr ? (
          <Section title={name ?? 'Transition'}>
            <div className="cc-row">
              <label htmlFor="ed-trd">Length</label>
              <input
                type="range"
                id="ed-trd"
                className="cc-range"
                style={fill(dur, LENGTH.min, LENGTH.max)}
                min={LENGTH.min}
                max={LENGTH.max}
                step={LENGTH.step}
                value={dur}
                onChange={e => {
                  const v = Number(e.target.value);
                  setDur(v);
                  onPreview({...clip, trans: {...tr, dur: v}});
                }}
                onPointerUp={e => commit(Number((e.target as HTMLInputElement).value))}
                onKeyUp={e => commit(Number((e.target as HTMLInputElement).value))}
              />
              <span className="cc-input-surface cc-num cc-num-read">
                <b data-trd="">{dur.toFixed(1)}</b>
                <i>s</i>
              </span>
              <span aria-hidden="true" />
            </div>
          </Section>
        ) : (
          <p className="cc-empty-note">
            <Icon name="blend" />
            <span>Choose a transition for this cut in the library's Transitions.</span>
          </p>
        )}
      </div>
    </Panel>
  );
}
