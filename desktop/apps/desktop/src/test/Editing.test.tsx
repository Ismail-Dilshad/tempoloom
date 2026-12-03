// The editor working against a shell: import media, put it on the timeline, delete, undo and redo, rename
// and start a new project. The shell is a small fake here (the real one is tested in Rust, session.rs);
// what is checked is that the interface sends the right calls and draws what comes back.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import type {Clip, Edit, Media, Project, Snapshot} from '@/types/project';

const shell = vi.hoisted(() => {
  const fresh = (): Project => ({
    version: 1,
    id: 'p1',
    name: 'Untitled project',
    width: 1280,
    height: 720,
    fps: 30,
    tracks: [
      {id: 't1', kind: 'text'},
      {id: 'v1', kind: 'video'},
      {id: 'a1', kind: 'audio'},
    ],
    clips: [],
    media: [],
  });
  const state = {project: fresh(), done: [] as Project[], undone: [] as Project[], n: 0};
  const snap = (): Snapshot => ({
    project: structuredClone(state.project),
    path: 'C:/projects/p1.json',
    canUndo: state.done.length > 0,
    canRedo: state.undone.length > 0,
    savedAt: Date.UTC(2026, 11, 1, 12, 0, 0),
  });
  const change = (fn: (p: Project) => void) => {
    state.done.push(structuredClone(state.project));
    state.undone = [];
    fn(state.project);
    return snap();
  };
  const exports = {
    start: vi.fn(async () => 4),
    cancel: vi.fn(async () => {}),
    progress: null as ((done: number) => void) | null,
    done: null as ((d: {path: string; error: string | null; cancelled: boolean}) => void) | null,
  };
  return {state, fresh, snap, change, exports};
});

vi.mock('@/lib/ipc', () => {
  const {state, fresh, snap, change, exports} = shell;
  return {
    hasShell: () => true,
    nativeWindowButtons: false,
    appInfo: async () => null,
    windowControls: {minimize: vi.fn(), close: vi.fn(), setTitle: vi.fn(async () => {}), isFullscreen: async () => true, setFullscreen: vi.fn(async () => {})},
    onFilesDropped: () => () => {},
    mediaUrl: () => null,
    pick: {
      media: async () => ['C:/clips/talk.mp4', 'C:/clips/logo.png'],
      project: async () => null,
      saveCopy: async () => null,
      video: async () => 'C:/out/My film.mp4',
    },
    exporter: {
      start: exports.start,
      cancel: exports.cancel,
      onProgress: (fn: (done: number) => void) => ((exports.progress = fn), () => {}),
      onDone: (fn: (d: {path: string; error: string | null; cancelled: boolean}) => void) => ((exports.done = fn), () => {}),
    },
    speech: {
      status: async () => ({runtime: false, model: null, downloadMb: 751, modelDir: '', error: null}),
      transcribe: async () => ({text: '', words: [], code: null}),
      cancel: async () => {},
      onProgress: () => () => {},
    },
    project: {
      get: async () => snap(),
      create: async () => {
        Object.assign(state, {project: fresh(), done: [], undone: []});
        state.project.id = 'p2';
        return snap();
      },
      rename: vi.fn(async (name: string) => change(p => void (p.name = name))),
      cover: vi.fn(async () => null as Uint8Array | null),
      setCover: vi.fn(async () => {}),
      saveCover: vi.fn(async () => {}),
      missingMedia: vi.fn(async () => [] as string[]),
      recent: async () => [
        {path: 'C:/projects/p1.json', name: 'Untitled project', updated: 2},
        {path: 'C:/projects/old.json', name: 'Old film', updated: 1},
      ],
      open: vi.fn(async (path: string) => {
        Object.assign(state, {project: fresh(), done: [], undone: []});
        state.project.name = path.includes('old') ? 'Old film' : 'Untitled project';
        return snap();
      }),
      importMedia: async (paths: string[]) => {
        const added = paths.map(path => path.split('/').pop()!);
        const snapshot = change(p =>
          paths.forEach((path, i) => {
            const image = path.endsWith('.png');
            const m: Media = {id: `m${++state.n}`, name: added[i]!, kind: image ? 'image' : 'video', path, duration: image ? undefined : 4};
            p.media.push(m);
          }),
        );
        return {snapshot, added, skipped: []};
      },
      addClip: async (media: string) => {
        const id = `c${++state.n}`;
        const snapshot = change(p => {
          const m = p.media.find(x => x.id === media)!;
          const start = p.clips.filter(c => c.track === 'v1').reduce((e, c) => Math.max(e, c.start + c.dur), 0);
          const clip: Clip = {id, track: 'v1', start, dur: m.duration ?? 5, media};
          p.clips.push(clip);
        });
        return {clip: id, snapshot};
      },
      removeClip: async (id: string) => change(p => void (p.clips = p.clips.filter(c => c.id !== id))),
      preview: async () => ({thumbs: [], every: 1, peaks: [], peaksPerSecond: 20}),
      saveFrame: async () => {},
      addSound: async (name: string) => {
        const snapshot = change(p => void p.media.push({id: `m${++state.n}`, name, kind: 'audio', path: `C:/data/sounds/${name}`, duration: 0.9}));
        return {snapshot, added: [name], skipped: []};
      },
      removeMedia: async (id: string) => change(p => void (p.media = p.media.filter(m => m.id !== id))),
      edit: async (edits: Edit[]) =>
        change(p => {
          for (const e of edits) {
            if (e.type === 'add_clip') p.clips.push(e.clip);
            else if (e.type === 'remove_clip') p.clips = p.clips.filter(c => c.id !== e.id);
            else if (e.type === 'replace_clip') p.clips = p.clips.map(c => (c.id === e.clip.id ? e.clip : c));
            else if (e.type === 'set_track') p.tracks = p.tracks.map(t => (t.id === e.track.id ? e.track : t));
            else if (e.type === 'set_markers') p.markers = e.markers;
            else if (e.type === 'set_format') Object.assign(p, {width: e.width, height: e.height, fps: e.fps});
            else if (e.type === 'rename') p.name = e.name;
            else if (e.type === 'add_track') p.tracks.splice(e.index, 0, e.track);
            else if (e.type === 'remove_track') p.tracks = p.tracks.filter(t => t.id !== e.id);
            else if (e.type === 'set_range') p.range = e.range ?? undefined;
            else if (e.type === 'set_background') p.background = e.color ?? undefined;
            else {
              const c = p.clips.find(x => x.id === e.id)!;
              if (e.type === 'trim_clip') Object.assign(c, {start: e.start, dur: e.dur, source_in: e.source_in});
              else Object.assign(c, {track: e.track, start: e.start});
            }
          }
        }),
      undo: async () => {
        const before = state.done.pop();
        if (before) {
          state.undone.push(state.project);
          state.project = before;
        }
        return snap();
      },
      redo: async () => {
        const after = state.undone.pop();
        if (after) {
          state.done.push(state.project);
          state.project = after;
        }
        return snap();
      },
    },
  };
});

