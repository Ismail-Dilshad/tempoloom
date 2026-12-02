// Transitions in the player: the frame table (as the web's drawTrans), where a transition sits on the timeline,
// what the player draws over a cut, and a sound cut's crossfade (gains and reach).
import {describe, expect, it} from 'vitest';
import {TRANSITIONS, ease, joins, startLength, transitionFrame} from '@/features/player/transitions';
import {crossfadeAt, paintAt, soundReach} from '@/features/player/playback';
import type {Clip, Project} from '@/types/project';

const W = 1280;
const H = 720;

const film = (clips: Clip[], more: Partial<Project> = {}): Project => ({
  version: 1,
  id: 'p',
  name: 'P',
  width: W,
  height: H,
  fps: 30,
  tracks: [
    {id: 'v1', kind: 'video'},
    {id: 'a1', kind: 'audio'},
  ],
  media: [
    {id: 'v', name: 'a.mp4', kind: 'video', duration: 10, path: 'C:/a.mp4'},
    {id: 's', name: 's.mp3', kind: 'audio', duration: 20, path: 'C:/s.mp3'},
  ],
  clips,
  ...more,
});

describe('the transition table', () => {
  it('eases in and out, and gives each transition a start length as the web does', () => {
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(ease(0.25)).toBeCloseTo(0.0625);
    expect([startLength('flash'), startLength('dissolve'), startLength('crossfade'), startLength('wipe')]).toEqual([0.25, 0.45, 0.45, 0.6]);
    expect(TRANSITIONS).toHaveLength(18);
  });

  it('draws both clips as each transition says', () => {
    expect(transitionFrame('dissolve', 0.25, 0, W, H).draws).toEqual([
      {clip: 'A', mod: {}},
      {clip: 'B', mod: {alpha: 0.25}},
    ]);
    // fade to black: only A on the way down, only B on the way up
    expect(transitionFrame('fade', 0.25, 0, W, H).draws).toEqual([{clip: 'A', mod: {alpha: 0.5}}]);
    expect(transitionFrame('fade', 0.75, 0, W, H).draws).toEqual([{clip: 'B', mod: {alpha: 0.5}}]);
    // slide halfway: A half out to the left, B half in from the right
    const slide = transitionFrame('slide', 0.5, 0, W, H).draws;
    expect(slide.map(d => d.mod.dx)).toEqual([-W / 2, W / 2]);
    // wipe and circle reveal B
    expect(transitionFrame('wipe', 0.5, 0, W, H).draws[1]!.mod.clipX).toBe(W / 2);
    expect(transitionFrame('iris', 1, 0, W, H).draws[1]!.mod.clipR).toBeCloseTo(Math.hypot(W, H) / 2);
    // white: a colour over the frame, strongest at the cut
    expect(transitionFrame('white', 0.5, 0, W, H).wash).toEqual({colour: '#ffffff', alpha: 1});
    expect(transitionFrame('flash', 0.5, 0, W, H).wash).toMatchObject({add: true, alpha: 1});
    // glitch: a faint copy added on top
    expect(transitionFrame('glitch', 0.25, 1, W, H).draws[1]!.mod).toMatchObject({alpha: 0.35, add: true});
  });
});

describe('transitions on the timeline', () => {
  const a: Clip = {id: 'a', track: 'v1', start: 0, dur: 4, media: 'v'};
  const b: Clip = {id: 'b', track: 'v1', start: 4, dur: 3, media: 'v', source_in: 2, trans: {type: 'dissolve', dur: 1}};

  it('centres a transition on its cut, no longer than either clip, only where the clips touch', () => {
    expect(joins(film([a, b]))).toEqual([expect.objectContaining({type: 'dissolve', d: 1, t0: 3.5})]);
    expect(joins(film([a, {...b, dur: 0.4}]))[0]).toMatchObject({d: 0.4, t0: 3.8});
    expect(joins(film([a, {...b, start: 4.2}]))).toEqual([]);
  });

  it('draws both clips over the cut, each holding its edge frame outside its time', () => {
    const p = film([a, b]);
    expect(paintAt(p, 2, W, H)).toEqual([{layer: expect.objectContaining({clip: a, at: 2})}]);
    const over = paintAt(p, 3.75, W, H);
    expect(over).toHaveLength(2);
    // A still runs; B holds its first frame (its source in) until it starts
    expect(over[0]).toMatchObject({layer: {clip: a, at: 3.75}, mod: {}});
    expect(over[1]).toMatchObject({layer: {clip: b, at: 2}, mod: {alpha: 0.25}});
    // after the cut A holds its last frame
    const after = paintAt(p, 4.25, W, H);
    expect(after[0]).toMatchObject({layer: {clip: a, at: 4}});
    expect(after[1]).toMatchObject({layer: {clip: b, at: 2.25}, mod: {alpha: 0.75}});
    expect(paintAt(p, 5, W, H)).toEqual([{layer: expect.objectContaining({clip: b})}]);
  });

  it('crossfades sounds over the cut: rising and falling gains, each clip playing half the crossfade past its edge', () => {
    const s1: Clip = {id: 's1', track: 'a1', start: 0, dur: 4, media: 's'};
    const s2: Clip = {id: 's2', track: 'a1', start: 4, dur: 4, media: 's', source_in: 5, trans: {type: 'crossfade', dur: 1}};
    const p = film([s1, s2]);
    expect(soundReach(p, s1)).toEqual([0, 0.5]);
    expect(soundReach(p, s2)).toEqual([0.5, 0]);
    expect(crossfadeAt(p, s1, 3)).toBe(1);
    expect(crossfadeAt(p, s1, 4)).toBeCloseTo(Math.SQRT1_2);
    expect(crossfadeAt(p, s2, 4)).toBeCloseTo(Math.SQRT1_2);
    expect(crossfadeAt(p, s1, 4.5)).toBeCloseTo(0);
    expect(crossfadeAt(p, s2, 3.5)).toBeCloseTo(0);
    // not at another speed, and not as far as the file has nothing
    expect(soundReach(p, {...s2, speed: 2})).toEqual([0, 0]);
    expect(soundReach(p, {...s2, source_in: 0.2})).toEqual([0.2, 0]);
    // a picture cut is not a crossfade
    expect(crossfadeAt(film([a, b]), b, 4)).toBe(1);
  });
});
