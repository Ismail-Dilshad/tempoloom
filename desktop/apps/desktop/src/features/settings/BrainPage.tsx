// Settings → Brain: what the AI knows about editing and motion. It starts with curated starter knowledge and
// learns only what you approve; here you search it, read where each thing came from, write your own notes,
// change or delete anything, teach it from a video (Teach.tsx), pause learning, move it to another computer
// (export and import), or reset it to the starter knowledge.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {KINDS, NoteForm} from './NoteForm';
import {TeachBar, TeachStageView, useTeach} from './Teach';
import {brain, pick, type BrainDraft, type BrainItem, type BrainKind, type BrainSource, type BrainStats} from '@/lib/ipc';

type Scope = 'all' | 'editing' | 'motion' | 'mine';
const SCOPES: [Scope, string][] = [
  ['all', 'All'],
  ['editing', 'Editing'],
  ['motion', 'Motion'],
  ['mine', 'Yours'],
];
const kindName = (k: BrainKind) => KINDS.find(x => x[0] === k)?.[1] ?? k;

/** Where an item came from, in a few words. */
export function sourceName(s: BrainSource): string {
  switch (s.kind) {
    case 'starter':
      return 'Starter knowledge';
    case 'note':
      return 'Your note';
    case 'video':
      return `From ${s.name}`;
    case 'link': {
      let host = s.url;
      try {
        host = new URL(s.url).hostname.replace(/^www\./, '');
      } catch {
        // keep the text
      }
      return `From ${s.title ?? host}`;
    }
    case 'edit':
      return `From your edit of ${s.project}`;
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `teach`: a video file to learn from as the page opens (Teach the brain… on a library file). */
export function BrainPage({onNotice, teach}: {onNotice: (message: string, bad?: boolean) => void; teach?: string}) {
  const [scope, setScope] = useState<Scope>('all');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<BrainItem[] | null>(null);
  const [stats, setStats] = useState<BrainStats | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** The item being changed, or 'new' for a note being written. */
  const [editing, setEditing] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const ask = ++asked.current;
    try {
      const filter = {query: query.trim() || undefined, domain: scope === 'editing' || scope === 'motion' ? scope : undefined, mine: scope === 'mine'};
      const [list, s] = await Promise.all([brain.list(filter), brain.stats()]);
      if (ask !== asked.current) return; // a newer search answered first
      setItems(list);
      setStats(s);
    } catch (e) {
      if (ask === asked.current) {
        setItems([]);
        onNotice(`Could not read the brain: ${message(e)}`, true);
      }
    }
  }, [query, scope, onNotice]);

  const t = useTeach(onNotice, () => {
    setScope('mine');
    setQuery('');
    void load();
  });
  const started = useRef(false);
  useEffect(() => {
    if (teach && stats && !started.current) {
      started.current = true;
      if (stats.paused) onNotice('Learning is paused. Turn it on to teach the brain.', true);
      else t.learnFile(teach);
    }
  }, [teach, stats, t, onNotice]);
  const teaching = t.state.phase !== 'idle' && t.state.phase !== 'looking';

  // searching waits for a short pause in typing
  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 140 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) onNotice(done);
      await load();
      return true;
    } catch (e) {
      onNotice(capital(message(e)), true);
      return false;
    }
  };

  const save = async (draft: BrainDraft) => {
    const id = editing;
    const ok = await run(() => (id === 'new' ? brain.add(draft) : brain.update(id!, draft)), id === 'new' ? 'Saved to the brain' : 'Changes saved');
    if (ok) setEditing(null);
  };

  const exportBrain = async () => {
    const path = await pick.brainOut();
    if (path) await run(() => brain.exportTo(path), 'Brain exported');
  };
  const importBrain = async () => {
    const path = await pick.brainIn();
    if (!path) return;
    try {
      const n = await brain.importFrom(path);
      onNotice(`Imported ${n} ${n === 1 ? 'item' : 'items'}`);
      await load();
    } catch (e) {
      onNotice(capital(message(e)), true);
    }
  };

  return (
    <div className="cc-set-body cc-brain">
      <header className="cc-brain-head">
        <div>
          <h3>Brain</h3>
          <p className="cc-set-note">What the AI knows about editing and motion. It learns only what you approve, and it is kept on this computer.</p>
        </div>
      </header>

      <div className="cc-brain-stats" aria-label="What the brain holds">
        <div>
          <b>{stats?.total ?? '–'}</b>
          <span>Things it knows</span>
        </div>
        <div>
          <b>{stats?.learned ?? '–'}</b>
          <span>From you</span>
        </div>
        <button
          type="button"
          role="switch"
          className="cc-switch cc-brain-learn"
          aria-checked={stats ? !stats.paused : true}
          disabled={!stats}
          onClick={() => stats && void run(() => brain.pause(!stats.paused), stats.paused ? 'Learning is on' : 'Learning paused')}
        >
          <span className="cc-track" aria-hidden="true" />
          <span>
            <b>Learning</b>
            <small>{stats?.paused ? 'Paused: it keeps what it knows, and takes in nothing new' : 'On: it offers what it learns for you to approve'}</small>
          </span>
        </button>
      </div>

      <TeachBar t={t} paused={stats?.paused ?? false} />

      <div className="cc-brain-tools" hidden={teaching}>
        <label className="cc-field cc-brain-search">
          <Icon name="search" />
          <input type="search" value={query} placeholder="Search the brain" aria-label="Search the brain" onChange={e => setQuery(e.target.value)} />
        </label>
        <div className="cc-brain-scopes" role="radiogroup" aria-label="Show">
          {SCOPES.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={scope === id} onClick={() => setScope(id)}>
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cc-btn sm primary"
          disabled={editing === 'new'}
          onClick={() => {
            setEditing('new');
            setOpen(null);
          }}
        >
          <Icon name="plus" />
          <span>Add a note</span>
        </button>
      </div>

      <div className="cc-brain-list-wrap">
        {teaching && <TeachStageView t={t} />}
        {!teaching && editing === 'new' && <NoteForm onSave={save} onCancel={() => setEditing(null)} />}
        {teaching || items === null ? null : items.length === 0 ? (
          <p className="cc-brain-empty">{query ? `Nothing in the brain matches “${query.trim()}”.` : scope === 'mine' ? 'Nothing from you yet. Add a note to teach it how you like to work.' : 'Nothing here.'}</p>
        ) : (
          <ul className="cc-brain-list" aria-label="Knowledge">
            {items.map(it =>
              editing === it.id ? (
                <li key={it.id}>
                  <NoteForm draft={it} onSave={save} onCancel={() => setEditing(null)} />
                </li>
              ) : (
                <li key={it.id} className="cc-brain-item" data-open={open === it.id ? '' : undefined} data-domain={it.domain}>
                  <button type="button" className="cc-brain-row" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? null : it.id)}>
                    <span className="cc-brain-dot" aria-hidden="true" />
                    <span className="cc-brain-text">
                      <b dir="auto">{it.title}</b>
                      <span className="cc-brain-body" dir="auto">
                        {it.body}
                      </span>
                    </span>
                    <span className="cc-brain-kind">{kindName(it.kind)}</span>
                  </button>
                  {open === it.id && (
                    <footer className="cc-brain-more">
                      <span className="cc-brain-source">
                        {sourceName(it.source)}
                        {it.source.kind === 'link' && (
                          <span className="cc-brain-url" dir="ltr">
                            {it.source.url}
                          </span>
                        )}
                      </span>
                      <button type="button" className="cc-btn sm ghost" onClick={() => setEditing(it.id)}>
                        <Icon name="pencil" />
                        <span>Edit</span>
                      </button>
                      <button type="button" className="cc-btn sm ghost cc-danger" onClick={() => void run(() => brain.remove(it.id), 'Deleted from the brain')}>
                        <Icon name="trash-2" />
                        <span>Delete</span>
                      </button>
                    </footer>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </div>

      <footer className="cc-brain-foot">
        {resetting ? (
          <div className="cc-brain-confirm" role="alertdialog" aria-label="Reset the brain">
            <p>
              <b>Reset the brain?</b> It forgets everything it learned from you and goes back to its starter knowledge. This can’t be undone, so export it first if
              you might want it back.
            </p>
            <button type="button" className="cc-btn sm ghost" onClick={() => setResetting(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="cc-btn sm cc-danger-solid"
              onClick={() =>
                void run(() => brain.reset(), 'The brain is back to its starter knowledge').then(() => {
                  setResetting(false);
                  setScope('all');
                  setQuery('');
                  setOpen(null);
                  setEditing(null);
                })
              }
            >
              Reset brain
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="cc-btn sm ghost" onClick={() => void exportBrain()}>
              <Icon name="download" />
              <span>Export…</span>
            </button>
            <button type="button" className="cc-btn sm ghost" onClick={() => void importBrain()}>
              <Icon name="upload" />
              <span>Import…</span>
            </button>
            <span className="cc-brain-gap" />
            <button type="button" className="cc-btn sm ghost cc-danger" onClick={() => setResetting(true)}>
              <Icon name="rotate-ccw" />
              <span>Reset brain…</span>
            </button>
          </>
        )}
      </footer>
    </div>
  );
}
