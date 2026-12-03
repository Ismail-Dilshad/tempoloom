// The Ask AI panel in CuteCut's design (base.css): a Fredoka title with New chat, the chat list and Close; a
// quiet start with ideas, then the chat's messages; and one soft prompt box (Enter sends, Shift+Enter adds a
// line) whose + adds references: the selected clips, the playhead's time or media from the project, shown as
// chips on the message. Chats are kept for each project (chats.ts). The AI answers in the chat as it writes
// (answers.ts; Settings → AI Models chooses who answers), with Stop, Retry and what the brain lent each answer; when it
// cannot answer yet, the panel says why and opens Settings → AI Models. It advises for now: it cannot change the edit.
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {AiResizer} from '@/features/layout/Resizers';
import {timecode} from '@/lib/time';
import {ai, brain, type AiStatus} from '@/lib/ipc';
import {ask, stop} from './answers';
import {Answer} from './Answer';
import type {Id, MediaKind, Project} from '@/types/project';
import {refKey, useChats, type Chat, type Message, type Reference} from './chats';

const IDEAS = ['How can I make my opening hook stronger?', 'Is my pacing too slow anywhere?', 'Caption ideas that fit my brand'];
/** Settings → AI Models saved something: the panel asks who answers again. */
export const AI_CHANGED = 'cutecut-ai-changed';
const MAX_PROMPT = 160; // the prompt box grows with its text up to this height, then scrolls

/** When a chat last changed, in a few words. */
export function ago(at: number, now = Date.now()) {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
}

const MEDIA_ICON: Record<MediaKind, IconName> = {video: 'film', image: 'image', audio: 'music'};
const refIcon = (r: Reference): IconName => (r.kind === 'media' ? (MEDIA_ICON[r.media] ?? 'film') : r.kind === 'clips' ? 'layers' : 'flag');

interface Props {
  project: Project;
  /** The clips chosen on the timeline. */
  selection: Id[];
  /** Where the playhead is now (seconds). */
  playhead: () => number;
  onClose: () => void;
  /** Says what happened (saved to the brain, or why not). */
  onNotice?: (message: string, bad?: boolean) => void;
  /** Opens Settings → AI Models. */
  onSettings?: () => void;
}

