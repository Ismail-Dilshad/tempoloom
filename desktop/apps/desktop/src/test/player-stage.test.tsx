// Editing on the picture (where layers sit, picking, moving with the centre snap, scaling, turning), and the
// player's other controls: hold in place, reset, the ratio menu's Original and Custom, the preview volume,
// the shuttle speed and the scopes.
import {describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {boxOf, contains, hitsAt, originalSize, pick, resetPicture, rotationFor, scaleFor, snapMove} from '@/features/player/stage';
import {Playback} from '@/features/player/playback';
import {Player} from '@/features/player/Player';
import type {Clip, Project} from '@/types/project';

function project(): Project {
  return {
    version: 1,
    id: 'p',
    name: 'Test',
    width: 1280,
    height: 720,
    fps: 30,
    tracks: [
      {id: 't1', kind: 'text'},
      {id: 'o1', kind: 'overlay'},
      {id: 'v1', kind: 'video'},
    ],
    media: [
      {id: 'beach', name: 'beach.mp4', kind: 'video', duration: 6, width: 1920, height: 1080},
      {id: 'logo', name: 'logo.png', kind: 'image', width: 400, height: 400},
    ],
    clips: [
      {id: 'bg', track: 'v1', start: 0, dur: 6, media: 'beach'},
      {id: 'lg', track: 'o1', start: 0, dur: 6, media: 'logo', scale: 0.5, x: 300},
      {id: 'tx', track: 't1', start: 4, dur: 2, text: 'Hi'},
    ],
  };
}
const fixed = (_: string, size: number) => size; // each line as wide as the letters are tall
const box = (p: Project) => (c: Clip) => {
  const m = p.media.find(x => x.id === c.media);
  return boxOf(c, m?.width ? [m.width, m.height!] : null, p.width, p.height, fixed);
};

describe('where layers sit', () => {
  it('fits pictures in the frame, then scales them; text by its letters', () => {
    const p = project();
    expect(boxOf(p.clips[0]!, [1920, 1080], 1280, 720)).toEqual({id: 'bg', cx: 0, cy: 0, w: 1280, h: 720, rot: 0});
    expect(boxOf(p.clips[1]!, [400, 400], 1280, 720)).toMatchObject({cx: 300, w: 360, h: 360}); // 720 × 0.5
    expect(boxOf({...p.clips[2]!, size: 50}, null, 1280, 720, fixed)).toMatchObject({w: 70, h: 60}) // the line and a little room;
  });

  it('finds what is under a point, turned boxes included', () => {
    const b = {id: 'x', cx: 0, cy: 0, w: 200, h: 20, rot: 90};
    expect(contains(b, 0, 90)).toBe(true); // standing up now
    expect(contains(b, 90, 0)).toBe(false);
    const p = project();
    expect(hitsAt(p, 1, 300, 0, box(p)).map(c => c.id)).toEqual(['lg', 'bg']); // front first
    expect(hitsAt(p, 1, -500, 0, box(p)).map(c => c.id)).toEqual(['bg']);
    p.tracks[1]!.locked = true;
    expect(hitsAt(p, 1, 300, 0, box(p)).map(c => c.id)).toEqual(['bg']);
  });

  it('picks the front layer, one not held in place first; Alt goes one down and round', () => {
    const p = project();
    const hits = hitsAt(p, 1, 300, 0, box(p));
    expect(pick(hits, undefined, false)?.id).toBe('lg');
    expect(pick(hits, 'lg', true)?.id).toBe('bg');
    expect(pick(hits, 'bg', true)?.id).toBe('lg');
    hits[0]!.position_locked = true;
    expect(pick(hits, undefined, false)?.id).toBe('bg');
    expect(pick([], undefined, false)).toBeNull();
  });
});

describe('moving, scaling and turning', () => {
  it('snaps to the centre lines and keeps whole pixels', () => {
    expect(snapMove(12.4, -300.6, 1280, 720)).toEqual({x: 0, y: -301});
    expect(snapMove(40, 5, 1280, 720)).toEqual({x: 40, y: 0});
  });

  it('scales by the distance from the centre, 0.01 to 5', () => {
    expect(scaleFor(1, 100, 150)).toBe(1.5);
    expect(scaleFor(1, 100, 9999)).toBe(5);
    expect(scaleFor(1, 100, 0)).toBe(0.01);
  });

  it('turns to a tenth of a degree, snaps near right angles, and keeps 15° steps with Shift', () => {
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(rotationFor(0, 0, deg(37.26), false, false)).toBe(37.3);
    expect(rotationFor(0, 0, deg(88), false, false)).toBe(90);
    expect(rotationFor(0, 0, deg(88), false, true)).toBe(88); // Alt: no snap
    expect(rotationFor(0, 0, deg(38), true, false)).toBe(45);
    expect(rotationFor(170, 0, deg(20), false, false)).toBe(-170); // wraps round
  });

  it('knows the first picture size, and puts a clip back as it first looked', () => {
    expect(originalSize(project())).toEqual([1920, 1080]);
    expect(originalSize({...project(), clips: []})).toBeNull();
    expect(resetPicture({id: 'a', track: 'v1', start: 0, dur: 1, x: 4, y: 5, scale: 2, rotation: 9, opacity: 0.5, volume: 0.3})).toEqual({
      id: 'a',
      track: 'v1',
      start: 0,
      dur: 1,
      volume: 0.3,
    });
  });
});

describe('the player', () => {
  const setup = (selection: string[] = []) => {
    const p = project();
    const pb = new Playback();
    pb.setProject(p);
    pb.seek(1);
    const on = {onSelect: vi.fn(), onPreview: vi.fn(), onChange: vi.fn(), onRatio: vi.fn()};
    const view = render(<Player project={p} playback={pb} selection={selection} onSaveFrame={() => {}} {...on} />);
    const frame = view.container.querySelector<HTMLElement>('.ed-frame')!;
    // jsdom has no layout: the frame is 1280 × 720 from the top left of the window.
    frame.getBoundingClientRect = () => ({left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720, x: 0, y: 0, toJSON() {}}) as DOMRect;
    return {p, pb, on, frame, view, player: screen.getByRole('region', {name: 'Player'})};
  };

  it('picks a layer with a click, and Alt+click the one under it', () => {
    const {on, frame} = setup();
    fireEvent.pointerDown(frame, {button: 0, clientX: 640 + 300, clientY: 360});
    fireEvent.pointerUp(window, {clientX: 940, clientY: 360});
    expect(on.onSelect).toHaveBeenLastCalledWith(['lg']);
    fireEvent.pointerDown(frame, {button: 0, clientX: 100, clientY: 100});
    fireEvent.pointerUp(window, {clientX: 100, clientY: 100});
    expect(on.onSelect).toHaveBeenLastCalledWith(['bg']);
  });

  it('moves the selected layer by dragging, snapping to the centre, as one saved change', () => {
    const {on, frame} = setup(['lg']);
    fireEvent.pointerDown(frame, {button: 0, clientX: 940, clientY: 360});
    fireEvent.pointerMove(window, {clientX: 900, clientY: 380});
    expect(on.onPreview).toHaveBeenLastCalledWith(expect.objectContaining({id: 'lg', x: 260, y: 20}));
    fireEvent.pointerMove(window, {clientX: 645, clientY: 365}); // near the centre: snaps
    fireEvent.pointerUp(window, {clientX: 645, clientY: 365});
    expect(on.onChange).toHaveBeenCalledTimes(1);
    expect(on.onChange.mock.calls[0]![0]).toMatchObject({id: 'lg', x: undefined, y: undefined});
  });

  it('scales and turns from the handles, and shows the angle while turning', () => {
    const {on, view, player} = setup(['lg']);
    const corner = view.container.querySelector('.ed-tf-se')!;
    // the logo's box: centre (940, 360), 360 × 360
    fireEvent.pointerDown(corner, {button: 0, clientX: 1120, clientY: 540});
    fireEvent.pointerMove(window, {clientX: 1300, clientY: 720});
    fireEvent.pointerUp(window, {clientX: 1300, clientY: 720});
    expect(on.onChange.mock.calls[0]![0]).toMatchObject({id: 'lg', scale: undefined}) // back to 1, the default;
    const turn = view.container.querySelector('.ed-tf-rot')!;
    fireEvent.pointerDown(turn, {button: 0, clientX: 940, clientY: 200});
    fireEvent.pointerMove(window, {clientX: 1100, clientY: 360});
    expect(within(player).getByText('90°')).toBeVisible();
    fireEvent.pointerUp(window, {clientX: 1100, clientY: 360});
    expect(on.onChange.mock.calls[1]![0]).toMatchObject({id: 'lg', rotation: 90});
  });

  it('holds a layer in place and resets it', () => {
    const {on, player, frame} = setup(['lg']);
    fireEvent.click(within(player).getByRole('button', {name: 'Lock position'}));
    expect(on.onChange).toHaveBeenLastCalledWith(expect.objectContaining({id: 'lg', position_locked: true}));
    fireEvent.click(within(player).getByRole('button', {name: 'Reset video settings'}));
    const reset = on.onChange.mock.lastCall![0] as Clip;
    expect([reset.x, reset.scale]).toEqual([undefined, undefined]);
    // a held layer does not move
    const {on: held, frame: f2} = setupHeld();
    fireEvent.pointerDown(f2, {button: 0, clientX: 940, clientY: 360});
    fireEvent.pointerMove(window, {clientX: 800, clientY: 300});
    fireEvent.pointerUp(window, {clientX: 800, clientY: 300});
    expect(held.onChange).not.toHaveBeenCalled();
    void frame;
  });

  it('has Original and Custom ratios, a volume slider on right-click, the shuttle speed and scopes', () => {
    const {on, pb, player} = setup();
    fireEvent.click(within(player).getByRole('button', {name: 'Aspect ratio'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: 'Original'}));
    expect(on.onRatio).toHaveBeenLastCalledWith(1920, 1080);
    fireEvent.click(within(player).getByRole('button', {name: 'Aspect ratio'}));
    fireEvent.click(screen.getByRole('menuitemradio', {name: 'Custom size…'}));
    // the custom size opens in the same popup, its width ready to type
    const dialog = screen.getByRole('dialog', {name: 'Custom size'});
    expect(within(dialog).getByRole('spinbutton', {name: /Width/})).toHaveFocus();
    fireEvent.change(within(dialog).getByRole('spinbutton', {name: /Width/}), {target: {value: '1001'}});
    fireEvent.click(within(dialog).getByRole('button', {name: 'Apply'}));
    expect(on.onRatio).toHaveBeenLastCalledWith(1002, 720); // made even
    fireEvent.contextMenu(within(player).getByRole('button', {name: 'Preview volume'}));
    expect(pb.muted).toBe(false); // right-click opens the slider and leaves the sound on
    fireEvent.change(screen.getByRole('slider', {name: 'Preview audio volume'}), {target: {value: '35'}});
    expect(pb.volume).toBe(0.35);
    act(() => pb.shuttle(1));
    act(() => pb.shuttle(1));
    expect(within(player).getByText('2×')).toBeVisible();
    act(() => pb.pause());
    // the preview menu: scopes and safe areas switch on and off (ticked), Save frame runs
    fireEvent.click(within(player).getByRole('button', {name: 'Preview options'}));
    fireEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Scopes'}));
    expect(screen.getByRole('menuitemcheckbox', {name: 'Scopes'})).toHaveAttribute('aria-checked', 'true');
    expect(player.querySelectorAll('[data-scope]')).toHaveLength(3);
    fireEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Safe areas'}));
    expect(player.querySelector('.ed-frame')).toHaveClass('guides');
    // the ratio button says which ratio the frame is
    expect(within(player).getByRole('button', {name: 'Aspect ratio'})).toHaveTextContent('16:9');
    pb.dispose();
  });
});

function setupHeld() {
  const p = project();
  p.clips[1]!.position_locked = true;
  const pb = new Playback();
  pb.setProject(p);
  pb.seek(1);
  const on = {onSelect: vi.fn(), onPreview: vi.fn(), onChange: vi.fn(), onRatio: vi.fn()};
  const view = render(<Player project={p} playback={pb} selection={['lg']} onSaveFrame={() => {}} {...on} />);
  const frame = view.container.querySelectorAll<HTMLElement>('.ed-frame');
  const f = frame[frame.length - 1]!;
  f.getBoundingClientRect = () => ({left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720, x: 0, y: 0, toJSON() {}}) as DOMRect;
  return {on, frame: f};
}
