// Settings → Teach: show the brain a video and say what to learn from it. Three ways in: a link from almost any
// video site (looked up first: what it is, who made it, how long and big it is, its licence; then fetched as a
// small copy), a video file, or your own edit (your habits in the open project). The video is studied on this
// computer (its cuts, colour and sound); with a prompt ("how the cuts land on the beat"), the AI chosen in
// Settings → AI Models also writes lessons about it from what was measured. You tick the lessons to keep, can
// change any first (a correction), and only those are saved. Learning paused turns all of this off.
//
// The teaching lives in Settings (useTeach), so moving between pages keeps it going.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {NoteForm} from './NoteForm';
import {Line, Panel, Pills, Rows, RowSlot, SetPage, Spinner, Switch} from './parts';
import {brain, pick, teach, type BrainDraft, type Lesson, type LinkInfo, type SignInBrowser, type TeachMaterial, type TeachStage, type Taught} from '@/lib/ipc';

export type TeachState =
  | {phase: 'idle'}
  | {phase: 'looking'; url: string}
  | {phase: 'preview'; info: LinkInfo}
  | {phase: 'studying'; name: string; stage: TeachStage; percent: number | null; link: boolean; asked: boolean}
  | {phase: 'review'; taught: Taught; keep: boolean[]; changing: number | null};

/** What to learn from. */
export type TeachFrom = 'link' | 'file' | 'edit';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
/** Looks like a web address somewhere in what was pasted (the helper finds and checks it). */
export const looksLikeLink = (text: string) => /(https?:\/\/|www\.)\S+\.\S+|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/\S*/i.test(text.trim());
/** The longest prompt (the same limit as the app's). */
export const PROMPT_MOST = 600;

/** Signing in with your browser, for videos that need it: off unless you turn it on (kept on this computer). */
const SIGN_IN_KEY = 'cc-teach-sign-in';
const BROWSER_KEY = 'cc-teach-browser';
export const SIGN_IN_BROWSERS: [SignInBrowser, string][] = [
  ['firefox', 'Firefox'],
  ['chrome', 'Chrome'],
  ['edge', 'Edge'],
  ['brave', 'Brave'],
];
const remembered = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not kept; it still works for now
  }
};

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

/** The teaching: what it learns from, what you asked, where it is, and what you can do next. `file`: a video
 * to start with (Teach the brain… on a library file). */
