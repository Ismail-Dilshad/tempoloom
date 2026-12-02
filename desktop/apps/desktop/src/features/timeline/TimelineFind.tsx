// Find in timeline (Ctrl+F), as the web editor's: type part of a file name or a text, pick a result, and the
// playhead goes to that clip and selects it.
import {useState} from 'react';
import {Icon} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {timecode} from '@/lib/time';
import type {Clip, Project} from '@/types/project';

/** The clips whose file name or text contains `query` (any case), in time order. */
export function findClips(p: Project, query: string): Clip[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const name = (c: Clip) => (c.text ?? p.media.find(m => m.id === c.media)?.name ?? '').toLowerCase();
  return p.clips.filter(c => name(c).includes(q)).sort((a, b) => a.start - b.start);
}

export function TimelineFind({anchor, project, onPick, onClose}: {anchor: HTMLElement; project: Project; onPick: (c: Clip) => void; onClose: () => void}) {
  const [query, setQuery] = useState('');
  const found = findClips(project, query).slice(0, 30);
  const label = (c: Clip) => c.text ?? project.media.find(m => m.id === c.media)?.name ?? 'Clip';
  return (
    <Popup anchor={anchor} label="Find in timeline" role="dialog" align="end" onClose={onClose}>
      <form
        className="cc ed-find cc-find"
        onSubmit={e => {
          e.preventDefault();
          if (found[0]) {
            onPick(found[0]);
            onClose();
          }
        }}
      >
        <label className="ed-search cc-find-field">
          <Icon name="search" />
          <input autoFocus type="search" placeholder="Find a clip or a text" aria-label="Find in timeline" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        {query.trim() && !found.length && <p className="cc-find-none">Nothing on the timeline matches.</p>}
        {found.map(c => (
          <button
            key={c.id}
            type="button"
            className="pop-item"
            data-found={c.id}
            onClick={() => {
              onPick(c);
              onClose();
            }}
          >
            <Icon name={c.text !== undefined ? 'captions' : 'film'} />
            <span dir="auto">{label(c)}</span>
            <kbd>{timecode(c.start, project.fps)}</kbd>
          </button>
        ))}
      </form>
    </Popup>
  );
}