// No Web Audio in the test window: a sound effect is made as a short silent buffer.
vi.mock('@/features/library/sounds', async original => ({
  ...(await original<typeof import('@/features/library/sounds')>()),
  makeSfx: async () => ({numberOfChannels: 1, length: 4, sampleRate: 48000, getChannelData: () => new Float32Array(4)}),
}));

const {App} = await import('@/app/App');

beforeEach(() => {
  Object.assign(shell.state, {project: shell.fresh(), done: [], undone: [], n: 0});
});
afterEach(() => vi.clearAllMocks());

const timeline = () => screen.getByRole('region', {name: 'Timeline'});
const library = () => screen.getByRole('region', {name: 'Media library'});
const clipsOnTimeline = () => timeline().querySelectorAll('.ed-clip');

describe('editing a project', () => {
  it('imports media, puts it on the timeline, deletes, undoes and redoes', async () => {
    render(<App />);
    await screen.findByText('Auto saved');

    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    expect(await within(library()).findByText('talk.mp4')).toBeInTheDocument();
    expect(within(library()).getByText('logo.png')).toBeInTheDocument();
    expect(within(library()).getByText('00:04')).toBeInTheDocument(); // the video's length on its tile

    fireEvent.click(within(library()).getByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add logo.png to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));
    const [first, second] = clipsOnTimeline();
    expect(first).toHaveStyle({left: '0px', width: '160px'}); // 4 s at 40 px a second
    expect(second).toHaveStyle({left: '160px', width: '200px'}); // a picture lasts 5 s
    expect(second).toHaveClass('sel'); // the clip just added is selected
    expect(within(screen.getByRole('region', {name: 'Player'})).getByText('00:00:09:00')).toBeInTheDocument();
    // the selected clip's properties show in the details panel, its tabs in the head
    expect(within(screen.getByRole('region', {name: 'Details and clip properties'})).getByRole('tab', {name: 'Image'})).toHaveAttribute('aria-selected', 'true');

    // Delete removes the selected clip; undo brings it back, redo takes it away again
    fireEvent.keyDown(window, {key: 'Delete'});
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    fireEvent.keyDown(window, {key: 'z', ctrlKey: true});
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Redo'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    expect(within(timeline()).getByRole('button', {name: 'Delete'})).toBeDisabled();

    // a click on a clip selects it, and the Delete button removes it
    fireEvent.pointerDown(clipsOnTimeline()[0]!);
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Delete'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(0));
    expect(within(timeline()).getByText(/Drag media here/)).toBeInTheDocument();
  });

  it('moves the playhead with the keyboard', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    const player = screen.getByRole('region', {name: 'Player'});
    const shown = () => player.querySelector('.cc-time b')?.textContent;
    fireEvent.keyDown(window, {key: 'End'});
    expect(shown()).toBe('00:00:04:00');
    fireEvent.keyDown(window, {key: 'ArrowLeft'});
    expect(shown()).toBe('00:00:03:29'); // one frame back
    fireEvent.keyDown(window, {key: 'ArrowLeft', shiftKey: true});
    expect(shown()).toBe('00:00:02:29'); // one second back
    fireEvent.keyDown(window, {key: 'Home'});
    expect(shown()).toBe('00:00:00:00');
    // the timeline's clock: a timecode, or to the millisecond once ms is on; a time typed there goes to it
    const clock = within(timeline()).getByRole('textbox', {name: 'Playhead time'});
    expect(clock).toHaveValue('00:00:00:00');
    fireEvent.focus(clock);
    fireEvent.change(clock, {target: {value: '00:00:01:15'}});
    fireEvent.keyDown(clock, {key: 'Enter'});
    expect(shown()).toBe('00:00:01:15');
    const ms = within(timeline()).getByRole('button', {name: 'Show milliseconds'});
    expect(ms).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ms);
    expect(ms).toHaveAttribute('aria-pressed', 'true');
    expect(clock).toHaveValue('00:01.500');
    fireEvent.focus(clock);
    fireEvent.change(clock, {target: {value: '0:02.5'}});
    fireEvent.keyDown(clock, {key: 'Enter'});
    expect(shown()).toBe('00:00:02:15');
    expect(clock).toHaveValue('00:02.500');
    fireEvent.click(ms);
    // a press on empty timeline space leaves the clip
    fireEvent.pointerDown(clipsOnTimeline()[0]!, {button: 0});
    fireEvent.pointerUp(window);
    await waitFor(() => expect(clipsOnTimeline()[0]).toHaveClass('sel'));
    fireEvent.pointerDown(timeline().querySelector('.ed-scroll')!, {button: 0});
    fireEvent.pointerUp(window);
    await waitFor(() => expect(clipsOnTimeline()[0]).not.toHaveClass('sel'));
    fireEvent.keyDown(window, {key: 'Home'});
    fireEvent.keyDown(window, {key: ' '});
    expect(within(player).getByRole('button', {name: 'Pause'})).toBeInTheDocument();
    fireEvent.keyDown(window, {key: ' '});
    expect(within(player).getByRole('button', {name: 'Play'})).toBeInTheDocument();
  });

  it('trims a clip by its handle and moves it on the main track, each as one undo', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add logo.png to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));
    const drag = async (el: Element, dx: number) => {
      fireEvent.pointerDown(el, {button: 0, clientX: 100, clientY: 10});
      fireEvent.pointerMove(window, {clientX: 100 + dx, clientY: 10});
      await act(async () => void fireEvent.pointerUp(window, {clientX: 100 + dx, clientY: 10}));
    };
    // the talk ends 40 px (1 s) earlier, and the picture after it closes up (main track magnet)
    await drag(clipsOnTimeline()[0]!.querySelector('.ed-h.r')!, -40);
    await waitFor(() => expect(clipsOnTimeline()[1]).toHaveStyle({left: '120px'}));
    expect(clipsOnTimeline()[0]).toHaveStyle({width: '120px'});
    // a video cannot grow past the end of its file (4 s)
    await drag(clipsOnTimeline()[0]!.querySelector('.ed-h.r')!, 400);
    await waitFor(() => expect(clipsOnTimeline()[0]).toHaveStyle({width: '160px'}));

    // dragging the picture before the talk swaps them
    await drag(clipsOnTimeline()[1]!, -200);
    await waitFor(() => expect(timeline().querySelector('[data-cid] .ed-clip-name')).toHaveTextContent(/./));
    const order = () => [...clipsOnTimeline()].sort((a, b) => parseFloat((a as HTMLElement).style.left) - parseFloat((b as HTMLElement).style.left)).map(c => c.textContent);
    await waitFor(() => expect(order()[0]).toMatch(/logo.png/));
    // one undo takes back the whole move
    fireEvent.keyDown(window, {key: 'z', ctrlKey: true});
    await waitFor(() => expect(order()[0]).toMatch(/talk.mp4/));
  });

  it('splits, duplicates, marks, locks tracks, changes a clip, adds text and changes the ratio', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    const main = () => shell.state.project.clips.filter(c => c.track === 'v1').sort((a, b) => a.start - b.start);

    // S splits at the playhead (1 s), Ctrl+D duplicates the part after it, Ctrl+Z takes that back
    fireEvent.keyDown(window, {key: 'ArrowRight', shiftKey: true});
    fireEvent.keyDown(window, {key: 's'});
    await waitFor(() => expect(main().map(c => [c.start, c.dur])).toEqual([[0, 1], [1, 3]]));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));
    fireEvent.keyDown(window, {key: 'd', ctrlKey: true});
    await waitFor(() => expect(main().map(c => [c.start, c.dur])).toEqual([[0, 1], [1, 3], [4, 3]]));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(3));
    fireEvent.keyDown(window, {key: 'z', ctrlKey: true});
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));

    // M puts a marker at the playhead
    fireEvent.keyDown(window, {key: 'm'});
    await waitFor(() => expect(timeline().querySelectorAll('.ed-marker')).toHaveLength(1));
    expect(shell.state.project.markers).toEqual([{t: 1}]);

    // a locked track keeps its clips
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Lock track'}));
    await waitFor(() => expect(within(timeline()).getByRole('button', {name: 'Unlock track'})).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.keyDown(window, {key: 'a', ctrlKey: true});
    fireEvent.keyDown(window, {key: 'Delete'});
    expect(main()).toHaveLength(2);
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Unlock track'}));
    await waitFor(() => expect(within(timeline()).getByRole('button', {name: 'Lock track'})).toBeInTheDocument());
    await waitFor(() => expect(timeline().querySelector('.ed-lane.locked')).toBeNull());

    // the details panel changes the selected clip: opacity 50%
    fireEvent.pointerDown(clipsOnTimeline()[0]!, {button: 0});
    const props = screen.getByRole('region', {name: 'Details and clip properties'});
    const opacity = within(props).getByRole('spinbutton', {name: 'Opacity'});
    fireEvent.change(opacity, {target: {value: '50'}});
    fireEvent.keyDown(opacity, {key: 'Enter'});
    await waitFor(() => expect(main()[0]!.opacity).toBe(0.5));

    // a Text preset adds a text clip at the playhead on the text track
    fireEvent.click(within(library()).getByRole('tab', {name: 'Text'}));
    fireEvent.click(within(library()).getByText('Title'));
    await waitFor(() => expect(shell.state.project.clips.find(c => c.track === 't1')).toMatchObject({text: 'Title', start: 1, dur: 3, size: 96}));

    // the ratio menu changes the frame
    fireEvent.click(within(screen.getByRole('region', {name: 'Player'})).getByRole('button', {name: 'Aspect ratio'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: /9:16/}));
    await waitFor(() => expect([shell.state.project.width, shell.state.project.height]).toEqual([720, 1280]));
  });

  it('aligns, crops and flips a clip, says when its track is locked, sets the background, and keeps quick marks', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    fireEvent.pointerDown(clipsOnTimeline()[0]!, {button: 0});
    const props = () => screen.getByRole('region', {name: 'Details and clip properties'});
    const clip = () => shell.state.project.clips[0]!;
    const number = (name: string, v: string) => {
      const box = within(props()).getByRole('spinbutton', {name});
      fireEvent.change(box, {target: {value: v}});
      fireEvent.keyDown(box, {key: 'Enter'});
    };
    // half size, then against the left edge: its box (the whole frame, halved) starts at the frame's edge
    number('Scale', '50');
    await waitFor(() => expect(clip().scale).toBe(0.5));
    fireEvent.click(within(props()).getByRole('button', {name: 'Align left'}));
    await waitFor(() => expect(clip().x).toBe(-320));
    // 20% cut from the left: what is left (512 px wide, its middle 64 px right of the clip's) goes to the edge
    number('Left', '20');
    await waitFor(() => expect(clip().crop).toEqual({left: 0.2}));
    fireEvent.click(within(props()).getByRole('button', {name: 'Align left'}));
    await waitFor(() => expect(clip().x).toBe(-448));
    fireEvent.click(within(props()).getByRole('button', {name: 'Flip horizontally'}));
    await waitFor(() => expect(clip().flip_h).toBe(true));
    // the Transform reset puts the flip back too
    fireEvent.click(within(props()).getByRole('button', {name: 'Reset Transform'}));
    await waitFor(() => expect(clip()).not.toHaveProperty('flip_h'));

    // on a locked track the details show but do not change
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Lock track'}));
    expect(await within(props()).findByText('This track is locked.')).toBeInTheDocument();
    expect(within(props()).getByRole('button', {name: 'Flip horizontally'})).toBeDisabled();
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Unlock track'}));
    await waitFor(() => expect(within(props()).queryByText('This track is locked.')).toBeNull());

    // I and O pressed one straight after the other keep both marks
    fireEvent.keyDown(window, {key: 'Home'});
    fireEvent.keyDown(window, {key: 'ArrowRight', shiftKey: true});
    fireEvent.keyDown(window, {key: 'i'});
    fireEvent.keyDown(window, {key: 'ArrowRight', shiftKey: true});
    fireEvent.keyDown(window, {key: 'o'});
    await waitFor(() => expect(shell.state.project.range).toEqual({in: 1, out: 2}));

    // Modify sets the colour behind the pictures
    fireEvent.keyDown(window, {key: 'Escape'});
    fireEvent.click(await within(props()).findByRole('button', {name: 'Modify'}));
    const settings = screen.getByRole('dialog', {name: 'Project settings'});
    fireEvent.click(within(settings).getByRole('button', {name: 'Background'}));
    const picker = within(settings).getByRole('dialog', {name: 'Background colour picker'});
    fireEvent.change(within(picker).getByLabelText('Hex colour'), {target: {value: '#33'}});
    expect(within(picker).getByRole('button', {name: 'Use colour'})).toBeDisabled();
    fireEvent.change(within(picker).getByLabelText('Hex colour'), {target: {value: '#336699'}});
    fireEvent.click(within(picker).getByRole('button', {name: 'Use colour'}));
    fireEvent.click(within(settings).getByRole('button', {name: 'Background'}));
    const reopened = within(settings).getByRole('dialog', {name: 'Background colour picker'});
    fireEvent.change(within(reopened).getByRole('slider', {name: 'Red'}), {target: {value: '255'}});
    fireEvent.keyDown(reopened, {key: 'Escape'});
    fireEvent.click(within(settings).getByRole('button', {name: 'Apply'}));
    await waitFor(() => expect(shell.state.project.background).toBe('#336699'));
    expect(within(props()).getByText('#336699')).toBeInTheDocument();
    fireEvent.click(within(props()).getByRole('button', {name: 'Modify'}));
    const modify = screen.getByRole('dialog', {name: 'Project settings'});
    fireEvent.click(within(modify).getByRole('button', {name: 'Background'}));
    const gradient = within(modify).getByRole('dialog', {name: 'Background colour picker'});
    fireEvent.click(within(gradient).getByRole('button', {name: 'Gradient'}));
    fireEvent.click(within(gradient).getByRole('button', {name: 'End colour'}));
    fireEvent.click(within(gradient).getByRole('button', {name: 'RGB'}));
    fireEvent.change(within(gradient).getByLabelText('RGB colour'), {target: {value: '255, 128, 0'}});
    fireEvent.click(within(gradient).getByRole('button', {name: 'Use colour'}));
    fireEvent.click(within(modify).getByRole('button', {name: 'Apply'}));
    await waitFor(() => expect(shell.state.project.background).toBe('linear-gradient(90deg in srgb, #336699, #ff8000)'));
  });

  it('searches the library', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    const search = await within(library()).findByRole('searchbox', {name: 'Search media'});
    fireEvent.change(search, {target: {value: 'logo'}});
    expect(within(library()).queryByText('talk.mp4')).not.toBeInTheDocument();
    expect(within(library()).getByText('logo.png')).toBeInTheDocument();
    fireEvent.change(search, {target: {value: 'nothing like it'}});
    expect(within(library()).getByText('No matching media.')).toBeInTheDocument();
  });

  it('renames the project and starts a new one from the main menu', async () => {
    render(<App />);
    await screen.findByText('Auto saved');
    fireEvent.click(screen.getByRole('button', {name: 'Main menu'}));
    const menu = screen.getByRole('menu', {name: 'Main menu'});
    expect(within(menu).getAllByRole('menuitem').map(x => x.textContent)).toEqual(['New project', 'Open project…', 'Recent projects', 'Rename project…', 'Save a copy…', 'Settings…Ctrl+,']);
    fireEvent.click(within(menu).getByRole('menuitem', {name: 'Rename project…'}));
    const box = screen.getByRole('textbox', {name: 'Project name'});
    fireEvent.change(box, {target: {value: 'Launch video'}});
    await act(async () => fireEvent.submit(box.closest('form')!));
    await waitFor(() => expect(document.querySelector('.ed-top-project')).toHaveTextContent('Launch video'));
    expect(screen.queryByRole('dialog', {name: 'Rename'})).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'Main menu'}));
    fireEvent.click(within(screen.getByRole('menu', {name: 'Main menu'})).getByRole('menuitem', {name: 'New project'}));
    await waitFor(() => expect(document.querySelector('.ed-top-project')).toHaveTextContent('Untitled project'));
    expect(screen.queryByRole('menu', {name: 'Main menu'})).not.toBeInTheDocument();
    expect(within(timeline()).getByRole('button', {name: 'Undo'})).toBeDisabled();
  });

  it('exports with a preset, shows the progress and can cancel', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', {name: 'Export'}));
    expect(await screen.findByText('Add something to the timeline first.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', {name: 'Export'})).toBeNull();

    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', {name: 'Export'}));
    const dialog = await screen.findByRole('dialog', {name: 'Export'});
    expect(within(dialog).getByText('1920 × 1080')).toBeInTheDocument(); // 1080p of a 16:9 project
    expect(within(dialog).getByText('Length').nextElementSibling).toHaveTextContent('4s');
    expect(within(dialog).getByRole('button', {name: 'Frame rate'})).toHaveTextContent('60 fps');
    expect(within(dialog).getByRole('button', {name: 'Bit rate'})).toHaveTextContent('Best (recommended)');
    // a vertical preset warns that the video is 16:9, and sets its resolution, rate and quality
    fireEvent.click(within(dialog).getByRole('button', {name: 'Preset'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: /^TikTok/}));
    expect(within(dialog).getByText(/This preset is 9:16; your video is 16:9/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', {name: 'Resolution'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: '720p'}));
    expect(within(dialog).getByRole('button', {name: 'Preset'})).toHaveTextContent('Custom'); // a change of your own
    fireEvent.click(within(dialog).getByRole('button', {name: 'Bit rate'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: 'High'}));
    fireEvent.click(within(dialog).getByRole('button', {name: 'Export'}));

    await waitFor(() => expect(shell.exports.start).toHaveBeenCalledWith({width: 1280, height: 720, fps: 60, crf: 19, path: 'C:/out/My film.mp4', range: null}));
    expect(screen.queryByRole('dialog', {name: 'Export'})).toBeNull();
    const player = screen.getByRole('region', {name: 'Player'});
    act(() => shell.exports.progress?.(0.42));
    expect(within(player).getByText('Exporting… 42%')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Export'})).toBeDisabled();
    fireEvent.click(within(player).getByRole('button', {name: 'Cancel'}));
    expect(shell.exports.cancel).toHaveBeenCalled();
    act(() => shell.exports.done?.({path: 'C:/out/My film.mp4', error: null, cancelled: true}));
    expect(await screen.findByText('Export cancelled')).toBeInTheDocument();
    expect(player.querySelector('.ed-export')).not.toBeVisible();

    // a finished export says where it went
    fireEvent.click(screen.getByRole('button', {name: 'Export'}));
    fireEvent.click(within(await screen.findByRole('dialog', {name: 'Export'})).getByRole('button', {name: 'Export'}));
    await waitFor(() => expect(shell.exports.start).toHaveBeenCalledTimes(2));
    act(() => shell.exports.done?.({path: 'C:\\out\\My film.mp4', error: null, cancelled: false}));
    expect(await screen.findByText('Exported My film.mp4')).toBeInTheDocument();
  });

  it('changes speed and colour, adds and removes tracks, mixes, and offers every export format', async () => {
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    const props = () => screen.getByRole('region', {name: 'Details and clip properties'});
    const clip = () => shell.state.project.clips[0]!;

    // Speed: 2x shows the same 4 s of the file in 2 s
    fireEvent.click(within(props()).getByRole('tab', {name: 'Speed'}));
    fireEvent.click(within(props()).getByRole('button', {name: '2×'}));
    await waitFor(() => expect(clip()).toMatchObject({speed: 2, dur: 2}));
    expect(clipsOnTimeline()[0]).toHaveStyle({width: '80px'});
    // a filter from the library sets the colour, and the details panel's Adjust slider shows it
    fireEvent.click(within(library()).getByRole('tab', {name: 'Filters'}));
    fireEvent.click(within(library()).getByRole('button', {name: 'Black & white'}));
    await waitFor(() => expect(clip().adj).toEqual({saturation: -100, contrast: 15}));
    fireEvent.click(within(props()).getByRole('tab', {name: 'Adjust'}));
    expect(within(props()).getByRole('slider', {name: 'Saturation'})).toHaveValue('-100');
    expect(within(props()).queryByRole('button', {name: 'Black & white'})).toBeNull(); // filters are the library's

    // keyframes live in the rows: a diamond adds one and the property's lane appears under it; Escape leaves the clip
    fireEvent.click(within(props()).getByRole('tab', {name: 'Video'}));
    fireEvent.click(within(props()).getByRole('button', {name: 'Scale keyframe'}));
    await waitFor(() => expect(clip().keyframes?.scale).toHaveLength(1));
    expect(within(props()).getByRole('group', {name: 'Scale keyframes'})).toBeInTheDocument();
    fireEvent.keyDown(window, {key: 'Escape'});
    await waitFor(() => expect(within(props()).queryByRole('tab', {name: 'Video'})).toBeNull());
    fireEvent.pointerDown(clipsOnTimeline()[0]!, {button: 0});

    // Track menu: add a picture track above the main track, then delete it
    const heads = () => [...screen.getByRole('complementary', {name: 'Tracks'}).querySelectorAll('.ed-head')].map(h => h.getAttribute('data-track'));
    // (the empty text and audio tracks every project starts with stay hidden; a track you add shows)
    expect(heads()).toEqual(['v1']);
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Track options'}));
    fireEvent.click(await screen.findByRole('menuitem', {name: 'Add picture track'}));
    await waitFor(() => expect(shell.state.project.tracks.map(t => t.kind)).toEqual(['text', 'overlay', 'video', 'audio']));
    await waitFor(() => expect(heads()).toHaveLength(2));
    fireEvent.click(within(timeline()).getAllByRole('button', {name: 'Track options'})[0]!);
    fireEvent.click(await screen.findByRole('menuitem', {name: 'Delete track'}));
    await waitFor(() => expect(heads()).toEqual(['v1']));
    // the main track cannot be deleted
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Track options'}));
    expect(await screen.findByRole('menuitem', {name: 'The main track stays'})).toBeDisabled();
    // the whole track's colour, from its menu: the head and the lane take it
    fireEvent.click(screen.getByRole('button', {name: 'Teal track'}));
    await waitFor(() => expect(shell.state.project.tracks.find(t => t.id === 'v1')?.color).toBe('teal'));
    await waitFor(() => expect(timeline().querySelector('.ed-lane[data-track="v1"]')).toHaveAttribute('data-tinted'));
    expect(timeline().querySelector('.ed-head[data-track="v1"]')).toHaveStyle({'--tc': '#64a09a'});
    fireEvent.click(within(timeline()).getByRole('button', {name: 'Track options'}));

    // Mixer: mute the main track from it
    fireEvent.click(screen.getByRole('menuitem', {name: 'Mixer…'}));
    const mixer = await screen.findByRole('dialog', {name: 'Mixer'});
    fireEvent.click(within(mixer).getByRole('button', {name: 'Mute Main'}));
    await waitFor(() => expect(shell.state.project.tracks.find(t => t.id === 'v1')?.muted).toBe(true));
    fireEvent.click(within(mixer).getByRole('button', {name: 'Done'}));

    // Export: a GIF is at most 480p; sound only hides the picture settings
    fireEvent.click(screen.getByRole('button', {name: 'Export'}));
    const dialog = await screen.findByRole('dialog', {name: 'Export'});
    fireEvent.click(within(dialog).getByRole('button', {name: 'Format'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: 'gif'}));
    expect(within(dialog).getByText('854 × 480')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', {name: 'Bit rate'})).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', {name: 'Preset'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: 'Sound only (MP3)'}));
    expect(within(dialog).getByRole('button', {name: 'Format'})).toHaveTextContent('mp3 (sound only)');
    expect(within(dialog).queryByRole('button', {name: 'Resolution'})).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Sound only: the same mix/)).toBeInTheDocument();
  });
});

