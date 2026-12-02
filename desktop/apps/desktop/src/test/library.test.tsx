// The library: its tools (keys, categories), the Filters tab on the selected clip, the Text
// kinds and styles as clip fields, the Audio tab's files and sound effects with their preview, the media browser and its sort menu, and transitions.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import type {Clip, Project} from '@/types/project';

vi.mock('@/lib/ipc', () => ({mediaUrl: (p: string) => `asset://${p}`}));
const {MediaLibrary} = await import('@/features/library/MediaLibrary');
const {filterArt, textStyle, textType, withFilter} = await import('@/features/library/presets');
const {sfxName, toWav} = await import('@/features/library/sounds');

afterEach(() => vi.restoreAllMocks());

const project = (more: Partial<Project> = {}): Project => ({
  version: 1,
  id: 'p',
  name: 'P',
  width: 1280,
  height: 720,
  fps: 30,
  tracks: [
    {id: 'v1', kind: 'video'},
    {id: 'o1', kind: 'overlay', locked: true},
    {id: 'a1', kind: 'audio'},
  ],
  media: [
    {id: 'v', name: 'beach.mp4', kind: 'video', duration: 8, path: 'C:/m/beach.mp4'},
    {id: 's', name: 'song.mp3', kind: 'audio', duration: 65, path: 'C:/m/song.mp3'},
  ],
  clips: [
    {id: 'c1', track: 'v1', start: 0, dur: 8, media: 'v'},
    {id: 'c2', track: 'o1', start: 0, dur: 8, media: 'v'},
  ],
  ...more,
});

const show = (selection: string[] = [], p = project()) => {
  const on = {onImport: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onAddText: vi.fn(), onAddSound: vi.fn(async () => {}), onChangeClip: vi.fn(), onError: vi.fn()};
  const view = render(<MediaLibrary project={p} selection={selection} {...on} />);
  const lib = screen.getByRole('region', {name: 'Media library'});
  const tab = (name: string) => fireEvent.click(within(lib).getByRole('tab', {name}));
  const category = (name: string) => fireEvent.click(within(lib).getByRole('button', {name}));
  return {on, lib, tab, category, view};
};

describe('library lists', () => {
  it('makes text kinds and styles into clip fields for the frame', () => {
    expect(textType(0, 720)).toEqual({text: 'Title', size: 96, color: '#ffffff', dur: 3});
    expect(textType(3, 720)).toMatchObject({text: 'Caption', text_box: true, box_color: '#000000', shadow: false, y: 230});
    expect(textStyle(0, 1280, 720)).toEqual({
      text: 'Name Surname',
      size: 40,
      color: '#ffffff',
      dur: 4,
      text_box: true,
      box_color: '#000000',
      align: 'left',
      shadow: false,
      x: -256,
      y: 245,
    });
    expect(textStyle(1, 720, 1280)).toMatchObject({size: 54}); // portrait: smaller, as on the web
    expect(textStyle(1, 1280, 720)).toMatchObject({text: 'Big news', size: 96, stroke: 6, stroke_color: '#000000', upper: true});
  });

  it('applies a filter or takes it away, and writes a sound as a WAV file', () => {
    const c: Clip = {id: 'c', track: 'v1', start: 0, dur: 1, media: 'v', adj: {blur: 4}};
    expect(withFilter(c, 'warm').adj).toEqual({temperature: 40, saturation: 10});
    expect(withFilter(c, 'none')).not.toHaveProperty('adj');
    expect(filterArt({temperature: 40, saturation: 10})).toBe('saturate(1.1) sepia(0.2)'); // as the web's cards
    expect(filterArt({temperature: -40})).toBe('hue-rotate(-8deg)');
    expect(sfxName('subhit')).toBe('SFX Sub impact.wav');
    const wav = toWav({numberOfChannels: 2, length: 3, sampleRate: 48000, getChannelData: () => new Float32Array([0, 1, -1])});
    const d = new DataView(wav.buffer);
    expect(wav.length).toBe(44 + 12);
    expect([d.getUint32(24, true), d.getUint16(22, true), d.getInt16(44 + 4, true), d.getInt16(44 + 8, true)]).toEqual([48000, 2, 32767, -32768]);
  });
});

