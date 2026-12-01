// The inspector: every property of the selected clip, grouped in tabs. Each value can carry keyframes.
import {useState, type ReactNode} from 'react';
import {Diamond} from 'lucide-react';
import {Panel, SliderField, Tabs, type TabItem} from '@/ui/components';
import type {Clip, Media} from '@/types/project';
import './Inspector.css';

type Tab = 'video' | 'audio' | 'speed' | 'animation' | 'colour' | 'ai';

const TABS: TabItem<Tab>[] = [
  {id: 'video', label: 'Video'},
  {id: 'audio', label: 'Audio'},
  {id: 'speed', label: 'Speed'},
  {id: 'animation', label: 'Animation'},
  {id: 'colour', label: 'Colour'},
  {id: 'ai', label: 'AI'},
];

function Section({title, keyframes, children}: {title: string; keyframes?: boolean; children: ReactNode}) {
  return (
    <section className="insp-section">
      <header>
        <h3>{title}</h3>
        {keyframes && (
          <button type="button" className="kf" aria-label={`${title} keyframe`} title="Keyframe">
            <Diamond />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

export function Inspector({clip, media}: {clip: Clip | undefined; media: Media | undefined}) {
  const [tab, setTab] = useState<Tab>('video');
  if (!clip) {
    return (
      <Panel label="Properties" className="inspector" title="Properties">
        <p className="hint">Select a clip to see its properties.</p>
      </Panel>
    );
  }
  return (
    <Panel label="Properties" className="inspector" title={media?.name ?? clip.text ?? 'Clip'}>
      <Tabs items={TABS} value={tab} onChange={setTab} label="Property groups" text />
      {tab === 'video' && (
        <>
          <Section title="Transform" keyframes>
            <SliderField label="Scale" value={100} max={400} unit="%" />
            <SliderField label="Position X" value={0} min={-100} max={100} />
            <SliderField label="Position Y" value={0} min={-100} max={100} />
            <SliderField label="Rotation" value={0} min={-180} max={180} unit="°" />
          </Section>
          <Section title="Blend" keyframes>
            <SliderField label="Opacity" value={100} unit="%" />
          </Section>
        </>
      )}
      {tab === 'audio' && (
        <Section title="Sound" keyframes>
          <SliderField label="Volume" value={100} max={200} unit="%" />
          <SliderField label="Fade in" value={0} max={5} unit="s" />
          <SliderField label="Fade out" value={0} max={5} unit="s" />
        </Section>
      )}
      {tab === 'speed' && (
        <Section title="Speed">
          <SliderField label="Speed" value={100} min={10} max={1000} unit="%" />
        </Section>
      )}
      {tab === 'animation' && (
        <Section title="Keyframe graph">
          <div className="graph-placeholder" aria-label="Keyframe graph">
            <svg viewBox="0 0 240 90" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 80 C60 80 70 15 120 15 S190 50 240 50" />
            </svg>
          </div>
          <p className="hint">Drag keyframes in time and value; double-click to add or remove.</p>
        </Section>
      )}
      {tab === 'colour' && (
        <Section title="Adjust" keyframes>
          <SliderField label="Exposure" value={0} min={-100} max={100} />
          <SliderField label="Contrast" value={0} min={-100} max={100} />
          <SliderField label="Saturation" value={0} min={-100} max={100} />
          <SliderField label="Temperature" value={0} min={-100} max={100} />
        </Section>
      )}
      {tab === 'ai' && (
        <Section title="Ask about this clip">
          <p className="hint">Ask the AI to reframe, caption, cut silences, grade to match, or design a visual for what is said here. Its changes come back for review.</p>
        </Section>
      )}
    </Panel>
  );
}