describe('the library', () => {
  it('adds a sound effect at the playhead (made once), and a filter shows in the details panel', async () => {
    const addSound = vi.spyOn((await import('@/lib/ipc')).project, 'addSound');
    render(<App />);
    fireEvent.click(await within(library()).findByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    fireEvent.keyDown(window, {key: 'ArrowRight'}); // one frame in

    fireEvent.click(within(library()).getByRole('tab', {name: 'Audio'}));
    fireEvent.click(within(library()).getByRole('button', {name: 'Sound effects'}));
    fireEvent.click(within(library()).getByRole('button', {name: 'Add Whoosh'}));
    await waitFor(() => expect(shell.state.project.clips.filter(c => c.track === 'a1')).toHaveLength(1));
    const whoosh = shell.state.project.media.find(m => m.name === 'SFX Whoosh.wav')!;
    expect(shell.state.project.clips.find(c => c.track === 'a1')).toMatchObject({media: whoosh.id, start: 1 / 30, dur: 0.9});
    const wav = addSound.mock.calls[0]![1] as Uint8Array;
    expect(String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12))).toBe('RIFFWAVE');
    // the second time the same file is used again
    fireEvent.keyDown(window, {key: 'End'});
    fireEvent.click(within(library()).getByRole('button', {name: 'Add Whoosh'}));
    await waitFor(() => expect(shell.state.project.clips.filter(c => c.track === 'a1')).toHaveLength(2));
    expect(addSound).toHaveBeenCalledTimes(1);
    // the file is listed under Imported audio
    fireEvent.click(within(library()).getByRole('button', {name: 'Imported audio'}));
    expect(within(library()).getByRole('button', {name: 'Add SFX Whoosh.wav to the timeline'})).toBeInTheDocument();

    // a filter from the library: the clip takes it, the details panel shows it chosen and keeps it
    const video = () => shell.state.project.clips.find(c => c.track === 'v1')!;
    fireEvent.pointerDown(timeline().querySelector(`.ed-clip[data-cid="${video().id}"]`)!, {button: 0});
    fireEvent.click(within(library()).getByRole('tab', {name: 'Filters'}));
    fireEvent.click(within(library()).getByRole('button', {name: 'Black & white'}));
    await waitFor(() => expect(video().adj).toEqual({saturation: -100, contrast: 15}));
    expect(within(library()).getByRole('button', {name: 'Black & white'})).toHaveAttribute('aria-pressed', 'true');
    const props = screen.getByRole('region', {name: 'Details and clip properties'});
    fireEvent.click(within(props).getByRole('tab', {name: 'Adjust'}));
    await waitFor(() => expect(within(props).getByRole('slider', {name: 'Saturation'})).toHaveValue('-100'));
    const opacityTab = within(props).getByRole('tab', {name: 'Video'});
    fireEvent.click(opacityTab);
    const opacity = within(props).getByRole('spinbutton', {name: 'Opacity'});
    fireEvent.change(opacity, {target: {value: '50'}});
    fireEvent.keyDown(opacity, {key: 'Enter'});
    await waitFor(() => expect(video().opacity).toBe(0.5));
    expect(video().adj).toEqual({saturation: -100, contrast: 15});
  });
});

