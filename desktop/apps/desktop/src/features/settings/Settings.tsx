// Settings (the main menu, or Ctrl+,): one soft window with its pages on the left. AI: who answers in Ask AI.
// Brain: what the AI knows and learns. About: the app's version.
import {useEffect, useState} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {Modal} from '@/ui/Modal';
import {appInfo, type AppInfo} from '@/lib/ipc';
import {APP_NAME} from '@/app/brand';
import {AiPage} from './AiPage';
import {BrainPage} from './BrainPage';

export type Page = 'ai' | 'brain' | 'about';
const PAGES: [Page, string, IconName][] = [
  ['ai', 'AI Models', 'sparkles'],
  ['brain', 'Brain', 'brain'],
  ['about', 'About', 'info'],
];

interface Props {
  onClose: () => void;
  onNotice: (message: string, bad?: boolean) => void;
  /** A video file for the brain to learn from as Settings opens. */
  teach?: string;
  /** The page to open on (the Brain page by default). */
  start?: Page;
}

export function Settings({onClose, onNotice, teach, start}: Props) {
  const [page, setPage] = useState<Page>(teach ? 'brain' : (start ?? 'brain'));
  return (
    <Modal label="Settings" wide onClose={onClose}>
      <div className="cc cc-settings">
        <nav className="cc-set-nav" aria-label="Settings pages">
          <h2 className="cc-title">Settings</h2>
          {PAGES.map(([id, label, icon]) => (
            <button key={id} type="button" className="cc-set-tab" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>
              <Icon name={icon} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <section className="cc-set-page" aria-label={PAGES.find(p => p[0] === page)![1]}>
          <button type="button" className="cc-btn icon sm ghost cc-set-close" aria-label="Close settings" data-tooltip="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
          {page === 'ai' ? <AiPage onNotice={onNotice} /> : page === 'brain' ? <BrainPage onNotice={onNotice} teach={teach} /> : <About />}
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
    <div className="cc-set-body cc-about">
      <img src="/brand/mark.svg" alt="" width={48} height={50} />
      <h3>{APP_NAME}</h3>
      <dl>
        <div>
          <dt>Version</dt>
          <dd>{info?.version ?? '–'}</dd>
        </div>
        <div>
          <dt>Project format</dt>
          <dd>{info?.projectFormat ?? '–'}</dd>
        </div>
      </dl>
      <p className="cc-set-note">Your projects, media and the brain stay on this computer. Ask AI sends only what Settings → AI Models says.</p>
    </div>
  );
}
