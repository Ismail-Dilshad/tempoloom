// Ask AI's chats, kept for each project on this computer: a new chat starts empty and becomes a chat (named
// after its first message) when something is sent; the list switches between them and deletes them. The
// panel can close and open again without losing anything, as the chats live here and not in the panel. An
// answer is a message of the AI's: it grows as it is written, then is done, stopped or failed (answers.ts asks).
import {create} from 'zustand';
import type {AiUsed} from '@/lib/ipc';
import type {MediaKind} from '@/types/project';

/** Something a message points the AI at: media from the project, clips on the timeline, or a moment. The
 *  name is kept with it, so the chat still reads right when the thing is gone. */
export type Reference =
  | {kind: 'media'; id: string; name: string; media: MediaKind}
  | {kind: 'clips'; ids: string[]; name: string}
  | {kind: 'time'; at: number; name: string};

/** One key per thing, so the same reference is not added twice. */
export const refKey = (r: Reference) => (r.kind === 'media' ? `m:${r.id}` : r.kind === 'clips' ? `c:${[...r.ids].sort().join(',')}` : `t:${r.at}`);

export interface Message {
  id: string;
  text: string;
  refs?: Reference[];
  /** When it was sent (milliseconds since 1970). */
  at: number;
  /** Who wrote it (yours when missing, as older chats were kept). */
  role?: 'user' | 'assistant';
  /** An answer: still being written, stopped, or failed (with why). Done when missing. */
  state?: 'writing' | 'stopped' | 'failed';
  error?: string;
  /** What the brain lent the answer. */
  used?: AiUsed[];
}

export interface Chat {
  id: string;
  title: string;
  /** When it last changed, for the list's order. */
  at: number;
  messages: Message[];
}

interface ChatState {
  project: string | null;
  chats: Chat[];
  /** The chat on screen; null: a new, empty chat. */
  active: string | null;
  draft: string;
  /** What the next message points at. */
  refs: Reference[];
  /** Loads a project's chats (once; nothing changes when it is already loaded). */
  open: (project: string) => void;
  newChat: () => void;
  choose: (id: string) => void;
  remove: (id: string) => void;
  setDraft: (text: string) => void;
  addRef: (ref: Reference) => void;
  removeRef: (key: string) => void;
  /** Adds the text to the chat on screen (starting one when there is none) and clears the draft. */
  send: (text: string) => void;
  /** Starts the AI's answer in a chat; returns its id. */
  reply: (chat: string) => string;
  /** More of an answer, as it is written. */
  grow: (answer: string, text: string) => void;
  /** An answer ended: done, stopped (no error, not done) or failed. */
  finish: (answer: string, end: {error?: string | null; used?: AiUsed[]; stopped?: boolean}) => void;
  /** Takes a message away (a failed answer, before trying again). */
  drop: (id: string) => void;
}

const key = (project: string) => `cutecut.ai.chats.${project}`;
const TITLE = 48;
let made = 0;
const uid = () => `${Date.now().toString(36)}-${(made++).toString(36)}`;

const load = (project: string): Chat[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key(project)) ?? '[]');
    // an answer cut off when the window closed is stopped
    return Array.isArray(list)
      ? (list as Chat[]).map(c => ({...c, messages: c.messages.map(m => (m.state === 'writing' ? {...m, state: 'stopped' as const} : m))}))
      : [];
  } catch {
    return [];
  }
};
/** Changes one message, wherever it is. */
const change = (chats: Chat[], id: string, fn: (m: Message) => Message): Chat[] =>
  chats.map(c => (c.messages.some(m => m.id === id) ? {...c, messages: c.messages.map(m => (m.id === id ? fn(m) : m))} : c));
const keep = (project: string | null, chats: Chat[]) => {
  if (!project) return;
  try {
    if (chats.length) localStorage.setItem(key(project), JSON.stringify(chats));
    else localStorage.removeItem(key(project));
  } catch {
    // storage off: the chats last until the window closes
  }
};

/** A chat's name: its first message on one line, shortened. */
export const titleOf = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > TITLE ? `${line.slice(0, TITLE - 1).trimEnd()}…` : line;
};

export const useChats = create<ChatState>()((set, get) => ({
  project: null,
  chats: [],
  active: null,
  draft: '',
  refs: [],
  open: project => {
    if (get().project === project) return;
    set({project, chats: load(project), active: null, draft: '', refs: []});
  },
  newChat: () => set({active: null, draft: '', refs: []}),
  choose: id => set({active: id}),
  remove: id =>
    set(s => {
      const chats = s.chats.filter(c => c.id !== id);
      keep(s.project, chats);
      return {chats, active: s.active === id ? null : s.active};
    }),
  setDraft: draft => set({draft}),
  addRef: ref => set(s => (s.refs.some(r => refKey(r) === refKey(ref)) ? s : {refs: [...s.refs, ref]})),
  removeRef: key => set(s => ({refs: s.refs.filter(r => refKey(r) !== key)})),
  send: raw => {
    const text = raw.trim();
    if (!text) return;
    set(s => {
      const now = Date.now();
      const message: Message = s.refs.length ? {id: uid(), text, at: now, refs: s.refs} : {id: uid(), text, at: now};
      const current = s.chats.find(c => c.id === s.active);
      const chat: Chat = current
        ? {...current, at: now, messages: [...current.messages, message]}
        : {id: uid(), title: titleOf(text), at: now, messages: [message]};
      const chats = [chat, ...s.chats.filter(c => c.id !== chat.id)];
      keep(s.project, chats);
      return {chats, active: chat.id, draft: '', refs: []};
    });
  },
  reply: chatId => {
    const id = uid();
    set(s => ({
      chats: s.chats.map(c => (c.id === chatId ? {...c, messages: [...c.messages, {id, text: '', at: Date.now(), role: 'assistant' as const, state: 'writing' as const}]} : c)),
    }));
    return id;
  },
  // kept on disk when the answer ends, not on every piece
  grow: (answer, text) => set(s => ({chats: change(s.chats, answer, m => ({...m, text: m.text + text}))})),
  finish: (answer, end) =>
    set(s => {
      const chats = change(s.chats, answer, m => {
        const {state: _, error: __, ...rest} = m;
        const used = end.used?.length ? {used: end.used} : {};
        if (end.error) return {...rest, ...used, state: 'failed', error: end.error};
        if (end.stopped) return {...rest, ...used, state: 'stopped'};
        return {...rest, ...used};
      });
      keep(s.project, chats);
      return {chats};
    }),
  drop: id =>
    set(s => {
      const chats = s.chats.map(c => ({...c, messages: c.messages.filter(m => m.id !== id)}));
      keep(s.project, chats);
      return {chats};
    }),
}));