export function useTeach(onNotice: (message: string, bad?: boolean) => void, onLearned: () => void, file?: string) {
  const [state, setState] = useState<TeachState>({phase: 'idle'});
  const [from, setFrom] = useState<TeachFrom>(file ? 'file' : 'link');
  const [link, setLink] = useState('');
  const [path, setPath] = useState<string | null>(file ?? null);
  const [prompt, setPrompt] = useState('');
  const [signIn, setSignIn] = useState(remembered(SIGN_IN_KEY) === 'on');
  const [browser, setBrowser] = useState<SignInBrowser>(() => {
    const b = remembered(BROWSER_KEY);
    return SIGN_IN_BROWSERS.some(x => x[0] === b) ? (b as SignInBrowser) : 'firefox';
  });
  /** The browser to sign in with now, if signing in is on. */
  const using = signIn ? browser : null;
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

  const review = useCallback(
    (taught: Taught, empty: string) => {
      if (!taught.lessons.length) {
        onNotice(empty);
        setState({phase: 'idle'});
      } else setState({phase: 'review', taught, keep: taught.lessons.map(() => true), changing: null});
    },
    [onNotice],
  );

  const study = useCallback(
    async (material: TeachMaterial, name: string) => {
      const ask = ++asked.current;
      const isLink = material.kind === 'link';
      const words = prompt.trim();
      setState({phase: 'studying', name, stage: isLink ? 'download' : 'picture', percent: isLink ? 0 : null, link: isLink, asked: Boolean(words)});
      try {
        const taught = await teach.study(material, words || undefined);
        if (ask === asked.current) review(taught, `Nothing clear to learn from ${taught.name}`);
      } catch (e) {
        if (ask !== asked.current) return;
        setState({phase: 'idle'});
        fail(e);
      }
    },
    [fail, prompt, review],
  );

  return {
    state,
    from,
    setFrom,
    link,
    setLink,
    path,
    setPath,
    prompt,
    setPrompt: (p: string) => setPrompt(p.slice(0, PROMPT_MOST)),
    signIn,
    setSignIn: (on: boolean) => {
      setSignIn(on);
      remember(SIGN_IN_KEY, on ? 'on' : 'off');
    },
    browser,
    setBrowser: (b: SignInBrowser) => {
      setBrowser(b);
      remember(BROWSER_KEY, b);
    },
    /** Looks the pasted link up (nothing is fetched yet). */
    lookUp: async () => {
      const ask = ++asked.current;
      setState({phase: 'looking', url: link});
      try {
        const info = await teach.linkInfo(link.trim(), using);
        if (ask === asked.current) setState({phase: 'preview', info});
      } catch (e) {
        if (ask === asked.current) {
          setState({phase: 'idle'});
          fail(e);
        }
      }
    },
    learnLink: (info: LinkInfo) => {
      setLink('');
      void study(using ? {kind: 'link', url: info.url, browser: using} : {kind: 'link', url: info.url}, info.title);
    },
    learnFile: () => {
      if (path) void study({kind: 'file', path}, fileName(path));
    },
    /** Your own habits, from the project as it is now. */
    learnEdit: async () => {
      const ask = ++asked.current;
      const words = prompt.trim();
      setState({phase: 'studying', name: 'This edit', stage: words ? 'writing' : 'picture', percent: null, link: false, asked: Boolean(words)});
      try {
        const taught = await teach.edit(words || undefined);
        if (ask === asked.current) review(taught, 'Nothing clear to learn from this edit yet. Add a few more clips and try again.');
      } catch (e) {
        if (ask !== asked.current) return;
        setState({phase: 'idle'});
        fail(e);
      }
    },
    chooseFile: async () => {
      const chosen = await pick.teachVideo();
      if (chosen) setPath(chosen);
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
        setPrompt('');
        if (state.taught.source.kind === 'video') setPath(null);
        onLearned();
      } catch (e) {
        fail(e);
      }
    },
  };
}
export type Teaching = ReturnType<typeof useTeach>;

const FROM: [TeachFrom, string, 'link-2' | 'film' | 'layers'][] = [
  ['link', 'Link', 'link-2'],
  ['file', 'Video file', 'film'],
  ['edit', 'This edit', 'layers'],
];
const SITES = 'YouTube, TikTok, Instagram, Facebook, Dailymotion, Twitch, direct video links and many more sites';