describe('the top bar', () => {
  it('shows the project name, switches the layout, lists recent projects, says Saving… and titles the window', async () => {
    const ipc = await import('@/lib/ipc');
    const {APP_NAME} = await import('@/app/brand');
    localStorage.removeItem('editor-layout');
    render(<App />);
    await screen.findByText('Auto saved');
    const bar = () => document.querySelector('.ed-top-project')!;
    expect(bar()).toHaveTextContent('Untitled project');
    expect(ipc.windowControls.setTitle).toHaveBeenCalledWith(`Untitled project · ${APP_NAME}`);
    // the middle keeps the project's name when a video goes on the timeline
    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    expect(bar()).toHaveTextContent('Untitled project');

    // Layout: Media puts the preview on the right; the choice is remembered
    const workspace = document.querySelector('.ed-workspace')!;
    expect(workspace).toHaveAttribute('data-layout', 'default');
    fireEvent.click(screen.getByRole('button', {name: 'Layout'}));
    const layouts = screen.getByRole('menu', {name: 'Layout'});
    expect(within(layouts).getByRole('menuitemradio', {name: 'Default'})).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(layouts).getByRole('menuitemradio', {name: 'Media'}));
    expect(workspace).toHaveAttribute('data-layout', 'media');
    expect(localStorage.getItem('editor-layout')).toBe('media');
    expect(screen.queryByRole('menu', {name: 'Layout'})).toBeNull();

    // a change that takes a moment: Saving… until the shell answers
    let saved!: () => void;
    const rename = vi.mocked(ipc.project.rename);
    rename.mockImplementationOnce(name => new Promise(r => (saved = () => r(shell.change(p => void (p.name = name))))));
    // the name in the middle renames the project
    fireEvent.click(screen.getByRole('button', {name: 'Project name'}));
    const box = screen.getByRole('textbox', {name: 'Project name'});
    fireEvent.change(box, {target: {value: 'Launch video'}});
    fireEvent.submit(box.closest('form')!);
    expect(await screen.findByText('Saving…')).toBeInTheDocument();
    await act(async () => saved());
    await waitFor(() => expect(screen.getByText('Auto saved')).toBeInTheDocument());

    // Recent projects: the open one ticked; another opens
    fireEvent.click(screen.getByRole('button', {name: 'Main menu'}));
    fireEvent.click(within(screen.getByRole('menu', {name: 'Main menu'})).getByRole('menuitem', {name: 'Recent projects'}));
    const recent = screen.getByRole('menu', {name: 'Switch project'});
    expect(await within(recent).findByRole('menuitemradio', {name: 'Untitled project'})).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(recent).getByRole('menuitemradio', {name: 'Old film'}));
    expect(ipc.project.open).toHaveBeenCalledWith('C:/projects/old.json');
    await waitFor(() => expect(bar()).toHaveTextContent('Old film'));
    expect(screen.queryByText('Saving…')).toBeNull(); // opening writes nothing
    expect(ipc.windowControls.setTitle).toHaveBeenLastCalledWith(`Old film · ${APP_NAME}`);
  });
});

