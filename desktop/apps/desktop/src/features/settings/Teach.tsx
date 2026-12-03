// Teaching the brain from a video (Settings → Brain): paste a link or choose a file. A link is looked up first
// (what it is, who made it, how long and big it is, its licence), then fetched as a small copy; the video is
// studied on this computer (its cuts, colour and sound) and what it noticed comes back as lessons. Learn from
// this edit reads your own project for your habits instead. You tick the lessons to keep, can change any first
// (a correction), and only those are saved. Learning paused turns all of this off.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {NoteForm} from './NoteForm';
import {brain, pick, teach, type BrainDraft, type Lesson, type LinkInfo, type TeachMaterial, type TeachStage, type Taught} from '@/lib/ipc';

export type TeachState =
  | {phase: 'idle'}
  | {phase: 'looking'; url: string}
  | {phase: 'preview'; info: LinkInfo}
  | {phase: 'studying'; name: string; stage: TeachStage; percent: number | null; link: boolean}
  | {phase: 'review'; taught: Taught; keep: boolean[]; changing: number | null};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

/** 3:05, or 1:02:05. */
export function clock(s: number): string {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
/** 81 MB, 1.2 GB. */
export function bytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

/** The teaching: where it is, and what you can do next. */
export function useTeach(onNotice: (message: string, bad?: boolean) => void, onLearned: () => void) {
  const [state, setState] = useState<TeachState>({phase: 'idle'});
  const asked = useRef(0);

  useEffect(
    () =>
      teach.onProgress(p =>
        setState(s => (s.phase === 'studying' ? {...s, stage: p.stage, percent: p.stage === 'download' ? (p.percent ?? s.percent) : null} : s)),
      ),
    [],
  );

  const fail = useCallback(
    (e: unknown) => {
      const why = message(e);
      if (why !== 'cancelled') onNotice(capital(why), true);
    },
    [onNotice],
  );

  const study = useCallback(
    async (material: TeachMaterial, name: string) => {
      const ask = ++asked.current;
      const link = material.kind === 'link';
      setState({phase: 'studying', name, stage: link ? 'download' : 'picture', percent: link ? 0 : null, link});
      try {
        const taught = await teach.study(material);
        if (ask !== asked.current) return;
        if (!taught.lessons.length) {
          onNotice(`Nothing clear to learn from ${taught.name}`);
          setState({phase: 'idle'});
        } else setState({phase: 'review', taught, keep: taught.lessons.map(() => true), changing: null});
      } catch (e) {
        if (ask !== asked.current) return;
        setState({phase: 'idle'});
        fail(e);
      }
    },
    [fail, onNotice],
  );

  return {
    state,
    /** Looks a pasted link up (nothing is fetched yet). */
    lookUp: async (url: string) => {
      const ask = ++asked.current;
      setState({phase: 'looking', url});
      try {
        const info = await teach.linkInfo(url.trim());
        if (ask === asked.current) setState({phase: 'preview', info});
      } catch (e) {
        if (ask === asked.current) {
          setState({phase: 'idle'});
          fail(e);
        }
      }
    },
    learnLink: (info: LinkInfo) => void study({kind: 'link', url: info.url}, info.title),
    learnFile: (path: string) => void study({kind: 'file', path}, fileName(path)),
    /** Your own habits, from the project as it is now. */
    learnEdit: async () => {
      const ask = ++asked.current;
      try {
        const taught = await teach.edit();
        if (ask !== asked.current) return;
        if (!taught.lessons.length) onNotice('Nothing clear to learn from this edit yet. Add a few more clips and try again.');
        else setState({phase: 'review', taught, keep: taught.lessons.map(() => true), changing: null});
      } catch (e) {
        if (ask === asked.current) fail(e);
      }
    },
    chooseFile: async () => {
      const path = await pick.teachVideo();
      if (path) void study({kind: 'file', path}, fileName(path));
    },
    cancel: () => {
      asked.current++;
      setState({phase: 'idle'});
      void teach.cancel().catch(() => {});
    },
    toggle: (i: number) => setState(s => (s.phase === 'review' ? {...s, keep: s.keep.map((k, j) => (j === i ? !k : k))} : s)),
    /** Opens a lesson to change (null closes it). */
    changing: (i: number | null) => setState(s => (s.phase === 'review' ? {...s, changing: i} : s)),
    /** Keeps your words for a lesson (and ticks it). Your words are yours: without its key, learning again
     * never replaces it. */
    change: (i: number, draft: BrainDraft) =>
      setState(s =>
        s.phase === 'review'
          ? {
              ...s,
              changing: null,
              keep: s.keep.map((k, j) => (j === i ? true : k)),
              taught: {
                ...s.taught,
                lessons: s.taught.lessons.map((l, j) => (j === i ? {...l, draft: {...draft, tags: (l.draft.tags ?? []).filter(t => !t.startsWith('key:'))}} : l)),
              },
            }
          : s,
      ),
    save: async () => {
      if (state.phase !== 'review') return;
      const chosen = state.taught.lessons.filter((_, i) => state.keep[i]).map(l => l.draft);
      try {
        const n = await brain.learn(chosen, state.taught.source);
        onNotice(`Saved ${n} ${n === 1 ? 'lesson' : 'lessons'} to the brain`);
        setState({phase: 'idle'});
        onLearned();
      } catch (e) {
        fail(e);
      }
    },
  };
}
export type Teaching = ReturnType<typeof useTeach>;

/** Where you teach it: paste a link (looked up with Enter or Look up), or choose a video file. */
export function TeachBar({t, paused}: {t: Teaching; paused: boolean}) {
  const [url, setUrl] = useState('');
  const busy = t.state.phase === 'looking' || t.state.phase === 'studying';
  const off = paused || busy;
  const ok = /^https:\/\/\S+\.\S+/.test(url.trim());
  // the link is used once it is being learned from
  const studying = t.state.phase === 'studying' && t.state.link;
  useEffect(() => {
    if (studying) setUrl('');
  }, [studying]);
  return (
    <form
      className="cc-teach-bar"
      aria-label="Teach the brain"
      data-off={paused ? '' : undefined}
      onSubmit={e => {
        e.preventDefault();
        if (ok && !off) void t.lookUp(url);
      }}
    >
      <span className="cc-teach-lead">
        <Icon name="sparkles" />
        <span>
          <b>Teach it from a video</b>
          <small>{paused ? 'Turn learning on to teach it' : 'It studies the cuts, colour and sound, then you choose what to keep'}</small>
        </span>
        <button type="button" className="cc-btn sm ghost cc-teach-edit" disabled={off || t.state.phase === 'review'} onClick={() => void t.learnEdit()}>
          <Icon name="layers" />
          <span>Learn from this edit</span>
        </button>
      </span>
      <label className="cc-input-surface cc-field cc-teach-link">
        <Icon name="link-2" />
        <input
          type="url"
          inputMode="url"
          value={url}
          disabled={off}
          placeholder="Paste a link to a video"
          aria-label="Video link"
          spellCheck={false}
          onChange={e => setUrl(e.target.value)}
        />
      </label>
      {t.state.phase === 'looking' ? (
        <button type="button" className="cc-btn sm" onClick={t.cancel}>
          <span className="cc-teach-spin sm" aria-hidden="true" />
          <span>Cancel</span>
        </button>
      ) : (
        <button type="submit" className="cc-btn sm" disabled={!ok || off}>
          Look up
        </button>
      )}
      <button type="button" className="cc-btn sm ghost" disabled={off} onClick={() => void t.chooseFile()}>
        <Icon name="film" />
        <span>Choose a video…</span>
      </button>
    </form>
  );
}

const STAGES: [TeachStage, string][] = [
  ['download', 'Fetching'],
  ['picture', 'Watching'],
  ['sound', 'Listening'],
];

/** The link it found, the study as it runs, or the lessons to review: shown in place of the knowledge. */
export function TeachStageView({t}: {t: Teaching}) {
  const s = t.state;
  if (s.phase === 'preview') return <LinkCard info={s.info} onLearn={() => t.learnLink(s.info)} onCancel={t.cancel} />;
  if (s.phase === 'studying') {
    const stages = s.link ? STAGES : STAGES.slice(1);
    const at = stages.findIndex(x => x[0] === s.stage);
    return (
      <section className="cc-teach-card cc-teach-run" aria-label="Learning" aria-busy="true">
        <header>
          <span className="cc-teach-spin" aria-hidden="true" />
          <span className="cc-teach-what">
            <b dir="auto">{s.name}</b>
            <small>{s.stage === 'download' ? 'Fetching a small copy to study' : s.stage === 'picture' ? 'Finding its cuts and its colour' : 'Measuring its mix and its pauses'}</small>
          </span>
          <button type="button" className="cc-btn sm ghost" onClick={t.cancel}>
            Cancel
          </button>
        </header>
        <ol className="cc-teach-steps">
          {stages.map(([id, label], i) => (
            <li key={id} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
              <span className="cc-teach-step-bar">
                <i style={{width: i < at ? '100%' : i === at && id === 'download' && s.percent != null ? `${s.percent}%` : undefined}} />
              </span>
              <span>
                {label}
                {i === at && id === 'download' && s.percent != null ? ` ${Math.round(s.percent)}%` : ''}
              </span>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  if (s.phase === 'review') {
    const n = s.keep.filter(Boolean).length;
    return (
      <section className="cc-teach-card cc-teach-review" aria-label="Lessons to review">
        <header>
          <span className="cc-teach-what">
            <b dir="auto">{s.taught.source.kind === 'edit' ? `Your habits in ${s.taught.name}` : `What it noticed in ${s.taught.name}`}</b>
            <small>Tick what it should remember, and change anything it got wrong. Nothing is saved until you do.</small>
          </span>
        </header>
        <ul className="cc-teach-lessons" aria-label="Lessons">
          {s.taught.lessons.map((l, i) =>
            s.changing === i ? (
              <li key={i}>
                <NoteForm draft={l.draft} label="Change this lesson" onSave={d => t.change(i, d)} onCancel={() => t.changing(null)} />
              </li>
            ) : (
              <LessonRow key={i} lesson={l} on={s.keep[i] ?? false} onToggle={() => t.toggle(i)} onChange={() => t.changing(i)} />
            ),
          )}
        </ul>
        <footer>
          <button type="button" className="cc-btn sm ghost" onClick={t.cancel}>
            Discard
          </button>
          <button type="button" className="cc-btn sm primary" disabled={!n || s.changing !== null} onClick={() => void t.save()}>
            {n ? `Save ${n} to the brain` : 'Choose what to keep'}
          </button>
        </footer>
      </section>
    );
  }
  return null;
}

function LinkCard({info, onLearn, onCancel}: {info: LinkInfo; onLearn: () => void; onCancel: () => void}) {
  const [art, setArt] = useState(Boolean(info.thumbnail));
  const facts = [info.size ? bytes(info.size) : null, info.site].filter(Boolean) as string[];
  return (
    <section className="cc-teach-card cc-teach-link-card" aria-label="Video found">
      <div className="cc-teach-thumb">
        {art && info.thumbnail ? <img src={info.thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setArt(false)} /> : <Icon name="film" />}
        {info.duration ? <span>{clock(info.duration)}</span> : null}
      </div>
      <div className="cc-teach-about">
        <b dir="auto">{info.title}</b>
        {info.creator && <span dir="auto">{info.creator}</span>}
        <ul className="cc-teach-facts" aria-label="About this video">
          {facts.map(f => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        {info.license && <small className="cc-teach-licence">{info.license}</small>}
        <div className="cc-teach-actions">
          <button type="button" className="cc-btn sm ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="cc-btn sm primary" onClick={onLearn}>
            <Icon name="sparkles" />
            <span>Learn from it</span>
          </button>
        </div>
      </div>
    </section>
  );
}

function LessonRow({lesson, on, onToggle, onChange}: {lesson: Lesson; on: boolean; onToggle: () => void; onChange: () => void}) {
  return (
    <li className="cc-teach-lesson" data-on={on ? '' : undefined}>
      <button type="button" className="cc-btn icon sm ghost cc-teach-change" aria-label={`Change ${lesson.draft.title}`} data-tooltip="Change" onClick={onChange}>
        <Icon name="pencil" />
      </button>
      <label>
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="cc-teach-tick" aria-hidden="true">
          <Icon name="check" />
        </span>
        <span className="cc-teach-lesson-text">
          <b dir="auto">{lesson.draft.title}</b>
          <span dir="auto">{lesson.draft.body}</span>
          <small>Measured: {lesson.why}</small>
          {lesson.replaces && <small className="cc-teach-replaces">Replaces “{lesson.replaces}”, learned before</small>}
        </span>
      </label>
    </li>
  );
}
