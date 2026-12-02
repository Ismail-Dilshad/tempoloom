// Settings → Brain: it lists and searches what the AI knows, shows where each thing came from, adds and changes
// your notes, deletes, pauses learning, and resets only after you confirm. Teaching it from a video: a link is
// looked up, studied into lessons, and only the lessons you keep are saved. Teaching it from your own edit
// gives your habits, and any lesson can be corrected before it is kept. Settings → AI: who answers in Ask AI,
// and an API key that is kept by Windows and never shown again.
import {describe, expect, it, vi, beforeEach} from 'vitest';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import type {BrainDraft, BrainFilter, BrainItem, BrainSource} from '@/lib/ipc';

const state = vi.hoisted(() => ({items: [] as BrainItem[], paused: false, next: 1, provider: 'ollama' as 'ollama' | 'claude', model: 'qwen2.5-coder:7b', keySet: false}));
const starter = (id: string, title: string, domain: BrainItem['domain']): BrainItem => ({
  id,
  domain,
  kind: 'principle',
  title,
  body: `${title}: the long explanation.`,
  tags: [],
  source: {kind: 'starter'},
  created: 1,
  updated: 1,
});

vi.mock('@/lib/ipc', async original => {
  const real = await original<typeof import('@/lib/ipc')>();
  return {
    ...real,
    appInfo: vi.fn(async () => ({version: '0.1.0', projectFormat: 1, editorTools: 5})),
    pick: {...real.pick, brainOut: vi.fn(async () => 'C:/brain.json'), brainIn: vi.fn(async () => null)},
    brain: {
      list: vi.fn(async (f: BrainFilter) =>
        state.items.filter(
          i =>
            (!f.query || `${i.title} ${i.body}`.toLowerCase().includes(f.query.toLowerCase())) &&
            (!f.domain || i.domain === f.domain || i.domain === 'both') &&
            (!f.mine || i.source.kind !== 'starter'),
        ),
      ),
      stats: vi.fn(async () => {
        const s = state.items.filter(i => i.source.kind === 'starter').length;
        return {total: state.items.length, starter: s, learned: state.items.length - s, editing: 0, motion: 0, paused: state.paused};
      }),
      add: vi.fn(async (d: BrainDraft) => {
        const it: BrainItem = {id: `u-${state.next++}`, tags: [], ...d, source: {kind: 'note'}, created: 2, updated: 2};
        state.items.unshift(it);
        return it;
      }),
      update: vi.fn(async (id: string, d: BrainDraft) => {
        const i = state.items.findIndex(x => x.id === id);
        state.items[i] = {...state.items[i]!, ...d, tags: state.items[i]!.tags};
        return state.items[i];
      }),
      remove: vi.fn(async (id: string) => {
        state.items = state.items.filter(x => x.id !== id);
      }),
      pause: vi.fn(async (p: boolean) => {
        state.paused = p;
      }),
      reset: vi.fn(async () => {
        state.items = state.items.filter(i => i.source.kind === 'starter');
        state.paused = false;
      }),
      exportTo: vi.fn(async () => undefined),
      importFrom: vi.fn(async () => 0),
      learn: vi.fn(async (lessons: BrainDraft[], source: BrainSource) => {
        lessons.forEach(d => state.items.unshift({id: `u-${state.next++}`, tags: [], ...d, source, created: 3, updated: 3}));
        return lessons.length;
      }),
    },
    teach: {
      linkInfo: vi.fn(async (url: string) => ({
        url,
        page: url,
        title: 'How I edit',
        creator: 'Ana',
        site: 'Youtube',
        duration: 635,
        size: 81_486_037,
        thumbnail: null,
        license: 'Creative Commons Attribution license (reuse allowed)',
      })),
      study: vi.fn(async () => ({
        name: 'How I edit',
        source: {kind: 'link', url: 'https://youtu.be/x', title: 'How I edit'},
        lessons: [
          {draft: {domain: 'editing', kind: 'style', title: 'Cut about every 1.8 s', body: 'Quick cutting.', tags: []}, why: '31 cuts in 60 s'},
          {draft: {domain: 'editing', kind: 'style', title: 'A warm colour look', body: 'Orange tones.', tags: []}, why: 'warmth +28'},
        ],
      })),
      edit: vi.fn(async () => ({
        name: 'Summer vlog',
        source: {kind: 'edit', project: 'Summer vlog'},
        lessons: [
          {
            draft: {domain: 'editing', kind: 'preference', title: 'You cut about every 2.9 s', body: 'Your shots last about 2.9 s.', tags: ['key:rhythm']},
            why: '8 shots on the main track',
            replaces: 'You cut about every 3.4 s',
          },
          {draft: {domain: 'both', kind: 'preference', title: 'Your transition: dissolve', body: 'You join shots with a dissolve.', tags: ['key:transitions']}, why: '3 of 3 transitions'},
        ],
      })),
      cancel: vi.fn(async () => undefined),
      onProgress: () => () => {},
    },
    ai: {
      setup: vi.fn(async () => ({
        settings: {provider: state.provider, ollamaModel: state.model, ollamaUrl: 'http://127.0.0.1:11434', claudeModel: 'claude-opus-5-5'},
        keySet: state.keySet,
        claudeModels: [
          ['claude-opus-5-5', 'Claude Opus 5.5'],
          ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
        ],
      })),
      save: vi.fn(async (s: {provider: 'ollama' | 'claude'; ollamaModel: string}) => {
        state.provider = s.provider;
        state.model = s.ollamaModel;
        return s;
      }),
      setKey: vi.fn(async () => {
        state.keySet = true;
      }),
      clearKey: vi.fn(async () => {
        state.keySet = false;
      }),
      status: vi.fn(async () =>
        state.provider === 'ollama'
          ? {
              provider: 'ollama',
              ready: true,
              model: state.model,
              local: true,
              problem: null,
              models: [
                {name: 'qwen2.5-coder:7b', cloud: false, size: 4_683_087_332, about: 'Qwen 2.5, 7B'},
                {name: 'glm-5.2:cloud', cloud: true, size: null, about: 'GLM 5.2'},
              ],
            }
          : state.keySet
            ? {provider: 'claude', ready: true, model: 'Claude Opus 5.5', local: false, problem: null, models: []}
            : {provider: 'claude', ready: false, model: null, local: false, problem: 'Add your Anthropic API key to use Claude.', models: []},
      ),
    },
  };
});