describe('the timeline tools', () => {
  it('groups with Ctrl+G, labels from the clip menu, swaps, and pastes attributes from a dialog', async () => {
    render(<App />);
    await screen.findByText('Auto saved');
    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add logo.png to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(2));
    const clips = () => [...clipsOnTimeline()] as HTMLElement[];
    const el = (id: string) => timeline().querySelector<HTMLElement>(`[data-cid="${id}"]`)!;
    const click = (node: Element, more = {}) => {
      fireEvent.pointerDown(node, {button: 0, ...more});
      fireEvent.pointerUp(window);
    };
    const [a, b] = shell.state.project.clips.map(c => c.id) as [string, string];

    // Ctrl+click adds the first to the selection; Ctrl+G groups them, a click then takes the whole group
    click(el(a), {ctrlKey: true});
    fireEvent.keyDown(window, {key: 'g', ctrlKey: true});
    await waitFor(() => expect(timeline().querySelectorAll('.ed-linked')).toHaveLength(2));
    expect(shell.state.project.clips[0]!.group).toBe(shell.state.project.clips[1]!.group);
    fireEvent.keyDown(window, {key: 'Escape'});
    await waitFor(() => expect(clips().filter(c => c.classList.contains('sel'))).toHaveLength(0));
    click(el(a));
    await waitFor(() => expect(clips().filter(c => c.classList.contains('sel'))).toHaveLength(2));
    fireEvent.keyDown(window, {key: 'G', ctrlKey: true, shiftKey: true});
    await waitFor(() => expect(timeline().querySelectorAll('.ed-linked')).toHaveLength(0));

    // the tool bar keeps the everyday edits; grouping is in the clip menu
    const bar = within(timeline()).getByRole('group', {name: 'Clip edits'});
    expect(within(bar).getAllByRole('button').map(x => x.getAttribute('aria-label'))).toEqual(['Split', 'Delete left', 'Delete right', 'Delete', 'Duplicate', 'Freeze frame', 'Marker']);
    for (const gone of ['Import media to Library', 'Record screen', 'Mixer', 'Combine selected clips', 'Ripple delete'])
      expect(within(timeline()).queryByRole('button', {name: gone})).toBeNull();
    // (both are still selected)
    expect(clips().filter(c => c.classList.contains('sel'))).toHaveLength(2);
    fireEvent.contextMenu(el(b));
    fireEvent.click(screen.getByRole('menuitem', {name: /^Group clips/}));
    await waitFor(() => expect(timeline().querySelectorAll('.ed-linked')).toHaveLength(2));
    fireEvent.contextMenu(el(b));
    fireEvent.click(screen.getByRole('menuitem', {name: /^Ungroup/}));
    await waitFor(() => expect(timeline().querySelectorAll('.ed-linked')).toHaveLength(0));

    // Clip colour… from the clip menu colours the selection
    fireEvent.contextMenu(el(b));
    fireEvent.click(screen.getByRole('menuitem', {name: 'Clip colour…'}));
    fireEvent.click(screen.getByRole('menuitem', {name: 'Teal'}));
    await waitFor(() => expect(clips().filter(c => c.classList.contains('labelled'))).toHaveLength(2));
    expect(el(a).style.getPropertyValue('--lc')).toBe('#64a09a');

    // Ctrl+Alt+→ swaps the selected clip with the one after it
    click(el(a));
    await waitFor(() => expect(clips().filter(c => c.classList.contains('sel'))).toHaveLength(1));
    fireEvent.keyDown(window, {key: 'ArrowRight', ctrlKey: true, altKey: true});
    await waitFor(() => expect(shell.state.project.clips.find(c => c.id === b)!.start).toBe(0));

    // copy one clip, select the other, and paste its attributes
    fireEvent.keyDown(window, {key: 'c', ctrlKey: true});
    click(el(b));
    fireEvent.keyDown(window, {key: 'v', ctrlKey: true, altKey: true});
    const dialog = await screen.findByRole('dialog', {name: 'Paste attributes'});
    expect(within(dialog).getByRole('switch', {name: /Keyframes/})).not.toBeChecked();
    expect(within(dialog).getByRole('switch', {name: /Position, size/})).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', {name: 'Paste'}));
    await waitFor(() => expect(screen.queryByRole('dialog', {name: 'Paste attributes'})).toBeNull());
    await waitFor(() => expect(document.body.textContent).toContain('Pasted onto 1 clip'));
  });
});

