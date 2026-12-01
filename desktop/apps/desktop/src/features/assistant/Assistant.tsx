// The assistant: Ask AI (a conversation whose edits come back for review), Tools (the MCP servers the AI
// may use, each off until you turn it on), and Brain (what the studio has learned).
import {useState} from 'react';
import {BookOpen, Check, Plug, Send, Sparkles, Undo2, X} from 'lucide-react';
import {Tabs, type TabItem, IconButton} from '@/ui/components';
import {sampleChat, sampleReview, sampleTools} from '@/lib/sample';
import './Assistant.css';

type Tab = 'ask' | 'tools' | 'brain';
const TABS: TabItem<Tab>[] = [
  {id: 'ask', label: 'Ask AI', icon: <Sparkles />},
  {id: 'tools', label: 'Tools', icon: <Plug />},
  {id: 'brain', label: 'Brain', icon: <BookOpen />},
];

export function Assistant({onClose}: {onClose: () => void}) {
  const [tab, setTab] = useState<Tab>('ask');
  return (
    <aside className="panel assistant" aria-label="Assistant">
      <header className="panel-head">
        <Tabs items={TABS} value={tab} onChange={setTab} label="Assistant sections" text />
        <span className="spacer" />
        <IconButton label="Close the assistant" onClick={onClose}>
          <X />
        </IconButton>
      </header>

      {tab === 'ask' && (
        <>
          <div className="panel-body chat" aria-live="polite">
            {sampleChat.map((m, i) => (
              <div key={i} className={`msg ${m.from}`} dir="auto">
                {m.text}
              </div>
            ))}
            <section className="review" aria-label="Changes to review">
              <header>
                <b>Review the changes</b>
                <span>{sampleReview.length} left</span>
              </header>
              <ul>
                {sampleReview.map(r => (
                  <li key={r.id} className={`change ${r.kind}`}>
                    <span className="change-text">
                      <span className="change-name">{r.name}</span>
                      <span className="change-note">{r.note}</span>
                    </span>
                    <IconButton label={`Keep: ${r.name}`}>
                      <Check />
                    </IconButton>
                    <IconButton label={`Undo: ${r.name}`}>
                      <Undo2 />
                    </IconButton>
                  </li>
                ))}
              </ul>
              <footer>
                <button type="button" className="btn">
                  Keep all
                </button>
                <button type="button" className="btn ghost">
                  Undo all
                </button>
              </footer>
            </section>
          </div>
          <form className="compose" onSubmit={e => e.preventDefault()}>
            <label className="visually-hidden" htmlFor="ask">
              Tell the AI what to do
            </label>
            <textarea id="ask" rows={2} dir="auto" placeholder="Say how to edit this video, or what to make…" />
            <div className="compose-bar">
              <span className="hint">It uses your timeline, your media and the tools you turned on.</span>
              <button type="submit" className="icon-btn send" aria-label="Send to the AI">
                <Send />
              </button>
            </div>
          </form>
        </>
      )}

      {tab === 'tools' && (
        <div className="panel-body">
          <p className="hint">The AI can use these tools. Each runs on this computer and is free; nothing starts until you turn it on.</p>
          <ul className="tools">
            {sampleTools.map(t => (
              <li key={t.id}>
                <span className="tool-text">
                  <b>{t.name}</b>
                  <span>{t.area}</span>
                </span>
                <label className="switch">
                  <input type="checkbox" defaultChecked={t.on} aria-label={`Use ${t.name}`} />
                  <span aria-hidden="true" />
                </label>
              </li>
            ))}
          </ul>
          <p className="hint">Agents such as Claude Code, Codex or Gemini CLI can also drive this editor over MCP.</p>
        </div>
      )}

      {tab === 'brain' && (
        <div className="panel-body">
          <p className="hint">What the studio has learned from your edits, feedback and the videos you taught it.</p>
          <ul className="brain">
            {['Pacing: cut on the beat in intros', 'Captions: two lines, bottom third', 'Brand: cyan accent, rounded titles', 'You undo most auto-zooms: use fewer'].map(l => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <button type="button" className="btn">
            <BookOpen /> Feed the brain
          </button>
        </div>
      )}
    </aside>
  );
}