const ipc = await import('@/lib/ipc');
const {Settings} = await import('@/features/settings/Settings');

beforeEach(() => {
  state.items = [starter('mo-ease', 'Never move things linearly', 'motion'), starter('ed-j-cut', 'Lead with sound (J-cuts)', 'editing')];
  state.items.push({...starter('u-0', 'Fast talking-head cuts', 'editing'), kind: 'style', source: {kind: 'link', url: 'https://www.youtube.com/watch?v=x', title: 'How I edit'}});
  state.paused = false;
  Object.assign(state, {provider: 'ollama', model: 'qwen2.5-coder:7b', keySet: false});
  vi.clearAllMocks();
});

const open = async () => {
  const notice = vi.fn();
  render(<Settings onClose={() => {}} onNotice={notice} />);
  const page = await screen.findByRole('region', {name: 'Brain'});
  await within(page).findByText('Never move things linearly');
  return {page, notice};
};
const rows = (page: HTMLElement) => within(within(page).getByRole('list', {name: 'Knowledge'})).getAllByRole('listitem');

describe('Settings → Brain', () => {
  it('shows what it knows, searches it and filters by subject and by you', async () => {
    const {page} = await open();
    expect(rows(page)).toHaveLength(3);
    expect(within(page).getByText('Things it knows').previousSibling).toHaveTextContent('3');
    expect(within(page).getByText('From you').previousSibling).toHaveTextContent('1');
    fireEvent.change(within(page).getByRole('searchbox', {name: 'Search the brain'}), {target: {value: 'j-cut'}});
    await waitFor(() => expect(rows(page)).toHaveLength(1));
    fireEvent.change(within(page).getByRole('searchbox', {name: 'Search the brain'}), {target: {value: 'nothing like this'}});
    expect(await within(page).findByText('Nothing in the brain matches “nothing like this”.')).toBeInTheDocument();
    fireEvent.change(within(page).getByRole('searchbox', {name: 'Search the brain'}), {target: {value: ''}});
    fireEvent.click(within(page).getByRole('radio', {name: 'Motion'}));
    await waitFor(() => expect(rows(page).map(r => r.querySelector('b')?.textContent)).toEqual(['Never move things linearly']));
    fireEvent.click(within(page).getByRole('radio', {name: 'Yours'}));
    await waitFor(() => expect(rows(page).map(r => r.querySelector('b')?.textContent)).toEqual(['Fast talking-head cuts']));
  });

  it('opens an item to show where it came from, and changes or deletes it', async () => {
    const {page} = await open();
    fireEvent.click(within(page).getByRole('button', {name: /^Fast talking-head cuts/}));
    expect(within(page).getByText('From How I edit')).toBeInTheDocument();
    fireEvent.click(within(page).getByRole('button', {name: 'Edit'}));
    const form = within(page).getByRole('form', {name: 'Change this item'});
    fireEvent.change(within(form).getByRole('textbox', {name: 'Title'}), {target: {value: 'Quick vlog cuts'}});
    fireEvent.click(within(form).getByRole('button', {name: 'Save'}));
    await waitFor(() => expect(ipc.brain.update).toHaveBeenCalledWith('u-0', expect.objectContaining({title: 'Quick vlog cuts', kind: 'style', domain: 'editing'})));
    expect(await within(page).findByText('Quick vlog cuts')).toBeInTheDocument();
    // it stays open after the change
    fireEvent.click(within(page).getByRole('button', {name: 'Delete'}));
    await waitFor(() => expect(rows(page)).toHaveLength(2));
  });

  it('adds a note of yours, with its subject and kind', async () => {
    const {page, notice} = await open();
    fireEvent.click(within(page).getByRole('button', {name: 'Add a note'}));
    const form = within(page).getByRole('form', {name: 'New note'});
    const save = within(form).getByRole('button', {name: 'Save note'});
    expect(save).toBeDisabled();
    fireEvent.change(within(form).getByRole('textbox', {name: 'Title'}), {target: {value: 'My brand colour'}});
    fireEvent.change(within(form).getByRole('textbox', {name: 'What it should know'}), {target: {value: 'Titles use #7B5CFF.'}});
    fireEvent.click(within(form).getByRole('radio', {name: 'Motion'}));
    fireEvent.change(within(form).getByRole('combobox', {name: 'Kind'}), {target: {value: 'rule'}});
    fireEvent.click(save);
    await waitFor(() => expect(ipc.brain.add).toHaveBeenCalledWith({title: 'My brand colour', body: 'Titles use #7B5CFF.', domain: 'motion', kind: 'rule', tags: undefined}));
    expect(notice).toHaveBeenCalledWith('Saved to the brain');
    expect(within(page).queryByRole('form', {name: 'New note'})).not.toBeInTheDocument();
    expect(rows(page)[0]).toHaveTextContent('My brand colour');
  });

  it('pauses learning, and resets only after you confirm', async () => {
    const {page} = await open();
    const learning = within(page).getByRole('switch', {name: /Learning/});
    expect(learning).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(learning);
    await waitFor(() => expect(learning).toHaveAttribute('aria-checked', 'false'));
    fireEvent.click(within(page).getByRole('button', {name: 'Reset brain…'}));
    const confirm = within(page).getByRole('alertdialog', {name: 'Reset the brain'});
    fireEvent.click(within(confirm).getByRole('button', {name: 'Cancel'}));
    expect(ipc.brain.reset).not.toHaveBeenCalled();
    fireEvent.click(within(page).getByRole('button', {name: 'Reset brain…'}));
    await act(async () => fireEvent.click(within(within(page).getByRole('alertdialog', {name: 'Reset the brain'})).getByRole('button', {name: 'Reset brain'})));
    expect(ipc.brain.reset).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(rows(page)).toHaveLength(2));
    expect(within(page).getByRole('switch', {name: /Learning/})).toHaveAttribute('aria-checked', 'true');
  });

  it('exports to the file you choose', async () => {
    const {page, notice} = await open();
    await act(async () => fireEvent.click(within(page).getByRole('button', {name: 'Export…'})));
    expect(ipc.brain.exportTo).toHaveBeenCalledWith('C:/brain.json');
    expect(notice).toHaveBeenCalledWith('Brain exported');
  });

  it('learns from a pasted link, saving only the lessons you keep', async () => {
    const {page, notice} = await open();
    const bar = within(page).getByRole('form', {name: 'Teach the brain'});
    const lookUp = within(bar).getByRole('button', {name: 'Look up'});
    fireEvent.change(within(bar).getByRole('textbox', {name: 'Video link'}), {target: {value: 'youtube.com/x'}});
    expect(lookUp).toBeDisabled(); // only full https links
    fireEvent.change(within(bar).getByRole('textbox', {name: 'Video link'}), {target: {value: 'https://youtu.be/x'}});
    fireEvent.click(lookUp);
    const found = await within(page).findByRole('region', {name: 'Video found'});
    expect(within(found).getByText('How I edit')).toBeInTheDocument();
    expect(within(found).getByText('81 MB')).toBeInTheDocument();
    expect(within(found).getByText('10:35')).toBeInTheDocument();
    fireEvent.click(within(found).getByRole('button', {name: 'Learn from it'}));
    expect(ipc.teach.study).toHaveBeenCalledWith({kind: 'link', url: 'https://youtu.be/x'});
    const review = await within(page).findByRole('region', {name: 'Lessons to review'});
    expect(within(review).getByText('Measured: 31 cuts in 60 s')).toBeInTheDocument();
    fireEvent.click(within(review).getByRole('checkbox', {name: /A warm colour look/}));
    await act(async () => fireEvent.click(within(review).getByRole('button', {name: 'Save 1 to the brain'})));
    expect(ipc.brain.learn).toHaveBeenCalledWith([expect.objectContaining({title: 'Cut about every 1.8 s'})], {kind: 'link', url: 'https://youtu.be/x', title: 'How I edit'});
    expect(notice).toHaveBeenCalledWith('Saved 1 lesson to the brain');
    await waitFor(() => expect(rows(page)[0]).toHaveTextContent('Cut about every 1.8 s'));
  });

  it('studies a video file it is given, and discards the lessons if you say so', async () => {
    const notice = vi.fn();
    render(<Settings onClose={() => {}} onNotice={notice} teach="C:/clips/vlog.mp4" />);
    const review = await screen.findByRole('region', {name: 'Lessons to review'});
    expect(ipc.teach.study).toHaveBeenCalledWith({kind: 'file', path: 'C:/clips/vlog.mp4'});
    fireEvent.click(within(review).getByRole('button', {name: 'Discard'}));
    expect(screen.queryByRole('region', {name: 'Lessons to review'})).not.toBeInTheDocument();
    expect(ipc.brain.learn).not.toHaveBeenCalled();
  });

  it('learns your habits from this edit, with a lesson corrected before it is kept', async () => {
    const {page} = await open();
    fireEvent.click(within(page).getByRole('button', {name: 'Learn from this edit'}));
    const review = await within(page).findByRole('region', {name: 'Lessons to review'});
    expect(within(review).getByText('Your habits in Summer vlog')).toBeInTheDocument();
    expect(within(review).getByText('Replaces “You cut about every 3.4 s”, learned before')).toBeInTheDocument();
    expect(within(page).getByRole('button', {name: 'Learn from this edit'})).toBeDisabled(); // not while reviewing
    fireEvent.click(within(review).getByRole('button', {name: 'Change Your transition: dissolve'}));
    const form = within(review).getByRole('form', {name: 'Change this lesson'});
    expect(within(review).getByRole('button', {name: 'Save 2 to the brain'})).toBeDisabled(); // finish the change first
    fireEvent.change(within(form).getByRole('textbox', {name: 'What it should know'}), {target: {value: 'Dissolves only between scenes, never inside one.'}});
    fireEvent.click(within(form).getByRole('button', {name: 'Save'}));
    expect(within(review).getByText('Dissolves only between scenes, never inside one.')).toBeInTheDocument();
    await act(async () => fireEvent.click(within(review).getByRole('button', {name: 'Save 2 to the brain'})));
    expect(ipc.brain.learn).toHaveBeenCalledWith(
      [
        expect.objectContaining({title: 'You cut about every 2.9 s'}),
        // your words are yours: without its key, learning again never replaces them
        expect.objectContaining({title: 'Your transition: dissolve', body: 'Dissolves only between scenes, never inside one.', tags: []}),
      ],
      {kind: 'edit', project: 'Summer vlog'},
    );
  });

  it('lets you stop looking a link up', async () => {
    let answer = (_: unknown) => {};
    vi.mocked(ipc.teach.linkInfo).mockImplementationOnce(() => new Promise(res => (answer = res as typeof answer)));
    const {page} = await open();
    const bar = within(page).getByRole('form', {name: 'Teach the brain'});
    fireEvent.change(within(bar).getByRole('textbox', {name: 'Video link'}), {target: {value: 'https://youtu.be/slow'}});
    fireEvent.click(within(bar).getByRole('button', {name: 'Look up'}));
    fireEvent.click(await within(bar).findByRole('button', {name: 'Cancel'}));
    expect(ipc.teach.cancel).toHaveBeenCalled();
    await act(async () => answer({url: 'https://youtu.be/slow', title: 'Late'}));
    expect(within(page).queryByRole('region', {name: 'Video found'})).not.toBeInTheDocument(); // a late answer is ignored
    expect(within(bar).getByRole('button', {name: 'Look up'})).toBeEnabled();
  });

  it('cannot be taught while learning is paused', async () => {
    state.paused = true;
    const {page} = await open();
    const bar = within(page).getByRole('form', {name: 'Teach the brain'});
    expect(within(bar).getByRole('textbox', {name: 'Video link'})).toBeDisabled();
    expect(within(bar).getByRole('button', {name: 'Choose a video…'})).toBeDisabled();
    expect(within(bar).getByRole('button', {name: 'Learn from this edit'})).toBeDisabled();
    expect(within(bar).getByText('Turn learning on to teach it')).toBeInTheDocument();
  });

  it('shows the version on About', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', {name: 'About'}));
    expect(await screen.findByText('0.1.0')).toBeInTheDocument();
  });
});