describe('the cover and the timeline check', () => {
  it('shows the cover beside the main track, removes it, and checks the timeline from the range menu and the export', async () => {
    const ipc = await import('@/lib/ipc');
    vi.mocked(ipc.project.cover).mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    URL.createObjectURL ??= () => 'blob:cover';
    URL.revokeObjectURL ??= () => {};
    render(<App />);
    await screen.findByText('Auto saved');
    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(1));
    const c = shell.state.project.clips[0]!;

    const cover = await within(timeline()).findByRole('button', {name: 'Edit cover'});
    expect(cover.querySelector('img')).not.toBeNull();
    expect(cover.closest('.ed-cover')).not.toHaveAttribute('hidden');
    fireEvent.click(cover);
    const menu = screen.getByRole('menu', {name: 'Video cover'});
    expect(within(menu).getAllByRole('menuitem').map(b => b.textContent)).toEqual(['Use current frame', 'Upload image', 'Download cover', 'Remove cover']);
    fireEvent.click(within(menu).getByRole('menuitem', {name: 'Remove cover'}));
    await waitFor(() => expect(ipc.project.setCover).toHaveBeenCalledWith(null));
    expect(await within(timeline()).findByRole('button', {name: 'Add cover'})).toBeInTheDocument();

    // Check timeline from the More menu: the clip whose file is gone, then Dismiss
    vi.mocked(ipc.project.missingMedia).mockResolvedValue([c.media!]);
    fireEvent.click(within(timeline()).getByRole('button', {name: 'More timeline tools'}));
    fireEvent.click(screen.getByRole('menuitem', {name: 'Check timeline'}));
    const panel = within(timeline()).getByRole('region', {name: 'Timeline review'});
    await waitFor(() => expect(within(panel).getByRole('status')).toHaveTextContent('1 issue to check'));
    expect(panel).toHaveTextContent('Missing media: talk.mp4');
    fireEvent.click(within(panel).getByRole('button', {name: 'Dismiss'}));
    expect(within(panel).getByRole('status')).toHaveTextContent('No issues to review.');
    fireEvent.click(within(panel).getByRole('button', {name: 'Close timeline review'}));
    expect(panel).toHaveAttribute('hidden');

    // from the export dialog: the check, then Back to export
    fireEvent.click(screen.getByRole('button', {name: 'Export'}));
    const dialog = await screen.findByRole('dialog', {name: 'Export'});
    fireEvent.click(within(dialog).getByRole('button', {name: 'Check timeline'}));
    expect(screen.queryByRole('dialog', {name: 'Export'})).toBeNull();
    fireEvent.click(await within(panel).findByRole('button', {name: 'Back to export'}));
    expect(await screen.findByRole('dialog', {name: 'Export'})).toBeInTheDocument();
  });
});