/** Settings → Teach. */
export function TeachPage({t, onNotice}: {t: Teaching; onNotice: (message: string, bad?: boolean) => void}) {
  const [paused, setPaused] = useState<boolean | null>(null);
  useEffect(() => {
    void brain
      .stats()
      .then(s => setPaused(s.paused))
      .catch(() => setPaused(false));
  }, []);
  const s = t.state;
  const working = s.phase === 'studying' || s.phase === 'review';
  const busy = s.phase === 'looking' || s.phase === 'studying';
  const off = Boolean(paused) || busy;
  const linkOk = looksLikeLink(t.link);

  const resume = async () => {
    try {
      await brain.pause(false);
      setPaused(false);
      onNotice('Learning is on');
    } catch (e) {
      onNotice(capital(message(e)), true);
    }
  };

  const go = () => {
    if (off) return;
    if (t.from === 'link' && linkOk) void t.lookUp();
    else if (t.from === 'file') t.learnFile();
    else if (t.from === 'edit') void t.learnEdit();
  };
  const ready = t.from === 'link' ? linkOk : t.from === 'file' ? Boolean(t.path) : true;
  const action = t.from === 'link' ? 'Look up' : t.from === 'file' ? 'Learn from it' : 'Learn from this edit';

  return (
    <SetPage title="Teach" note="Show the brain a video and say what to learn from it. Nothing is kept until you choose." className="cc-teach">

      <div className="cc-set-scroll">
        {paused && (
          <Panel className="cc-set-notice" role="status">
            <Icon name="pause" />
            <p>
              <b>Learning is paused.</b> Turn it on to teach the brain.
            </p>
            <button type="button" className="cc-btn sm primary" onClick={() => void resume()}>
              Turn learning on
            </button>
          </Panel>
        )}

        {!working && (
          <form
            className="cc-teach-compose"
            aria-label="Teach the brain"
            data-off={paused ? '' : undefined}
            onSubmit={e => {
              e.preventDefault();
              go();
            }}
          >
            <Pills
              className="cc-teach-from"
              label="Learn from"
              value={t.from}
              onChange={t.setFrom}
              disabled={busy}
              options={FROM.map(([id, label, icon]) => ({id, label, icon}))}
            />

            {t.from === 'link' && (
              <div className="cc-teach-source">
                <label className="cc-input-surface cc-field cc-teach-link">
                  <Icon name="link-2" />
                  <input
                    type="text"
                    inputMode="url"
                    value={t.link}
                    disabled={off}
                    placeholder="Paste a link to a video"
                    aria-label="Video link"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={e => t.setLink(e.target.value)}
                  />
                  {t.link && !busy && (
                    <button type="button" className="cc-btn icon sm ghost" aria-label="Clear the link" onClick={() => t.setLink('')}>
                      <Icon name="x" />
                    </button>
                  )}
                </label>
                <small className="cc-teach-hint">{SITES}.</small>
                <div className="cc-teach-signin">
                  <Line title="Use my browser’s sign-in" note="For private videos and sites that ask you to sign in, like Vimeo and Reddit.">
                    <Switch label="Use my browser’s sign-in" on={t.signIn} disabled={busy} onChange={t.setSignIn} />
                  </Line>
                  {t.signIn && (
                    <Line
                      title="Browser"
                      note={
                        <>
                          Your sign-in is read from {SIGN_IN_BROWSERS.find(b => b[0] === t.browser)![1]} on this computer only to fetch the video, and never kept.
                          {t.browser === 'firefox' ? ' Sign in to the site in Firefox first.' : ' Close it first; Firefox works most reliably on Windows.'}
                        </>
                      }
                    >
                      <Pills label="Sign in with" value={t.browser} onChange={t.setBrowser} disabled={busy} options={SIGN_IN_BROWSERS.map(([id, label]) => ({id, label}))} />
                    </Line>
                  )}
                </div>
              </div>
            )}
            {t.from === 'file' && (
              <div className="cc-teach-source">
                {t.path ? (
                  <div className="cc-teach-file">
                    <Icon name="film" />
                    <span dir="auto">{fileName(t.path)}</span>
                    <button type="button" className="cc-btn sm ghost" disabled={off} onClick={() => void t.chooseFile()}>
                      Change…
                    </button>
                  </div>
                ) : (
                  <button type="button" className="cc-teach-file cc-teach-choose" disabled={off} onClick={() => void t.chooseFile()}>
                    <Icon name="upload" />
                    <span>Choose a video…</span>
                  </button>
                )}
                <small className="cc-teach-hint">Any video on this computer. It studies up to its first 15 minutes.</small>
              </div>
            )}
            {t.from === 'edit' && (
              <div className="cc-teach-source">
                <p className="cc-teach-file cc-teach-edit-about">
                  <Icon name="layers" />
                  <span>Your habits in the open project: how often you cut, the transitions, text and sound you use.</span>
                </p>
              </div>
            )}

            <label className="cc-set-field cc-teach-prompt">
              <span>
                What should it learn? <i>Optional</i>
              </span>
              <textarea
                rows={3}
                value={t.prompt}
                disabled={off}
                maxLength={PROMPT_MOST}
                placeholder="For example: how the cuts land on the beat, and the warm colour look"
                onChange={e => t.setPrompt(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    go();
                  }
                }}
              />
            </label>
            <footer className="cc-teach-go">
              <small>
                <Icon name="sparkles" />
                {t.prompt.trim()
                  ? 'Your AI in AI Models writes lessons for this from what it measures. It reads the numbers, not the video.'
                  : 'Without a prompt it keeps to what it measures: the cuts, the colour and the sound.'}
              </small>
              {s.phase === 'looking' ? (
                <button type="button" className="cc-btn sm" onClick={t.cancel}>
                  <Spinner small />
                  <span>Cancel</span>
                </button>
              ) : (
                <button type="submit" className="cc-btn primary" disabled={!ready || off || s.phase === 'preview'}>
                  {action}
                </button>
              )}
            </footer>
          </form>
        )}

        <TeachStageView t={t} />

        {s.phase === 'idle' && !paused && (
          <p className="cc-set-footnote">
            The video is studied on this computer, and a fetched copy is deleted afterwards. You review every lesson before anything is
            saved.
          </p>
        )}
      </div>
    </SetPage>
  );
}