describe('a media file’s right-click menu', () => {
  it('adds it, removes it, or teaches the brain from a video', () => {
    const onTeach = vi.fn();
    const on = {onImport: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onAddText: vi.fn(), onAddSound: vi.fn(async () => {}), onChangeClip: vi.fn(), onError: vi.fn()};
    render(<MediaLibrary project={project()} selection={[]} {...on} onTeach={onTeach} />);
    const tile = (name: string) => screen.getByRole('option', {name: new RegExp(name)});
    fireEvent.contextMenu(tile('beach.mp4'));
    expect(screen.getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Add to the timeline', 'Teach the brain…', 'Remove from projectDel']);
    fireEvent.click(screen.getByRole('menuitem', {name: 'Teach the brain…'}));
    expect(onTeach).toHaveBeenCalledWith('C:/m/beach.mp4');
    fireEvent.contextMenu(tile('song.mp3'));
    expect(screen.queryByRole('menuitem', {name: 'Teach the brain…'})).not.toBeInTheDocument(); // only videos
    fireEvent.click(screen.getByRole('menuitem', {name: /Remove from project/}));
    expect(on.onRemove).toHaveBeenCalledWith('s');
  });
});

describe('the library tabs', () => {
  it('moves between tabs with the arrow keys, Home and End', () => {
    const {lib} = show();
    const selected = () => within(lib).getByRole('tab', {selected: true}).textContent;
    fireEvent.keyDown(within(lib).getByRole('tab', {name: 'Media'}), {key: 'ArrowRight'});
    expect(selected()).toBe('Audio');
    expect(document.activeElement).toBe(within(lib).getByRole('tab', {name: 'Audio'}));
    fireEvent.keyDown(document.activeElement!, {key: 'End'});
    expect(selected()).toBe('Filters');
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowDown'});
    expect(selected()).toBe('Media');
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowUp'});
    expect(selected()).toBe('Filters');
    expect(within(lib).getAllByRole('tab').map(t => t.textContent)).toEqual(['Media', 'Audio', 'Text', 'Captions', 'Transitions', 'Filters']);
  });

  it('imports and exports subtitle files and picks a caption look; captions from speech stay off for now', () => {
    const on = {onImportSubtitles: vi.fn(), onExportSrt: vi.fn(), onCaptionLook: vi.fn()};
    const cap = {id: 'c', track: 't9', start: 0, dur: 2, text: 'Hi', caption: {look: 'boxed'}};
    const p = project({tracks: [{id: 't9', kind: 'text', name: 'Captions'}, ...project().tracks], clips: [cap]});
    render(<MediaLibrary project={p} selection={[]} onImport={vi.fn()} onAdd={vi.fn()} onRemove={vi.fn()} onAddText={vi.fn()} onAddSound={vi.fn(async () => {})} onChangeClip={vi.fn()} onError={vi.fn()} {...on} />);
    const lib = screen.getByRole('region', {name: 'Media library'});
    fireEvent.click(within(lib).getByRole('tab', {name: 'Captions'}));
    const category = (name: string) => fireEvent.click(within(lib).getByRole('button', {name}));
    expect(within(lib).getByText(/Checking whether this computer can read speech/)).toBeInTheDocument();
    expect(within(lib).getByRole('button', {name: 'Generate captions'})).toBeDisabled();
    category('Caption styles');
    expect(within(lib).getByRole('button', {name: 'Boxed'})).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(lib).getByRole('button', {name: 'Karaoke'}));
    expect(on.onCaptionLook).toHaveBeenCalledWith('karaoke');
    category('Subtitle files');
    fireEvent.click(within(lib).getByRole('button', {name: 'Import SRT or VTT'}));
    fireEvent.click(within(lib).getByRole('button', {name: 'Export SRT'}));
    expect(on.onImportSubtitles).toHaveBeenCalledOnce();
    expect(on.onExportSrt).toHaveBeenCalledOnce();
  });

  it('generates captions from speech when this computer can, shows how far it is and stops', () => {
    const status = {runtime: true, model: 'omni-1B', downloadMb: 751, modelDir: 'C:/models', error: null};
    const auto = {status, listening: null, onGenerate: vi.fn(), onCancel: vi.fn()};
    const cap = {id: 'c', track: 't9', start: 0, dur: 2, text: 'Hi', caption: {look: 'clean'}};
    const p = project({tracks: [{id: 't9', kind: 'text', name: 'Captions'}, ...project().tracks], clips: [cap]});
    const props = {selection: [], onImport: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onAddText: vi.fn(), onAddSound: vi.fn(async () => {}), onChangeClip: vi.fn(), onError: vi.fn()};
    const view = render(<MediaLibrary project={p} {...props} autoCaptions={auto} />);
    const lib = screen.getByRole('region', {name: 'Media library'});
    fireEvent.click(within(lib).getByRole('tab', {name: 'Captions'}));
    expect(within(lib).getByText(/read on this computer/)).toBeInTheDocument();
    fireEvent.click(within(lib).getByRole('checkbox', {name: 'Replace existing captions'}));
    fireEvent.click(within(lib).getByRole('button', {name: 'Generate captions'}));
    expect(auto.onGenerate).toHaveBeenCalledWith(true);
    view.rerender(<MediaLibrary project={p} {...props} autoCaptions={{...auto, listening: {file: 1, files: 2, done: 1, total: 2}}} />);
    expect(within(lib).getByRole('status')).toHaveTextContent('Listening to file 2 of 2… 75%');
    fireEvent.click(within(lib).getByRole('button', {name: 'Cancel'}));
    expect(auto.onCancel).toHaveBeenCalledOnce();
    // no model yet: it says where it looks and how big it is
    view.rerender(<MediaLibrary project={p} {...props} autoCaptions={{...auto, status: {...status, model: null}}} />);
    expect(within(lib).getByText(/not on this computer yet \(about 751 MB\)\. It is looked for in C:\/models/)).toBeInTheDocument();
    expect(within(lib).getByRole('button', {name: 'Generate captions'})).toBeDisabled();
  });

  it('offers no SRT export while there are no captions', () => {
    const {lib, tab, category} = show();
    tab('Captions');
    category('Subtitle files');
    expect(within(lib).getByRole('button', {name: 'Export SRT'})).toBeDisabled();
  });

  it('browses media by category, searches, sorts from its menu, and invites an import when there is none', () => {
    const p = project({media: [...project().media, {id: 'i', name: 'animal.png', kind: 'image', path: 'C:/m/animal.png'}]});
    const {lib, category, on, view} = show([], p);
    const names = () => [...lib.querySelectorAll('.cc-tile')].map(t => t.getAttribute('title'));
    expect(within(lib).getAllByRole('button', {name: /^(All|On the timeline|Videos|Photos|Audio)$/}).map(b => b.textContent)).toEqual(['All', 'On the timeline', 'Videos', 'Photos', 'Audio']);
    expect(names()).toEqual(['beach.mp4', 'song.mp3', 'animal.png']);
    category('Photos');
    expect(names()).toEqual(['animal.png']);
    category('On the timeline');
    expect(names()).toEqual(['beach.mp4']);
    category('All');
    // the sort menu
    fireEvent.click(within(lib).getByRole('button', {name: 'Sort media'}));
    const menu = screen.getByRole('menu', {name: 'Sort media'});
    expect(within(menu).getAllByRole('menuitemradio').map(b => b.textContent)).toEqual(['Import order', 'Newest first', 'Name A–Z']);
    fireEvent.click(within(menu).getByRole('menuitemradio', {name: 'Name A–Z'}));
    expect(screen.queryByRole('menu', {name: 'Sort media'})).toBeNull();
    expect(names()).toEqual(['animal.png', 'beach.mp4', 'song.mp3']);
    expect(within(lib).getByRole('button', {name: 'Sort media'})).toHaveTextContent('Name A–Z');
    // nothing imported: one invitation, no chips
    view.unmount();
    const empty = show([], project({media: [], clips: []}));
    expect(within(empty.lib).queryByRole('navigation', {name: 'Library categories'})).toBeNull();
    fireEvent.click(within(empty.lib).getByRole('button', {name: 'Import media'}));
    expect(empty.on.onImport).toHaveBeenCalled();
    expect(on.onImport).not.toHaveBeenCalled();
  });

  it('applies a filter to the one unlocked picture selected, by category', () => {
    let {lib, tab, category, on, view} = show();
    tab('Filters');
    expect(within(lib).getByText('Select an unlocked video or photo to apply a filter.')).toBeInTheDocument();
    expect(within(lib).getByRole('button', {name: 'Vivid'})).toBeDisabled();
    view.unmount();

    // a clip on a locked track cannot take one
    ({lib, tab, view} = show(['c2']));
    tab('Filters');
    expect(within(lib).getByRole('button', {name: 'Vivid'})).toBeDisabled();
    view.unmount();

    ({lib, tab, category, on} = show(['c1'], project({clips: [{id: 'c1', track: 'v1', start: 0, dur: 8, media: 'v', adj: {saturation: 35, contrast: 15}}]})));
    tab('Filters');
    expect(within(lib).getByRole('button', {name: 'Vivid'})).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(lib).getByRole('button', {name: 'Golden hour'}));
    expect(on.onChangeClip).toHaveBeenCalledWith(expect.objectContaining({id: 'c1', adj: {temperature: 32, contrast: 11, saturation: 12, vignette: 15}}));
    category('Editorial');
    const groups = [...lib.querySelectorAll<HTMLElement>('.cc-group')].filter(g => !g.hidden).map(g => g.getAttribute('aria-label'));
    expect(groups).toEqual(['Editorial']);
  });

  it('adds text kinds and ready styles', () => {
    const {lib, tab, category, on} = show();
    tab('Text');
    fireEvent.click(within(lib).getByRole('button', {name: 'Subtitle'}));
    expect(on.onAddText).toHaveBeenLastCalledWith({text: 'Subtitle', size: 64, color: '#ffffff', dur: 3});
    category('Text styles');
    fireEvent.click(within(lib).getByRole('button', {name: 'Price tag'}));
    expect(on.onAddText).toHaveBeenLastCalledWith(expect.objectContaining({text: '$29.00', color: '#102320', box_color: '#84f0c3', x: 282, y: 158}));
  });

  it('lists imported audio with a preview, and adds or previews sound effects', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const {lib, tab, category, on} = show();
    tab('Audio');
    expect(within(lib).getByText('song.mp3')).toBeInTheDocument();
    expect(within(lib).queryByText('beach.mp4')).toBeNull();
    fireEvent.click(within(lib).getByRole('button', {name: 'Add song.mp3 to the timeline'}));
    expect(on.onAdd).toHaveBeenCalledWith('s');

    const preview = () => within(lib).getByRole('button', {name: 'Preview song.mp3'});
    await act(async () => fireEvent.click(preview()));
    expect(play).toHaveBeenCalled();
    expect(preview()).toHaveAttribute('aria-pressed', 'true');
    // pressed again it stops; another tab stops it too
    await act(async () => fireEvent.click(preview()));
    expect(preview()).toHaveAttribute('aria-pressed', 'false');
    await act(async () => fireEvent.click(preview()));
    tab('Text');
    expect(pause).toHaveBeenCalled();
    tab('Audio');
    expect(preview()).toHaveAttribute('aria-pressed', 'false');

    // Sound effects: every group, no files; one group alone
    category('Sound effects');
    expect(within(lib).queryByText('song.mp3')).not.toBeVisible();
    expect(within(lib).getByRole('button', {name: 'Add Boom'})).toBeVisible();
    category('Ambience');
    expect(within(lib).queryByRole('button', {name: 'Add Boom'})).toBeNull(); // hidden
    fireEvent.click(within(lib).getByRole('button', {name: 'Add Gentle rain'}));
    expect(on.onAddSound).toHaveBeenCalledWith('rain', expect.any(Function));
  });

  it('puts a transition on the selected cut or on every cut, and offers only a crossfade between sounds', () => {
    const p = project();
    const cut: Clip = {id: 'c3', track: 'v1', start: 8, dur: 4, media: 'v', trans: {type: 'wipe', dur: 0.6}};
    const onTransition = vi.fn();
    const on = {onImport: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onAddText: vi.fn(), onAddSound: vi.fn(async () => {}), onChangeClip: vi.fn(), onError: vi.fn()};
    const view = render(<MediaLibrary project={p} selection={[]} {...on} onTransition={onTransition} />);
    const lib = screen.getByRole('region', {name: 'Media library'});
    fireEvent.click(within(lib).getByRole('tab', {name: 'Transitions'}));
    // no cut selected: the cards wait for one
    expect(within(lib).getByText('Select the join between two clips on the timeline to add a transition.')).toBeInTheDocument();
    expect(lib.querySelector('[data-lib-transition="dissolve"]')).toBeDisabled();
    // with a cut: its transition is pressed, a card sets one
    view.rerender(<MediaLibrary project={p} selection={[]} {...on} onTransition={onTransition} cut={cut} />);
    expect(lib.querySelector('[data-lib-transition="wipe"]')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(lib.querySelector('[data-lib-transition="dissolve"]')!);
    expect(onTransition).toHaveBeenLastCalledWith('dissolve', false);
    // every video cut, from the switch
    const every = within(lib).getByRole('switch', {name: 'Apply to every video cut'});
    expect(every).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(every);
    expect(every).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(lib.querySelector('[data-lib-transition="flash"]')!);
    expect(onTransition).toHaveBeenLastCalledWith('flash', true);
    fireEvent.click(within(lib).getByRole('button', {name: 'Remove all'}));
    expect(onTransition).toHaveBeenLastCalledWith('none', true);
    // a sound cut: only the crossfade
    view.rerender(<MediaLibrary project={p} selection={[]} {...on} onTransition={onTransition} cut={{...cut, id: 'c4', trans: undefined}} cutAudio />);
    const cards = [...lib.querySelectorAll('[data-lib-transition]')].map(b => b.getAttribute('data-lib-transition'));
    expect(cards).toEqual(['none', 'crossfade']);
    expect(within(lib).getByRole('switch', {name: 'Apply to every sound cut'})).toHaveAttribute('aria-checked', 'false');
  });
});
