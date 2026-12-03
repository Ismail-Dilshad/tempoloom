// Settings → Brain: what the AI knows about editing and motion. It starts with curated starter knowledge and
// learns only what you approve; here you search it, filter it (each filter says how much it holds), read where
// each thing came from, write your own notes, change or delete anything, pause learning, move it to another
// computer (export and import), or reset it to the starter knowledge. Teaching it is on its own page (Teach).
import {useCallback, useEffect, useRef, useState} from 'react';
import {SearchField} from '@/ui/SearchField';
import {Pills, Row, RowMore, Rows, RowSlot, SetPage, Switch} from './parts';
import {Icon, type IconName} from '@/ui/Icon';
import {KINDS, NoteForm} from './NoteForm';
import {brain, pick, type BrainDraft, type BrainItem, type BrainKind, type BrainSource, type BrainStats} from '@/lib/ipc';

export type Scope = 'all' | 'editing' | 'motion' | 'mine';
const SCOPES: [Scope, string, (s: BrainStats) => number][] = [
  ['all', 'All', s => s.total],
  ['editing', 'Editing', s => s.editing],
  ['motion', 'Motion', s => s.motion],
  ['mine', 'Yours', s => s.learned],
];
const SOURCE_ICON: Record<BrainSource['kind'], IconName> = {starter: 'book-open', note: 'pencil', video: 'film', link: 'link-2', edit: 'layers'};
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

/** `start`: what to show first (Yours, once lessons are saved). `onTeach`: opens Teach. */
export function BrainPage({onNotice, start = 'all', onTeach}: {onNotice: (message: string, bad?: boolean) => void; start?: Scope; onTeach: () => void}) {
  const [scope, setScope] = useState<Scope>(start);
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

  const foot = resetting ? (
    <div className="cc-brain-confirm" role="alertdialog" aria-label="Reset the brain">
      <p>
        <b>Reset the brain?</b> It forgets everything it learned from you and goes back to its starter knowledge. This can’t be undone, so export it first if you
        might want it back.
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
      <button type="button" className="cc-btn sm ghost" onClick={onTeach}>
        <Icon name="graduation-cap" />
        <span>Teach it…</span>
      </button>
      <span className="cc-set-gap" />
      <button type="button" className="cc-btn sm ghost" onClick={() => void exportBrain()}>
        <Icon name="download" />
        <span>Export…</span>
      </button>
      <button type="button" className="cc-btn sm ghost" onClick={() => void importBrain()}>
        <Icon name="upload" />
        <span>Import…</span>
      </button>
      <button type="button" className="cc-btn sm ghost cc-danger" onClick={() => setResetting(true)}>
        <Icon name="rotate-ccw" />
        <span>Reset brain…</span>
      </button>
    </>
  );

  return (
    <SetPage
      title="Brain"
      note="What Ask AI knows about editing and motion. It learns only what you approve."
      className="cc-brain"
      foot={foot}
      aside={
        <Switch
          className="cc-set-aside-switch"
          on={stats ? !stats.paused : true}
          disabled={!stats}
          onChange={() => stats && void run(() => brain.pause(!stats.paused), stats.paused ? 'Learning is on' : 'Learning paused')}
        >
          <span className="cc-set-switch-text">
            <b>Learning</b>
            <small>{!stats ? '' : stats.paused ? 'Paused' : 'On'}</small>
          </span>
        </Switch>
      }
    >
      <div className="cc-set-tools">
        <SearchField className="cc-set-search" value={query} label="Search the brain" onChange={e => setQuery(e.target.value)} />
        <Pills label="Show" value={scope} onChange={setScope} options={SCOPES.map(([id, label, count]) => ({id, label, count: stats ? count(stats) : undefined}))} />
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
          <span>New note</span>
        </button>
      </div>

      <div className="cc-set-scroll">
        {editing === 'new' && <NoteForm onSave={save} onCancel={() => setEditing(null)} />}
        {items === null ? null : items.length === 0 ? (
          <div className="cc-set-empty">
            <p>{query ? `Nothing in the brain matches “${query.trim()}”.` : scope === 'mine' ? 'Nothing from you yet. Write a note, or teach it from a video you like.' : 'Nothing here.'}</p>
            {!query && scope === 'mine' && (
              <button type="button" className="cc-btn sm" onClick={onTeach}>
                <Icon name="graduation-cap" />
                <span>Teach it</span>
              </button>
            )}
          </div>
        ) : (
          <Rows label="Knowledge">
            {items.map(it =>
              editing === it.id ? (
                <RowSlot key={it.id}>
                  <NoteForm draft={it} onSave={save} onCancel={() => setEditing(null)} />
                </RowSlot>
              ) : (
                <Row
                  key={it.id}
                  open={open === it.id}
                  onToggle={() => setOpen(open === it.id ? null : it.id)}
                  mark={SOURCE_ICON[it.source.kind]}
                  markOn={it.source.kind !== 'starter'}
                  title={it.title}
                  caption={it.body}
                  tag={kindName(it.kind)}
                >
                  <RowMore className="cc-brain-more">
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
                  </RowMore>
                </Row>
              ),
            )}
          </Rows>
        )}
      </div>
    </SetPage>
  );
}
