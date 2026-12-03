// Settings (the main menu, or Ctrl+,): one soft window with its pages on the left. AI Models: who answers in
// Ask AI. Brain: what the AI knows. Teach: teaching it from a video or your edit, with what to learn. About:
// the app's version. A teaching keeps going while you look at other pages; once its lessons are saved, Brain
// opens on what is yours.
import {useEffect, useState} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {Modal} from '@/ui/Modal';
import {appInfo, type AppInfo} from '@/lib/ipc';
import {APP_NAME} from '@/app/brand';
import {AiPage} from './AiPage';
import {BrainPage, type Scope} from './BrainPage';
import {TeachPage, useTeach} from './Teach';
import {SetPage} from './parts';

export type Page = 'ai' | 'brain' | 'teach' | 'about';
const PAGES: [Page, string, IconName][] = [
  ['ai', 'AI Models', 'sparkles'],
  ['brain', 'Brain', 'brain'],
  ['teach', 'Teach', 'graduation-cap'],
  ['about', 'About', 'info'],
];

interface Props {
  onClose: () => void;
  onNotice: (message: string, bad?: boolean) => void;
  /** A video file for the brain to learn from: Settings opens on Teach with it chosen. */
  teach?: string;
  /** The page to open on (the Brain page by default). */
  start?: Page;
}

export function Settings({onClose, onNotice, teach, start}: Props) {
  const [page, setPage] = useState<Page>(teach ? 'teach' : (start ?? 'brain'));
  /** Brain opens on this, and on a new one each time lessons are saved. */
  const [brainView, setBrainView] = useState<{scope: Scope; n: number}>({scope: 'all', n: 0});
  const t = useTeach(
    onNotice,
    () => {
      setBrainView(v => ({scope: 'mine', n: v.n + 1}));
      setPage('brain');
    },
    teach,
  );
  const teaching = t.state.phase === 'studying' || t.state.phase === 'review';
  return (
    <Modal label="Settings" wide onClose={onClose}>
      <div className="cc cc-settings">
        <nav className="cc-set-nav" aria-label="Settings pages">
          <h2 className="cc-title">Settings</h2>
          {PAGES.map(([id, label, icon]) => (
            <button key={id} type="button" className="cc-set-tab" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>
              <Icon name={icon} />
              <span>{label}</span>
              {id === 'teach' && teaching && page !== 'teach' && <i className="cc-set-tab-dot" role="img" aria-label={t.state.phase === 'review' ? 'Lessons to review' : 'Learning'} />}
            </button>
          ))}
        </nav>
        <section className="cc-set-page" aria-label={PAGES.find(p => p[0] === page)![1]}>
          <button type="button" className="cc-btn icon sm ghost cc-set-close" aria-label="Close settings" data-tooltip="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
          {page === 'ai' ? (
            <AiPage onNotice={onNotice} />
          ) : page === 'brain' ? (
            <BrainPage key={brainView.n} onNotice={onNotice} start={brainView.scope} onTeach={() => setPage('teach')} />
          ) : page === 'teach' ? (
            <TeachPage t={t} onNotice={onNotice} />
          ) : (
            <About />
          )}
        </section>
      </div>
    </Modal>
  );
}

function About() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void appInfo()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);
  return (
    <SetPage title="About" className="cc-about">
      <div className="cc-about-app">
        <img src="/brand/mark.svg" alt="" width={40} height={42} />
        <b>{APP_NAME}</b>
      </div>
      <dl className="cc-set-lines">
        <div className="cc-set-line">
          <dt>Version</dt>
          <dd>{info?.version ?? '–'}</dd>
        </div>
        <div className="cc-set-line">
          <dt>Project format</dt>
          <dd>{info?.projectFormat ?? '–'}</dd>
        </div>
      </dl>
      <p className="cc-set-footnote">Your projects, media and the brain stay on this computer. Ask AI sends only what Settings → AI Models says.</p>
    </SetPage>
  );
}
