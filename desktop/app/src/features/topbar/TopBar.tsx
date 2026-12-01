// The top bar: menu, project name and save state, the editing mode, and the main actions.
import {Bot, Brain, ChevronDown, Download, Hand, Menu, Redo2, Sparkles, Undo2} from 'lucide-react';
import type {ReactNode} from 'react';
import {IconButton} from '@/ui/components';
import './TopBar.css';

export type Mode = 'manual' | 'mixed' | 'auto';

export function TopBar({projectName, mode, onMode, assistantOpen, onAssistant}: {
  projectName: string;
  mode: Mode;
  onMode: (mode: Mode) => void;
  assistantOpen: boolean;
  onAssistant: () => void;
}) {
  const modes: {id: Mode; label: string; icon: ReactNode; hint: string}[] = [
    {id: 'manual', label: 'Manual', icon: <Hand />, hint: 'You edit; the AI only answers when asked'},
    {id: 'mixed', label: 'Mixed', icon: <Sparkles />, hint: 'You and the AI edit the same timeline; its changes wait for review'},
    {id: 'auto', label: 'Auto', icon: <Bot />, hint: 'The AI edits on its own; you review the result'},
  ];
  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="brand" aria-label="Tempoloom">
          <span className="brand-mark" aria-hidden="true" />
          Tempoloom
        </span>
        <button type="button" className="btn ghost menu-btn">
          <Menu /> Menu
        </button>
        <IconButton label="Undo">
          <Undo2 />
        </IconButton>
        <IconButton label="Redo">
          <Redo2 />
        </IconButton>
      </div>

      <div className="topbar-center">
        <button type="button" className="project-name" title="Switch project">
          {projectName} <ChevronDown />
        </button>
        <span className="save-state">Saved</span>
      </div>

      <div className="topbar-right">
        <div className="mode-switch" role="radiogroup" aria-label="Editing mode">
          {modes.map(m => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} title={m.hint} onClick={() => onMode(m.id)}>
              {m.icon}
              {m.label}
            </button>
          ))}
        </div>
        <IconButton label="Brain">
          <Brain />
        </IconButton>
        <button type="button" className="btn" aria-pressed={assistantOpen} onClick={onAssistant}>
          <Sparkles /> Ask AI
        </button>
        <button type="button" className="btn primary">
          <Download /> Export
        </button>
      </div>
    </header>
  );
}