const STAGES: [TeachStage, string][] = [
  ['download', 'Fetching'],
  ['picture', 'Watching'],
  ['sound', 'Listening'],
  ['writing', 'Writing'],
];

/** The link it found, the study as it runs, or the lessons to review. */
export function TeachStageView({t}: {t: Teaching}) {
  const s = t.state;
  if (s.phase === 'preview') return <LinkCard info={s.info} onLearn={() => t.learnLink(s.info)} onCancel={t.cancel} />;
  if (s.phase === 'studying') {
    const stages = STAGES.filter(([id]) => (id === 'download' ? s.link : id === 'writing' ? s.asked : s.name !== 'This edit'));
    const at = stages.findIndex(x => x[0] === s.stage);
    const doing =
      s.stage === 'download'
        ? 'Fetching a small copy to study'
        : s.stage === 'picture'
          ? s.name === 'This edit'
            ? 'Reading your project'
            : 'Finding its cuts and its colour'
          : s.stage === 'sound'
            ? 'Measuring its mix and its pauses'
            : 'Your AI is writing lessons for your prompt';
    return (
      <Panel className="cc-teach-run" aria-label="Learning" aria-busy="true">
        <header>
          <Spinner />
          <span className="cc-teach-what">
            <b dir="auto">{s.name}</b>
            <small>{doing}</small>
          </span>
          <button type="button" className="cc-btn sm ghost" onClick={t.cancel}>
            Cancel
          </button>
        </header>
        {stages.length > 1 && (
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
        )}
      </Panel>
    );
  }
  if (s.phase === 'review') {
    const n = s.keep.filter(Boolean).length;
    return (
      <section className="cc-teach-review" aria-label="Lessons to review">
        <header>
          <span className="cc-teach-what">
            <b dir="auto">{s.taught.source.kind === 'edit' ? `Your habits in ${s.taught.name}` : `What it noticed in ${s.taught.name}`}</b>
            <small>Tick what it should remember, and change anything it got wrong. Nothing is saved until you do.</small>
          </span>
        </header>
        {s.taught.prompt && (
          <p className="cc-teach-asked" dir="auto">
            <Icon name="sparkles" />
            <span>
              You asked: <q>{s.taught.prompt}</q>
            </span>
          </p>
        )}
        {s.taught.note && (
          <p className="cc-teach-asked cc-teach-note" role="note">
            <Icon name="info" />
            <span>{s.taught.note}</span>
          </p>
        )}
        <Rows className="cc-teach-lessons" label="Lessons">
          {s.taught.lessons.map((l, i) =>
            s.changing === i ? (
              <RowSlot key={i}>
                <NoteForm draft={l.draft} label="Change this lesson" onSave={d => t.change(i, d)} onCancel={() => t.changing(null)} />
              </RowSlot>
            ) : (
              <LessonRow key={i} lesson={l} on={s.keep[i] ?? false} onToggle={() => t.toggle(i)} onChange={() => t.changing(i)} />
            ),
          )}
        </Rows>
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
    <Panel className="cc-teach-link-card" aria-label="Video found">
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
    </Panel>
  );
}

function LessonRow({lesson, on, onToggle, onChange}: {lesson: Lesson; on: boolean; onToggle: () => void; onChange: () => void}) {
  const byAi = lesson.draft.tags?.includes('asked');
  return (
    <li className="cc-set-entry cc-teach-lesson" data-on={on ? '' : undefined} data-ai={byAi ? '' : undefined}>
      <button type="button" className="cc-btn icon sm ghost cc-teach-change" aria-label={`Change ${lesson.draft.title}`} data-tooltip="Change" onClick={onChange}>
        <Icon name="pencil" />
      </button>
      <label>
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="cc-teach-tick" aria-hidden="true">
          <Icon name="check" />
        </span>
        <span className="cc-teach-lesson-text">
          <b dir="auto">
            {lesson.draft.title}
            {byAi && <span className="cc-teach-ai">AI</span>}
          </b>
          <span dir="auto">{lesson.draft.body}</span>
          <small>{byAi ? capital(lesson.why) : `Measured: ${lesson.why}`}</small>
          {lesson.replaces && <small className="cc-teach-replaces">Replaces “{lesson.replaces}”, learned before</small>}
        </span>
      </label>
    </li>
  );
}
