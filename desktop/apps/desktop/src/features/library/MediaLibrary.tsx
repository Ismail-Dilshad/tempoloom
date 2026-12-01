// The library: media, audio, text, effects, transitions, captions, templates, and what the AI can make.
import {useState} from 'react';
import {AudioLines, Captions, Clapperboard, Image, LayoutTemplate, Music, Plus, Search, Shapes, Sparkles, Type, Wand2} from 'lucide-react';
import {Panel, Tabs, type TabItem} from '@/ui/components';
import type {Media} from '@/types/project';
import './MediaLibrary.css';

type Tab = 'media' | 'audio' | 'text' | 'effects' | 'transitions' | 'captions' | 'templates' | 'generate';

const TABS: TabItem<Tab>[] = [
  {id: 'media', label: 'Media', icon: <Clapperboard />},
  {id: 'audio', label: 'Audio', icon: <Music />},
  {id: 'text', label: 'Text', icon: <Type />},
  {id: 'effects', label: 'Effects', icon: <Wand2 />},
  {id: 'transitions', label: 'Transitions', icon: <Shapes />},
  {id: 'captions', label: 'Captions', icon: <Captions />},
  {id: 'templates', label: 'Templates', icon: <LayoutTemplate />},
  {id: 'generate', label: 'Make', icon: <Sparkles />},
];

const KIND_ICON = {video: <Clapperboard />, audio: <AudioLines />, image: <Image />};

export function MediaLibrary({media}: {media: Media[]}) {
  const [tab, setTab] = useState<Tab>('media');
  return (
    <Panel label="Library" className="library">
      <Tabs items={TABS} value={tab} onChange={setTab} label="Library sections" />
      <div className="library-tools">
        <label className="search">
          <Search aria-hidden="true" />
          <span className="visually-hidden">Search the library</span>
          <input type="search" placeholder="Search media, sounds, effects…" />
        </label>
        <button type="button" className="btn primary">
          <Plus /> Import
        </button>
      </div>
      {tab === 'generate' ? (
        <div className="make">
          <p className="hint">Made on this computer, without paid generation services:</p>
          {['Motion graphics from a script', 'Kinetic titles', 'Charts from numbers', '3D scene in Blender', 'Photo story', 'Screen recording polish'].map(item => (
            <button key={item} type="button" className="make-item">
              <Sparkles /> {item}
            </button>
          ))}
        </div>
      ) : (
        <ul className="media-grid" aria-label="Media">
          {media.map(m => (
            <li key={m.id} className={`media-tile ${m.kind}`}>
              <div className="media-thumb">{KIND_ICON[m.kind]}</div>
              <span className="media-name" title={m.name}>
                {m.name}
              </span>
              {m.duration !== undefined && <span className="media-dur">{m.duration.toFixed(1)}s</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