describe('transitions', () => {
  it('selects a cut, sets its transition and length, uses it on every cut, and takes it away with Delete', async () => {
    render(<App />);
    await screen.findByText('Auto saved');
    fireEvent.click(within(library()).getByRole('button', {name: 'Import media'}));
    for (let i = 0; i < 3; i++) fireEvent.click(await within(library()).findByRole('button', {name: 'Add talk.mp4 to the timeline'}));
    await waitFor(() => expect(clipsOnTimeline()).toHaveLength(3));
    const [, b, c] = shell.state.project.clips.map(x => x.id) as [string, string, string];
    const joins = () => [...timeline().querySelectorAll<HTMLElement>('.ed-join')];
    expect(joins().map(j => j.dataset.join)).toEqual([b, c]);
    expect(joins()[0]).toHaveAttribute('title', 'Add a transition');

    // a cut opens the Transition panel in place of the details; the library's Transitions tab chooses one
    fireEvent.click(joins()[0]!);
    const panel = await screen.findByRole('region', {name: 'Details and clip properties'});
    expect(within(panel).getByRole('heading', {level: 2})).toHaveTextContent('Transition');
    expect(panel).toHaveTextContent('Choose a transition for this cut');
    expect(joins()[0]).toHaveClass('sel');
    fireEvent.click(within(library()).getByRole('tab', {name: 'Transitions'}));
    fireEvent.click(library().querySelector('[data-lib-transition="wipe"]')!);
    await waitFor(() => expect(shell.state.project.clips.find(x => x.id === b)!.trans).toEqual({type: 'wipe', dur: 0.6}));
    await waitFor(() => expect(joins()[0]).toHaveClass('on'));
    expect(joins()[0]).toHaveAttribute('title', 'Wipe');

    // the length: shown while it moves, saved when let go
    const slider = await waitFor(() => panel.querySelector<HTMLInputElement>('#ed-trd')!);
    fireEvent.change(slider, {target: {value: '1.2'}});
    expect(panel.querySelector('[data-trd]')).toHaveTextContent('1.2');
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(shell.state.project.clips.find(x => x.id === b)!.trans).toEqual({type: 'wipe', dur: 1.2}));

    // another style keeps the length
    fireEvent.click(library().querySelector('[data-lib-transition="dissolve"]')!);
    await waitFor(() => expect(shell.state.project.clips.find(x => x.id === b)!.trans).toEqual({type: 'dissolve', dur: 1.2}));

    // every cut: the library's scope switch, with the selected cut's length
    fireEvent.click(library().querySelector('[data-transition-scope]')!);
    fireEvent.click(library().querySelector('[data-lib-transition="wipe"]')!);
    await waitFor(() => expect(shell.state.project.clips.find(x => x.id === c)!.trans).toEqual({type: 'wipe', dur: 1.2}));
    expect(document.body.textContent).toContain('Applied 2 transitions.');
    fireEvent.click(library().querySelector('[data-transition-scope]')!);

    // Delete takes the selected cut's transition away (the clips stay); Escape leaves the cut
    fireEvent.keyDown(window, {key: 'Delete'});
    await waitFor(() => expect(shell.state.project.clips.find(x => x.id === b)!.trans).toBeUndefined());
    expect(shell.state.project.clips).toHaveLength(3);
    fireEvent.keyDown(window, {key: 'Escape'});
    await waitFor(() => expect(screen.getByRole('region', {name: 'Details and clip properties'})).not.toHaveTextContent('Transition'));
    expect(joins()[0]).not.toHaveClass('sel');
  });
});
