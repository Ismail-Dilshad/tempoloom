// Ask AI: a message you wrote can be kept in the brain as a note of yours (Remember this). The AI answers in
// the chat as it writes, with Stop, Try again and what the brain lent it; when it can't answer, the panel says
// why and opens Settings → AI. Answers are drawn as text with light formatting, never as HTML.
import {describe, expect, it, vi, beforeEach} from 'vitest';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import type {AiAsk, AiStatus, AiUsed, BrainDraft} from '@/lib/ipc';
import type {Project} from '@/types/project';

const ai = vi.hoisted(() => ({
  status: null as AiStatus | null,
  piece: null as null | ((p: {id: string; text: string}) => void),
  done: null as null | ((p: {id: string; error: string | null; used: AiUsed[]}) => void),
}));
const READY: AiStatus = {provider: 'ollama', ready: true, model: 'qwen2.5-coder:7b', local: true, problem: null, models: []};
const NOT_READY: AiStatus = {provider: 'ollama', ready: false, model: null, local: true, problem: 'Ollama isn’t running.', models: []};

vi.mock('@/lib/ipc', async original => {
  const real = await original<typeof import('@/lib/ipc')>();
  return {
    ...real,
    brain: {...real.brain, add: vi.fn(async (d: BrainDraft) => ({id: 'u-1', tags: [], ...d, source: {kind: 'note'}, created: 1, updated: 1}))},
    ai: {
      ...real.ai,
      status: vi.fn(async () => ai.status ?? NOT_READY),
      chat: vi.fn(async (_: AiAsk) => undefined),
      cancel: vi.fn(async () => undefined),
      onPiece: vi.fn((fn: typeof ai.piece) => {
        ai.piece = fn;
        return () => {};
      }),
      onDone: vi.fn((fn: typeof ai.done) => {
        ai.done = fn;
        return () => {};
      }),
    },
  };
});

const ipc = await import('@/lib/ipc');
const {Assistant, noteTitle} = await import('@/features/assistant/Assistant');
const {Formatted} = await import('@/features/assistant/Answer');
const {useChats} = await import('@/features/assistant/chats');

const project: Project = {version: 1, id: 'p', name: 'P', width: 1280, height: 720, fps: 30, tracks: [{id: 'v1', kind: 'video'}], media: [], clips: []};

beforeEach(() => {
  ai.status = null;
  vi.mocked(ipc.ai.chat).mockClear();
  vi.mocked(ipc.ai.cancel).mockClear();
});

/** Opens the panel and sends a message; returns the thread. */
async function sendMessage(text: string, props: Partial<Parameters<typeof Assistant>[0]> = {}) {
  render(<Assistant project={project} selection={[]} playhead={() => 0} onClose={() => {}} {...props} />);
  await act(async () => undefined); // who answers
  const box = screen.getByRole('textbox', {name: 'Tell the AI what to do'});
  fireEvent.change(box, {target: {value: text}});
  await act(async () => fireEvent.submit(box.closest('form')!));
  return screen.getByRole('list', {name: 'Messages'});
}
const lastAsk = () => vi.mocked(ipc.ai.chat).mock.calls.at(-1)![0];