export function Assistant({project, selection, playhead, onClose, onNotice, onSettings}: Props) {
  const {chats, active, draft, refs, open, newChat, choose, remove, setDraft, addRef, removeRef, send, drop} = useChats();
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [listAt, setListAt] = useState<HTMLElement | null>(null);
  const [addAt, setAddAt] = useState<HTMLElement | null>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const chat = chats.find(c => c.id === active) ?? null;

  useEffect(() => open(project.id), [open, project.id]);

  // who answers (again when Settings → AI Models changes it)
  useEffect(() => {
    let live = true;
    const check = () =>
      void ai
        .status()
        .then(s => live && setStatus(s))
        .catch(e => live && setStatus({provider: 'ollama', ready: false, model: null, local: true, problem: String(e), models: []}));
    check();
    window.addEventListener(AI_CHANGED, check);
    return () => {
      live = false;
      window.removeEventListener(AI_CHANGED, check);
    };
  }, []);
  const writing = chat?.messages.find(m => m.state === 'writing') ?? null;
  // a message sent before the AI could answer (it was not set up yet) still waits for its answer
  const last = chat?.messages.at(-1);
  const unanswered = !!status?.ready && !writing && !!last && (last.role ?? 'user') === 'user';

  // the prompt box fits its text
  useLayoutEffect(() => {
    const box = prompt.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, MAX_PROMPT)}px`;
  }, [draft]);

  // the newest message in view
  useLayoutEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat?.messages.length, active, writing?.text.length]);

  const focusPrompt = () => requestAnimationFrame(() => prompt.current?.focus());
  const answer = (chatId: string | null) => {
    if (chatId && status?.ready) void ask(chatId, {selection, playhead: playhead()});
  };
  const submit = () => {
    if (!draft.trim() || writing) return;
    send(draft);
    answer(useChats.getState().active);
    focusPrompt();
  };

  return (
    <aside className="panel cc cc-ai" id="panel" aria-labelledby="panel-title" data-embedded="">
      <AiResizer />
      <header className="cc-ai-head">
        <h2 id="panel-title" className="cc-title" dir="auto">
          Ask AI
        </h2>
        {status?.ready && status.model && (
          <button
            type="button"
            className="cc-ai-model"
            data-local={status.local ? '' : undefined}
            aria-label={`Answers from ${status.model}, ${status.local ? 'on this computer' : 'online'}. Change in Settings`}
            data-tooltip={status.local ? 'Answers on this computer' : 'Answers online'}
            onClick={onSettings}
          >
            <Icon name={status.local ? 'monitor' : 'cloud'} />
            <span>{status.model}</span>
          </button>
        )}
        <span className="cc-ai-gap" />
        <button
          type="button"
          className="cc-btn icon sm ghost"
          aria-label="Chats"
          data-tooltip="Chats"
          aria-haspopup="dialog"
          aria-expanded="false"
          disabled={!chats.length}
          onClick={e => setListAt(listAt ? null : e.currentTarget)}
        >
          <Icon name="history" />
        </button>
        <button
          type="button"
          className="cc-btn icon sm ghost"
          aria-label="New chat"
          data-tooltip="New chat"
          disabled={!chat && !draft && !refs.length}
          onClick={() => {
            newChat();
            focusPrompt();
          }}
        >
          <Icon name="plus" />
        </button>
        <button type="button" className="cc-btn icon sm ghost" aria-label="Close the panel" data-tooltip="Close the panel" onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      {listAt && (
        <ChatList
          anchor={listAt}
          chats={chats}
          active={active}
          onChoose={id => {
            choose(id);
            setListAt(null);
            focusPrompt();
          }}
          onRemove={id => {
            // a chat deleted while it is answered stops its answer
            chats.find(c => c.id === id)?.messages.forEach(m => m.state === 'writing' && stop(m.id));
            remove(id);
          }}
          onClose={refocus => {
            setListAt(null);
            if (refocus) listAt.focus();
          }}
        />
      )}

      <div className="cc-ai-log" ref={log} aria-live="polite">
        {chat ? (
          <>
            <ol className="cc-ai-thread" aria-label="Messages">
              {chat.messages.map(m =>
                m.role === 'assistant' ? (
                  <Answer
                    key={m.id}
                    m={m}
                    local={status?.local ?? true}
                    onRetry={
                      m.state === 'failed' && !writing && status?.ready
                        ? () => {
                            drop(m.id);
                            answer(chat.id);
                          }
                        : undefined
                    }
                    copy={<CopyButton text={m.text} />}
                  />
                ) : (
                  <UserMessage key={m.id} m={m} tools={<RememberButton text={m.text} onNotice={onNotice} />} copy={<CopyButton text={m.text} />} />
                ),
              )}
            </ol>
            {unanswered && (
              <button type="button" className="cc-btn sm cc-ai-ask" onClick={() => answer(chat.id)}>
                <Icon name="sparkles" />
                <span>Answer this</span>
              </button>
            )}
            {status && !status.ready && <NotReady status={status} onSettings={onSettings} />}
          </>
        ) : (
          <div className="cc-ai-start">
            <span className="cc-ai-start-icon" aria-hidden="true">
              <Icon name="sparkles" />
            </span>
            <h3>What are you working on?</h3>
            <p>It sees your timeline and Media, and knows what’s in the brain. It advises for now; the edits stay yours.</p>
            <div className="cc-ai-ideas" role="group" aria-label="Ideas to start with">
              {IDEAS.map(idea => (
                <button
                  key={idea}
                  type="button"
                  className="cc-ai-idea"
                  onClick={() => {
                    setDraft(idea);
                    focusPrompt();
                  }}
                >
                  {idea}
                </button>
              ))}
            </div>
            {status && !status.ready && <NotReady status={status} onSettings={onSettings} />}
          </div>
        )}
      </div>

      <form
        className="cc-input-surface cc-ai-compose"
        onSubmit={e => {
          e.preventDefault();
          submit();
        }}
      >
        {refs.length > 0 && (
          <ul className="cc-ai-refs" aria-label="References">
            {refs.map(r => (
              <li key={refKey(r)}>
                <RefChip r={r} onRemove={() => removeRef(refKey(r))} />
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={prompt}
          rows={1}
          maxLength={4000}
          dir="auto"
          aria-label="Tell the AI what to do"
          placeholder={chat ? 'Write a message…' : 'Ask about your edit…'}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="cc-ai-compose-bar">
          <button
            type="button"
            className="cc-btn icon sm ghost cc-ai-add"
            aria-label="Add a reference"
            data-tooltip="Add a reference"
            aria-haspopup="menu"
            aria-expanded="false"
            onClick={e => setAddAt(addAt ? null : e.currentTarget)}
          >
            <Icon name="plus" />
          </button>
          {writing ? (
            <button type="button" className="cc-btn icon sm cc-ai-send cc-ai-stop" aria-label="Stop" data-tooltip="Stop the answer" onClick={() => stop(writing.id)}>
              <Icon name="square" />
            </button>
          ) : (
            <button type="submit" className="cc-btn icon sm primary cc-ai-send" aria-label="Send" data-tooltip="Send (Enter)" disabled={!draft.trim()}>
              <Icon name="send" />
            </button>
          )}
        </div>
      </form>
      {addAt && (
        <AddMenu
          anchor={addAt}
          project={project}
          selection={selection}
          playhead={playhead}
          onAdd={r => {
            addRef(r);
            setAddAt(null);
            focusPrompt();
          }}
          onClose={refocus => {
            setAddAt(null);
            if (refocus) addAt.focus();
          }}
        />
      )}
    </aside>
  );
}

/** A message of yours: what it points at, its words, and (on hover) Remember this and Copy. */
function UserMessage({m, tools, copy}: {m: Message; tools: ReactNode; copy: ReactNode}) {
  return (
    <li className="cc-ai-msg">
      {m.refs?.length ? (
        <span className="cc-ai-refs">
          {m.refs.map(r => (
            <RefChip key={refKey(r)} r={r} />
          ))}
        </span>
      ) : null}
      <p dir="auto">{m.text}</p>
      <span className="cc-ai-msg-tools">
        {tools}
        {copy}
      </span>
    </li>
  );
}

/** Why the AI cannot answer yet, and the way to set it up. */
function NotReady({status, onSettings}: {status: AiStatus; onSettings?: () => void}) {
  return (
    <div className="cc-ai-wait" role="status">
      <Icon name="sparkles" />
      <span>
        <b>The AI can’t answer yet.</b> {status.problem ?? 'Choose who answers in Settings → AI Models.'} Your messages are kept in the chat.
      </span>
      {onSettings && (
        <button type="button" className="cc-btn sm" onClick={onSettings}>
          Set up the AI
        </button>
      )}
    </div>
  );
}

/** A reference as a soft chip: its kind's icon and its name, with a way to take it off before sending. */
function RefChip({r, onRemove}: {r: Reference; onRemove?: () => void}) {
  return (
    <span className="cc-ai-ref" data-kind={r.kind}>
      <Icon name={refIcon(r)} />
      <span className="cc-ai-ref-name" dir="auto">
        {r.name}
      </span>
      {onRemove && (
        <button type="button" className="cc-ai-ref-x" aria-label={`Remove ${r.name}`} onClick={onRemove}>
          <Icon name="x" />
        </button>
      )}
    </span>
  );
}

/** What a message can point at: the selected clips, the playhead's time, or any media in the project. */
function AddMenu({
  anchor,
  project,
  selection,
  playhead,
  onAdd,
  onClose,
}: {
  anchor: HTMLElement;
  project: Project;
  selection: Id[];
  playhead: () => number;
  onAdd: (r: Reference) => void;
  onClose: (refocus: boolean) => void;
}) {
  const clips = project.clips.filter(c => selection.includes(c.id));
  const nameOf = (id?: Id) => project.media.find(m => m.id === id)?.name;
  const clipsName = clips.length === 1 ? (nameOf(clips[0]?.media) ?? clips[0]?.text ?? 'Clip') : `${clips.length} clips`;
  const at = playhead();
  const time = timecode(at, project.fps);
  const item = (icon: IconName, label: string, r: Reference | null, key?: string) => (
    <button key={key} type="button" className="pop-item" role="menuitem" disabled={!r} onClick={() => r && onAdd(r)}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
  return (
    <Popup anchor={anchor} label="Add a reference" align="start" onClose={onClose}>
      {item('layers', clips.length > 1 ? `${clips.length} selected clips` : 'Selected clip', clips.length ? {kind: 'clips', ids: clips.map(c => c.id), name: clipsName} : null)}
      {item('flag', `Playhead at ${time}`, {kind: 'time', at, name: time})}
      <hr role="separator" />
      <p className="pop-head">Media</p>
      <div className="cc-ai-add-media">
        {project.media.length
          ? project.media.map(m => item(MEDIA_ICON[m.kind] ?? 'film', m.name, {kind: 'media', id: m.id, name: m.name, media: m.kind}, m.id))
          : item('image', 'No media yet', null)}
      </div>
    </Popup>
  );
}

/** A note's title from a message: its first line, cut at a word to about 60 letters. */
export function noteTitle(text: string): string {
  const line = text.trim().split(/\r?\n/)[0]!.trim();
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60).trimEnd()}…`;
}

