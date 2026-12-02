// Paste attributes (Ctrl+Alt+V), as the web editor's edPasteAttrs: a switch per group of settings the copied
// clip has (keyframes off at first), pasted onto every selected clip. Drawn as the shared Sheet (ui/Sheet.tsx).
import {useState} from 'react';
import {Modal} from '@/ui/Modal';
import {Sheet} from '@/ui/Sheet';
import {attrGroups, type AttrGroup} from './tools';
import type {Clip, Project} from '@/types/project';

interface Props {
  project: Project;
  source: Clip;
  /** How many clips are selected. */
  count: number;
  onPaste: (groups: Partial<Record<AttrGroup, boolean>>) => void;
  onClose: () => void;
}

export function PasteAttributes({project, source, count, onPaste, onClose}: Props) {
  const rows = attrGroups(project, source);
  const [on, setOn] = useState<Partial<Record<AttrGroup, boolean>>>(() => Object.fromEntries(rows.map(r => [r.id, r.has && r.id !== 'keyframes'])));
  return (
    <Modal label="Paste attributes" onClose={onClose}>
      <Sheet title="Paste attributes" submit="Paste" onCancel={onClose} onSubmit={() => onPaste(on)} className="cc-paste">
        <p className="cc-sheet-note">
          From the copied clip onto {count} selected clip{count > 1 ? 's' : ''}.
        </p>
        <div className="cc-sheet-switches">
          {rows.map(r => (
            <button
              key={r.id}
              type="button"
              role="switch"
              className="cc-switch"
              data-g={r.id}
              aria-checked={!!on[r.id]}
              disabled={!r.has}
              onClick={() => setOn(o => ({...o, [r.id]: !o[r.id]}))}
            >
              <span className="cc-track" aria-hidden="true" />
              <span>{r.label}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </Modal>
  );
}