describe('Settings → AI', () => {
  const openAi = async () => {
    const changed = vi.fn();
    window.addEventListener('cutecut-ai-changed', changed);
    render(<Settings onClose={() => {}} onNotice={vi.fn()} start="ai" />);
    const page = await screen.findByRole('region', {name: 'AI'});
    return {page, changed};
  };

  it('chooses a model on this computer, marking cloud models', async () => {
    const {page, changed} = await openAi();
    expect(await within(page).findByText('Ready: qwen2.5-coder:7b, on this computer')).toBeInTheDocument();
    const models = within(page).getByRole('radiogroup', {name: 'Model'});
    expect(within(models).getByRole('radio', {name: /qwen2\.5-coder:7b/})).toHaveAttribute('aria-checked', 'true');
    const cloud = within(models).getByRole('radio', {name: /glm-5\.2:cloud/});
    expect(cloud).toHaveTextContent('Cloud');
    await act(async () => fireEvent.click(cloud));
    expect(ipc.ai.save).toHaveBeenCalledWith(expect.objectContaining({provider: 'ollama', ollamaModel: 'glm-5.2:cloud'}));
    expect(changed).toHaveBeenCalled();
    expect(within(page).getByText(/sends your message, an outline of the project/)).toBeInTheDocument();
  });

  it('keeps a Claude key without ever showing it, and removes it', async () => {
    const {page} = await openAi();
    await act(async () => fireEvent.click(within(page).getByRole('radio', {name: /Claude/})));
    expect(await within(page).findByText('Add your Anthropic API key to use Claude.')).toBeInTheDocument();
    expect(within(page).getByText(/are sent to Anthropic/)).toBeInTheDocument();
    const key = within(page).getByLabelText('Anthropic API key');
    expect(key).toHaveAttribute('type', 'password');
    fireEvent.change(key, {target: {value: 'sk-ant-secret-123'}});
    await act(async () => fireEvent.click(within(page).getByRole('button', {name: 'Save key'})));
    expect(ipc.ai.setKey).toHaveBeenCalledWith('sk-ant-secret-123');
    expect(await within(page).findByText('Ready: Claude Opus 5.5, online')).toBeInTheDocument();
    expect(within(page).getByText('Your API key is kept in Windows Credential Manager.')).toBeInTheDocument();
    expect(within(page).queryByLabelText('Anthropic API key')).toBeNull();
    expect(document.body.innerHTML).not.toContain('sk-ant-secret');
    await act(async () => fireEvent.click(within(page).getByRole('button', {name: 'Remove key'})));
    expect(ipc.ai.clearKey).toHaveBeenCalled();
    expect(within(page).getByLabelText('Anthropic API key')).toHaveValue('');
  });
});