/** Keeps what you wrote as a note in the brain (a preference of yours), so the AI remembers it. */
function RememberButton({text, onNotice}: {text: string; onNotice?: (message: string, bad?: boolean) => void}) {
  const [saved, setSaved] = useState(false);
  return (
    <button
      type="button"
      className="cc-btn icon sm ghost"
      aria-label={saved ? 'Remembered' : 'Remember this'}
      data-tooltip={saved ? 'In the brain' : 'Remember this'}
      disabled={saved}
      onClick={() =>
        void brain
          .add({title: noteTitle(text), body: text.trim(), domain: 'both', kind: 'preference', tags: ['ask-ai']})
          .then(() => {
            setSaved(true);
            onNotice?.('Saved to the brain');
          })
          .catch(e => onNotice?.(`Could not save it to the brain: ${e instanceof Error ? e.message : String(e)}`, true))
      }
    >
      <Icon name={saved ? 'check' : 'brain'} />
    </button>
  );
}

function CopyButton({text}: {text: string}) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="cc-btn icon sm ghost"
      aria-label={done ? 'Copied' : 'Copy message'}
      data-tooltip={done ? 'Copied' : 'Copy'}
      onClick={() => {
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        setDone(true);
      }}
    >
      <Icon name={done ? 'check' : 'copy'} />
    </button>
  );
}