describe('Ask AI', () => {
  it('names a note by the first line of a message, cut at a word', () => {
    expect(noteTitle('  Keep captions yellow\nand big  ')).toBe('Keep captions yellow');
    const long = 'Always keep the music quiet under the voice and fade it out slowly at the end of every video';
    expect(noteTitle(long)).toBe('Always keep the music quiet under the voice and fade it out…');
  });

  it('remembers a message as a note in the brain', async () => {
    const notice = vi.fn();
    const thread = await sendMessage('I like yellow captions with a black outline', {onNotice: notice});
    await act(async () => fireEvent.click(within(thread).getByRole('button', {name: 'Remember this'})));
    expect(ipc.brain.add).toHaveBeenCalledWith({
      title: 'I like yellow captions with a black outline',
      body: 'I like yellow captions with a black outline',
      domain: 'both',
      kind: 'preference',
      tags: ['ask-ai'],
    });
    expect(notice).toHaveBeenCalledWith('Saved to the brain');
    expect(within(thread).getByRole('button', {name: 'Remembered'})).toBeDisabled();
  });

  it('says why it cannot answer, keeps the message, and opens Settings → AI', async () => {
    const onSettings = vi.fn();
    const thread = await sendMessage('Is my pacing too slow?', {onSettings});
    expect(within(thread).getByText('Is my pacing too slow?')).toBeInTheDocument();
    expect(ipc.ai.chat).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('The AI can’t answer yet. Ollama isn’t running.');
    fireEvent.click(screen.getByRole('button', {name: 'Set up the AI'}));
    expect(onSettings).toHaveBeenCalled();
    // once it is set up, the waiting message can still get its answer
    ai.status = READY;
    await act(async () => window.dispatchEvent(new Event('cutecut-ai-changed')));
    await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Answer this'})));
    expect(lastAsk().turns).toEqual([{role: 'user', text: 'Is my pacing too slow?'}]);
    expect(screen.queryByRole('button', {name: 'Answer this'})).toBeNull();
  });

  it('stops the answer of a chat deleted while it is written', async () => {
    ai.status = READY;
    await sendMessage('Caption ideas?');
    const ask = lastAsk();
    fireEvent.click(screen.getByRole('button', {name: 'Chats'}));
    fireEvent.click(screen.getByRole('button', {name: 'Delete “Caption ideas?”'}));
    expect(ipc.ai.cancel).toHaveBeenCalledWith(ask.id);
  });

  it('answers as it writes, and says what the brain lent it', async () => {
    ai.status = READY;
    const onSettings = vi.fn();
    const thread = await sendMessage('How can I make my opening hook stronger?', {onSettings});
    // who answers, in the head
    fireEvent.click(screen.getByRole('button', {name: 'Answers from qwen2.5-coder:7b, on this computer. Change in Settings'}));
    expect(onSettings).toHaveBeenCalled();

    const ask = lastAsk();
    expect(ask.turns).toEqual([{role: 'user', text: 'How can I make my opening hook stronger?'}]);
    expect(within(thread).getByText('Thinking…')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Stop'})).toBeInTheDocument();

    act(() => ai.piece!({id: ask.id, text: 'Start on the **result**:\n'}));
    act(() => ai.piece!({id: ask.id, text: '- cut the first 2 s\n- add a title'}));
    expect(within(thread).getByText('result').tagName).toBe('STRONG');
    expect(within(thread).getAllByRole('listitem').map(li => li.textContent)).toContain('cut the first 2 s');

    act(() => ai.done!({id: ask.id, error: null, used: [{id: 'b1', title: 'Hook in the first second'}]}));
    expect(within(thread).getByLabelText('From the brain')).toHaveTextContent('From the brain: Hook in the first second');
    expect(screen.getByRole('button', {name: 'Send'})).toBeInTheDocument();

    // the next message sends the whole chat
    const box = screen.getByRole('textbox', {name: 'Tell the AI what to do'});
    fireEvent.change(box, {target: {value: 'And the ending?'}});
    await act(async () => fireEvent.submit(box.closest('form')!));
    expect(lastAsk().turns.map(t => t.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('stops an answer, keeping what it wrote', async () => {
    ai.status = READY;
    const thread = await sendMessage('Caption ideas that fit my brand');
    const ask = lastAsk();
    act(() => ai.piece!({id: ask.id, text: 'Try bold yellow'}));
    fireEvent.click(screen.getByRole('button', {name: 'Stop'}));
    expect(ipc.ai.cancel).toHaveBeenCalledWith(ask.id);
    expect(within(thread).getByText('Try bold yellow')).toBeInTheDocument();
    expect(within(thread).getByText('Stopped')).toBeInTheDocument();
    // a late piece is not added
    act(() => ai.piece!({id: ask.id, text: ' and more'}));
    expect(within(thread).queryByText(/and more/)).toBeNull();
  });

  it('says why an answer failed, and tries again', async () => {
    ai.status = READY;
    const thread = await sendMessage('Is my pacing too slow anywhere?');
    const first = lastAsk();
    act(() => ai.done!({id: first.id, error: 'The model stopped answering.', used: []}));
    expect(within(thread).getByRole('alert')).toHaveTextContent('The model stopped answering.');
    await act(async () => fireEvent.click(within(thread).getByRole('button', {name: 'Try again'})));
    const second = lastAsk();
    expect(second.id).not.toBe(first.id);
    expect(second.turns).toEqual([{role: 'user', text: 'Is my pacing too slow anywhere?'}]);
    expect(within(thread).queryByRole('alert')).toBeNull();
  });
});

describe('Ask AI chats', () => {
  it('keeps an answer growing, ended, or dropped', () => {
    const s = useChats.getState();
    s.open('p');
    s.send('Hello');
    const chat = useChats.getState().active!;
    const id = useChats.getState().reply(chat);
    useChats.getState().grow(id, 'Hi ');
    useChats.getState().grow(id, 'there');
    const answer = () => useChats.getState().chats[0]!.messages.find(m => m.id === id);
    expect(answer()).toMatchObject({role: 'assistant', text: 'Hi there', state: 'writing'});
    useChats.getState().finish(id, {used: [{id: 'b', title: 'T'}]});
    expect(answer()!.state).toBeUndefined();
    expect(answer()!.used).toEqual([{id: 'b', title: 'T'}]);
    useChats.getState().drop(id);
    expect(answer()).toBeUndefined();
  });

  it('marks an answer cut off when the window closed as stopped', () => {
    const chat = {id: 'c', title: 'Hi', created: 1, updated: 1, messages: [{id: 'a', text: 'Half', at: 1, role: 'assistant', state: 'writing'}]};
    localStorage.setItem('cutecut.ai.chats.p2', JSON.stringify([chat]));
    useChats.getState().open('p2');
    expect(useChats.getState().chats[0]!.messages[0]!.state).toBe('stopped');
  });

  it('draws formatting as text, never as HTML', async () => {
    render(
      <div data-testid="out">
        <Formatted text={'## Plan\n1. **Cut** `0:02`\n2. Fade\n\n<img src=x onerror=alert(1)>'} />
      </div>,
    );
    const out = screen.getByTestId('out');
    expect(out.querySelector('ol')!.children).toHaveLength(2);
    expect(within(out).getByText('Plan')).toHaveClass('cc-ai-heading');
    expect(within(out).getByText('0:02').tagName).toBe('CODE');
    expect(out.querySelector('img')).toBeNull();
    await waitFor(() => expect(out).toHaveTextContent('<img src=x onerror=alert(1)>'));
  });
});
