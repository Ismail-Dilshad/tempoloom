// The editor window: top bar, library, player, inspector, assistant, timeline and status bar.
// Step 1 draws them from sample data; only view state (selection, open panels, mode) lives here.
import {useState} from 'react';
import {TopBar, type Mode} from '@/features/topbar/TopBar';
import {MediaLibrary} from '@/features/library/MediaLibrary';
import {Player} from '@/features/player/Player';
import {Inspector} from '@/features/inspector/Inspector';
import {Timeline} from '@/features/timeline/Timeline';
import {Assistant} from '@/features/assistant/Assistant';
import {StatusBar} from '@/features/statusbar/StatusBar';
import {sampleProject} from '@/lib/sample';
import './App.css';

const project = sampleProject;
const duration = project.clips.reduce((a, c) => Math.max(a, c.start + c.dur), 0);
// the sample AI request trimmed c1 and added the title c5
const aiMarked = new Set(['c1', 'c5']);

export function App() {
  const [selected, setSelected] = useState<string | undefined>('c2');
  const [assistantOpen, setAssistantOpen] = useState(true);
  const [mode, setMode] = useState<Mode>('mixed');
  const clip = project.clips.find(c => c.id === selected);
  const media = project.media.find(m => m.id === clip?.media);
  const time = 4.2;

  return (
    <div className={`app${assistantOpen ? ' with-assistant' : ''}`}>
      <TopBar projectName={project.name} mode={mode} onMode={setMode} assistantOpen={assistantOpen} onAssistant={() => setAssistantOpen(o => !o)} />
      <main className="workspace">
        <MediaLibrary media={project.media} />
        <Player width={project.width} height={project.height} time={time} duration={duration} />
        <Inspector clip={clip} media={media} />
        {assistantOpen && <Assistant onClose={() => setAssistantOpen(false)} />}
        <Timeline project={project} time={time} selected={selected} onSelect={setSelected} aiMarked={aiMarked} />
      </main>
      <StatusBar fps={project.fps} clips={project.clips.length} />
    </div>
  );
}