/** The project's chats, newest first: pick one to go back to it, or delete it. */
function ChatList({
  anchor,
  chats,
  active,
  onChoose,
  onRemove,
  onClose,
}: {
  anchor: HTMLElement;
  chats: Chat[];
  active: string | null;
  onChoose: (id: string) => void;
  onRemove: (id: string) => void;
  onClose: (refocus: boolean) => void;
}) {
  useEffect(() => {
    if (!chats.length) onClose(true);
  }, [chats.length, onClose]);
  return (
    <Popup anchor={anchor} label="Chats" role="dialog" align="end" onClose={onClose}>
      <div className="cc cc-ai-list">
        <p className="cc-ai-list-head">Chats</p>
        <ul>
          {chats.map(c => (
            <li key={c.id} className="cc-ai-row" aria-current={c.id === active ? 'true' : undefined}>
              <button type="button" className="cc-ai-row-open" onClick={() => onChoose(c.id)}>
                <span className="cc-ai-row-title" dir="auto">
                  {c.title}
                </span>
                <span className="cc-ai-row-meta">
                  <span>{ago(c.at)}</span>
                  <span>{`${c.messages.length} ${c.messages.length === 1 ? 'message' : 'messages'}`}</span>
                </span>
              </button>
              <button type="button" className="cc-btn icon sm ghost cc-ai-row-delete" aria-label={`Delete “${c.title}”`} data-tooltip="Delete chat" onClick={() => onRemove(c.id)}>
                <Icon name="trash-2" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Popup>
  );
}
