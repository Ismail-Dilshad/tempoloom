// A note in the brain's own words: written fresh, or changing an item or a lesson (a correction) before it is
// kept. Used by the Brain page and by the lessons to review.
import {useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import type {BrainDomain, BrainDraft, BrainKind} from '@/lib/ipc';

export const KINDS: [BrainKind, string][] = [
  ['preference', 'Preference'],
  ['rule', 'Rule'],
  ['technique', 'Technique'],
  ['style', 'Style'],
  ['principle', 'Principle'],
  ['recipe', 'Recipe'],
  ['avoid', 'Avoid'],
  ['fact', 'Fact'],
];
const DOMAINS: [BrainDomain, string][] = [
  ['editing', 'Editing'],
  ['motion', 'Motion'],
  ['both', 'Both'],
];

/** Writing a note, or changing an item or a lesson before it is saved: a title, what it should know, its
 * subject and kind. `label` names the form (New note, or Change this item when there is a draft). */
export function NoteForm({draft, label, onSave, onCancel}: {draft?: BrainDraft; label?: string; onSave: (d: BrainDraft) => void; onCancel: () => void}) {
  const [title, setTitle] = useState(draft?.title ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const [domain, setDomain] = useState<BrainDomain>(draft?.domain ?? 'editing');
  const [kind, setKind] = useState<BrainKind>(draft?.kind ?? 'preference');
  const ok = title.trim() !== '' && body.trim() !== '';
  // opened in a list, it comes into view
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView?.({block: 'nearest'});
  }, []);
  return (
    <form
      ref={form}
      className="cc-brain-form"
      aria-label={label ?? (draft ? 'Change this item' : 'New note')}
      onSubmit={e => {
        e.preventDefault();
        if (ok) onSave({title, body, domain, kind, tags: draft?.tags});
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <label className="cc-brain-field">
        <span>Title</span>
        <input autoFocus value={title} maxLength={120} dir="auto" placeholder="My brand colour" onChange={e => setTitle(e.target.value)} />
      </label>
      <label className="cc-brain-field">
        <span>What it should know</span>
        <textarea rows={3} value={body} maxLength={4000} dir="auto" placeholder="Titles and lower thirds use #7B5CFF, in Fredoka." onChange={e => setBody(e.target.value)} />
      </label>
      <div className="cc-brain-form-row">
        <div className="cc-brain-seg" role="radiogroup" aria-label="Subject">
          {DOMAINS.map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={domain === id} onClick={() => setDomain(id)}>
              {name}
            </button>
          ))}
        </div>
        <label className="cc-brain-select">
          <select aria-label="Kind" value={kind} onChange={e => setKind(e.target.value as BrainKind)}>
            {KINDS.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" />
        </label>
        <span className="cc-brain-gap" />
        <button type="button" className="cc-btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="cc-btn sm primary" disabled={!ok}>
          {draft ? 'Save' : 'Save note'}
        </button>
      </div>
    </form>
  );
}
