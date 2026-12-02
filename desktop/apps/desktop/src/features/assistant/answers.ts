// Asking the AI for a chat's answer: what it is told (the chat so far, what the last message points at, the
// clips chosen and the playhead), its answer growing in the chat as it is written, and Stop. The desktop shell
// adds the project and what the brain recalls (ai.rs).
import {ai} from '@/lib/ipc';
import {useChats, type Reference} from './chats';

const stopped = new Set<string>();
let listening = false;

const writing = (id: string) => useChats.getState().chats.some(c => c.messages.some(m => m.id === id && m.state === 'writing'));

/** Hears the answers' pieces and ends (once, for the whole window). */
function listen() {
  if (listening) return;
  listening = true;
  ai.onPiece(p => {
    if (writing(p.id)) useChats.getState().grow(p.id, p.text);
  });
  ai.onDone(p => {
    if (writing(p.id)) useChats.getState().finish(p.id, {error: p.error, used: p.used, stopped: stopped.has(p.id)});
  });
}

/** What a reference is, in words for the AI. */
export function refText(r: Reference): string {
  switch (r.kind) {
    case 'media':
      return `The ${r.media} file "${r.name}" in Media`;
    case 'clips':
      return `${r.ids.length === 1 ? 'The clip' : `${r.ids.length} clips`} ${r.name} (id ${r.ids.join(', ')})`;
    case 'time':
      return `The moment at ${r.name}`;
  }
}

/** Asks for the answer to a chat's last message; returns the answer's id. */
export async function ask(chatId: string, now: {selection: string[]; playhead: number}): Promise<string | null> {
  listen();
  const s = useChats.getState();
  const chat = s.chats.find(c => c.id === chatId);
  if (!chat) return null;
  const said = chat.messages.filter(m => m.text.trim() && m.state !== 'failed');
  const last = [...said].reverse().find(m => (m.role ?? 'user') === 'user');
  if (!last) return null;
  const refs = last.refs ?? [];
  const id = s.reply(chatId);
  try {
    await ai.chat({
      id,
      turns: said.map(m => ({role: m.role ?? 'user', text: m.text})),
      references: refs.map(refText),
      selection: [...new Set([...now.selection, ...refs.flatMap(r => (r.kind === 'clips' ? r.ids : []))])],
      playhead: now.playhead,
    });
  } catch (e) {
    useChats.getState().finish(id, {error: e instanceof Error ? e.message : String(e)});
  }
  return id;
}

/** Stops an answer being written; what it wrote stays. */
export function stop(id: string) {
  stopped.add(id);
  useChats.getState().finish(id, {stopped: true});
  void ai.cancel(id).catch(() => undefined);
}
