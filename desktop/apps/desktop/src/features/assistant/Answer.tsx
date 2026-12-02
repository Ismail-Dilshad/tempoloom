// An answer of the AI's in the chat: its words as they are written (paragraphs, lists, bold and code from the
// light formatting models use, drawn as React text, never as HTML), a quiet wait while the model gets going
// (a local model can take a minute to load), what the brain lent it, and Try again and Copy (Stop is in the
// prompt box while it writes).
import {useEffect, useState, type ReactNode} from 'react';
import {Icon} from '@/ui/Icon';
import type {Message} from './chats';

/** How long an answer waits for its first word before saying a local model may be loading (ms). */
const SLOW = 6000;

/** **bold** and `code` in a line of text. */
function inline(text: string, key: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={`${key}-${i}`}>{part.slice(1, -1)}</code>;
    return part;
  });
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** The answer's text as blocks: headings and paragraphs, and lists (numbered when the model numbered them). */
export function Formatted({text}: {text: string}) {
  const blocks: ReactNode[] = [];
  let list: {ordered: boolean; items: string[]} | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      const k = `p${blocks.length}`;
      blocks.push(
        <p key={k} dir="auto">
          {inline(para.join('\n'), k)}
        </p>,
      );
    }
    para = [];
  };
  const flushList = () => {
    if (list) {
      const k = `l${blocks.length}`;
      const items = list.items.map((it, i) => <li key={i}>{inline(it, `${k}-${i}`)}</li>);
      blocks.push(list.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>);
    }
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (/^#{1,4}\s+/.test(line)) {
      flushPara();
      flushList();
      const k = `h${blocks.length}`;
      blocks.push(
        <p key={k} className="cc-ai-heading" dir="auto">
          {inline(line.replace(/^#{1,4}\s+/, ''), k)}
        </p>,
      );
    } else if (BULLET.test(line)) {
      flushPara();
      const ordered = /^\s*\d/.test(line);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = {ordered, items: []};
      }
      list.items.push(line.replace(BULLET, ''));
    } else if (list && /^\s{2,}\S/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return <>{blocks}</>;
}

interface Props {
  m: Message;
  /** The model runs on this computer (it may need to load first). */
  local: boolean;
  onRetry?: () => void;
  copy: ReactNode;
}

export function Answer({m, local, onRetry, copy}: Props) {
  const writing = m.state === 'writing';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!writing || m.text) return setSlow(false);
    const t = setTimeout(() => setSlow(true), SLOW);
    return () => clearTimeout(t);
  }, [writing, m.text]);
  const used = m.used ?? [];
  return (
    <li className="cc-ai-msg cc-ai-answer" data-state={m.state} aria-busy={writing || undefined}>
      <span className="cc-ai-answer-mark" aria-hidden="true">
        <Icon name="sparkles" />
      </span>
      <div className="cc-ai-answer-body">
        {m.text ? (
          <div className="cc-ai-answer-text">
            <Formatted text={m.text} />
          </div>
        ) : writing ? (
          <p className="cc-ai-thinking">
            <span className="cc-ai-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>{slow && local ? 'Loading the model on this computer. The first answer can take a minute.' : 'Thinking…'}</span>
          </p>
        ) : null}
        {m.state === 'failed' && (
          <p className="cc-ai-failed" role="alert">
            <span>{m.error}</span>
            {onRetry && (
              <button type="button" className="cc-btn sm ghost" onClick={onRetry}>
                <Icon name="rotate-ccw" />
                <span>Try again</span>
              </button>
            )}
          </p>
        )}
        {m.state === 'stopped' && <p className="cc-ai-note">Stopped</p>}
        {used.length > 0 && (
          <p className="cc-ai-used" aria-label="From the brain">
            <Icon name="brain" />
            <span>
              From the brain: {used.slice(0, 4).map(u => u.title).join(', ')}
              {used.length > 4 ? ` and ${used.length - 4} more` : ''}
            </span>
          </p>
        )}
        {!writing && m.text && <span className="cc-ai-answer-tools">{copy}</span>}
      </div>
    </li>
  );
}
