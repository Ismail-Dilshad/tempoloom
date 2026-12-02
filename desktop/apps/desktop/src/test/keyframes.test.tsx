// Keyframes: the values between them (each easing, the same maths as the export), adding, setting and moving
// them, a start trim keeping them on their moment, and the details panel's and the player's controls.
import {describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {at, easeAt, kfTimes, moveKf, setValue, toggleKf, valueAt} from '@/features/player/keyframes';
import {diff} from '@/features/timeline/actions';
import {Inspector, type ProjectDetails} from '@/features/inspector/Inspector';
import {Playback} from '@/features/player/playback';
import {Player} from '@/features/player/Player';
import type {Clip, Project} from '@/types/project';

const clip = (more: Partial<Clip> = {}): Clip => ({id: 'c', track: 'v1', start: 10, dur: 4, media: 'm', ...more});
const moving = clip({keyframes: {x: [{t: 1, v: 0, e: 'linear'}, {t: 3, v: 100}], opacity: [{t: 0, v: 0.5}]}});

describe('values between keyframes', () => {
  it('eases as the export does', () => {
    expect(easeAt(undefined, 0.25)).toBe(0.0625); // smooth
    expect(easeAt('smooth', 0.75)).toBe(0.9375);
    expect(easeAt('linear', 0.3)).toBe(0.3);
    expect(easeAt('in', 0.5)).toBe(0.125);
    expect(easeAt('out', 0.5)).toBe(0.875);
    expect(easeAt('hold', 0.9)).toBe(0);
    expect(easeAt([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 6);
  });

  it('holds the first value before, the last after, and moves between', () => {
    expect(valueAt(moving, 'x', 10.5)).toBe(0);
    expect(valueAt(moving, 'x', 12)).toBe(50);
    expect(valueAt(moving, 'x', 13.5)).toBe(100);
    expect(valueAt(moving, 'opacity', 99)).toBe(0.5); // one keyframe: that value
    expect(valueAt(moving, 'scale', 12)).toBe(1); // none: the plain value
    expect(at(moving, 12)).toMatchObject({x: 50, opacity: 0.5});
    expect(kfTimes(moving)).toEqual([0, 1, 3]);
  });
});

describe('changing keyframes', () => {
  it('adds one at the playhead with the value there, and takes it away again', () => {
    const c = toggleKf(clip({scale: 0.5}), 'scale', 11);
    expect(c.keyframes).toEqual({scale: [{t: 1, v: 0.5}]});
    expect(toggleKf(c, 'scale', 11)).not.toHaveProperty('keyframes');
  });

  it('sets a value into the keyframe at the playhead (made if none), or the plain value without keyframes', () => {
    expect(setValue(moving, 'x', 40, 11).keyframes!.x).toEqual([{t: 1, v: 40, e: 'linear'}, {t: 3, v: 100}]);
    expect(setValue(moving, 'x', 70, 12).keyframes!.x!.map(k => [k.t, k.v])).toEqual([[1, 0], [2, 70], [3, 100]]);
    expect(setValue(clip(), 'rotation', 30, 12)).toMatchObject({rotation: 30});
    expect(setValue(clip({scale: 2}), 'scale', 1, 12).scale).toBeUndefined();
  });

  it('moves a keyframe and keeps them in order', () => {
    const r = moveKf(moving, 'x', 0, 3.5, 10);
    expect(r.index).toBe(1);
    expect(r.clip.keyframes!.x!.map(k => k.t)).toEqual([3, 3.5]);
  });

  it('keeps keyframes on their moment when the start is trimmed, not when the clip moves', () => {
    const p = (c: Clip): Project => ({version: 1, id: 'p', name: 'P', width: 1280, height: 720, fps: 30, tracks: [{id: 'v1', kind: 'video'}], media: [], clips: [c]});
    const trimmed = diff(p(moving), p({...moving, start: 11, dur: 3, source_in: 1}));
    expect(trimmed[0]).toMatchObject({type: 'replace_clip', clip: {keyframes: {x: [{t: 0}, {t: 2}], opacity: [{t: -1}]}}});
    const moved = diff(p(moving), p({...moving, start: 12}));
    expect(moved[0]).toMatchObject({clip: {keyframes: moving.keyframes}});
  });
});

const project = (c: Clip): Project => ({
  version: 1,
  id: 'p',
  name: 'Test',
  width: 1280,
  height: 720,
  fps: 30,
  tracks: [{id: 'v1', kind: 'video'}],
  media: [{id: 'm', name: 'beach.mp4', kind: 'video', duration: 20, width: 1280, height: 720}],
  clips: [c],
});
const details: ProjectDetails = {name: 'Test', media: 1, clips: 1, tracks: 1, ratio: '16:9', width: 1280, height: 720, fps: 30, duration: '00:00:14:00'};

describe('the details panel', () => {
  const setup = (time: number) => {
    const pb = new Playback();
    const p = project(moving);
    pb.setProject(p);
    act(() => pb.seek(time));
    const on = {onPreview: vi.fn(), onChange: vi.fn(), onFormat: vi.fn(), onBackground: vi.fn(), onSelectionAction: vi.fn()};
    render(<Inspector project={details} saved={p} playback={pb} selection={['c']} {...on} />);
    const props = screen.getByRole('region', {name: 'Details and clip properties'});
    return {pb, on, props, last: () => on.onChange.mock.lastCall![0] as Clip};
  };

  it('a diamond adds a keyframe in place, and a lane shows each moving property under its row', () => {
    const {pb, props, last} = setup(12);
    // halfway between the two x keyframes
    expect(within(props).getByRole('spinbutton', {name: 'Position X'})).toHaveValue(50);
    expect(within(props).getByRole('button', {name: 'Position X keyframe'})).toHaveAttribute('aria-pressed', 'false');
    // x and opacity move: their lanes, with their keyframes; scale does not have one yet
    expect(within(props).getByRole('group', {name: 'Position X keyframes'}).querySelectorAll('[data-kfi]')).toHaveLength(2);
    expect(within(props).getByRole('group', {name: 'Opacity keyframes'}).querySelectorAll('[data-kfi]')).toHaveLength(1);
    expect(within(props).queryByRole('group', {name: 'Scale keyframes'})).toBeNull();
    fireEvent.click(within(props).getByRole('button', {name: 'Scale keyframe'}));
    expect(last().keyframes!.scale).toEqual([{t: 2, v: 1}]);
    expect(within(props).getByRole('group', {name: 'Scale keyframes'}).querySelectorAll('[data-kfi]')).toHaveLength(1);
    pb.dispose();
  });

  it('the bar steps between keyframes and eases the ones at the playhead', () => {
    const {pb, props, last} = setup(12);
    const bar = within(props).getByRole('group', {name: 'Keyframes'});
    expect(bar).toHaveTextContent('Between keyframes');
    // no easing to set between keyframes
    expect(within(bar).queryByRole('group', {name: 'Easing to the next keyframe'})).toBeNull();
    fireEvent.click(within(bar).getByRole('button', {name: 'Previous keyframe'}));
    expect(pb.time).toBe(11);
    expect(bar).toHaveTextContent('On a keyframe');
    expect(within(bar).getByRole('button', {name: 'Linear'})).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(bar).getByRole('button', {name: 'Ease out'}));
    expect(last().keyframes!.x![0]).toEqual({t: 1, v: 0, e: 'out'});
    expect(last().keyframes!.opacity).toEqual(moving.keyframes!.opacity);
    // a value typed there goes into that keyframe
    const x = within(props).getByRole('spinbutton', {name: 'Position X'});
    fireEvent.change(x, {target: {value: '-25'}});
    fireEvent.keyDown(x, {key: 'Enter'});
    expect(last().keyframes!.x![0]).toMatchObject({t: 1, v: -25});
    // the last keyframe: nothing after it, nothing to ease to
    fireEvent.click(within(bar).getByRole('button', {name: 'Next keyframe'}));
    expect(pb.time).toBe(13);
    expect(within(bar).getByRole('button', {name: 'Next keyframe'})).toBeDisabled();
    expect(within(bar).queryByRole('group', {name: 'Easing to the next keyframe'})).toBeNull();
    pb.dispose();
  });

  it('a keyframe in a lane: click goes to it, drag moves it in time (one change), double-click takes it away', () => {
    const {pb, on, props} = setup(10);
    const lane = within(props).getByRole('group', {name: 'Position X keyframes'});
    lane.getBoundingClientRect = () => ({left: 0, top: 0, width: 400, height: 16, right: 400, bottom: 16, x: 0, y: 0, toJSON() {}}) as DOMRect;
    const dot = () => lane.querySelector('[data-kfi="1"]')!;
    fireEvent.pointerDown(dot(), {button: 0, clientX: 300});
    fireEvent.pointerUp(window);
    expect(pb.time).toBe(13); // went to it
    expect(on.onChange).not.toHaveBeenCalled();
    // dragged to 3.5 s of the 4 s clip
    fireEvent.pointerDown(dot(), {button: 0, clientX: 300});
    fireEvent.pointerMove(window, {clientX: 350});
    fireEvent.pointerUp(window);
    expect(on.onChange).toHaveBeenCalledTimes(1);
    expect(on.onChange.mock.lastCall![0].keyframes.x).toEqual([{t: 1, v: 0, e: 'linear'}, {t: 3.5, v: 100}]);
    fireEvent.doubleClick(dot());
    expect(on.onChange.mock.lastCall![0].keyframes.x).toEqual([{t: 1, v: 0, e: 'linear'}]);
    pb.dispose();
  });
});

describe('the player', () => {
  it('a drag on a keyframed layer sets the keyframe at the playhead', () => {
    const pb = new Playback();
    const c = clip({start: 0, scale: 0.5, keyframes: {x: [{t: 0, v: 0}, {t: 4, v: 200}]}});
    const p = project(c);
    pb.setProject(p);
    act(() => pb.seek(2));
    const on = {onSelect: vi.fn(), onPreview: vi.fn(), onChange: vi.fn(), onRatio: vi.fn()};
    const view = render(<Player project={p} playback={pb} selection={['c']} onSaveFrame={() => {}} {...on} />);
    const frame = view.container.querySelector<HTMLElement>('.ed-frame')!;
    frame.getBoundingClientRect = () => ({left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720, x: 0, y: 0, toJSON() {}}) as DOMRect;
    // at 2 s the layer is at x 100 (halfway, smooth): grab it there and move 50 px right
    fireEvent.pointerDown(frame, {button: 0, clientX: 740, clientY: 360});
    fireEvent.pointerMove(window, {clientX: 790, clientY: 360});
    fireEvent.pointerUp(window, {clientX: 790, clientY: 360});
    const saved = on.onChange.mock.lastCall![0] as Clip;
    expect(saved.keyframes!.x).toEqual([{t: 0, v: 0}, {t: 2, v: 150}, {t: 4, v: 200}]);
    expect(saved.x).toBeUndefined();
    pb.dispose();
  });
});
