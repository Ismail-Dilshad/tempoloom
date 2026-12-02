// Where dragged and trimmed clips land: snapping, the main track magnet, no overlaps, and file limits.
import {describe, expect, it} from 'vitest';
import {editsFor, planMove, planTrim, withLayout, type Options} from '@/features/timeline/editing';
import type {Project} from '@/types/project';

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
      {id: 'v1', kind: 'video'},
      {id: 'a1', kind: 'audio'},
    ],
    media: [
      {id: 'vid', name: 'beach.mp4', kind: 'video', duration: 10},
      {id: 'pic', name: 'logo.png', kind: 'image'},
      {id: 'mp3', name: 'song.mp3', kind: 'audio', duration: 8},
    ],
    clips: [
      {id: 'a', track: 'v1', start: 0, dur: 4, source_in: 2, media: 'vid'},
      {id: 'b', track: 'v1', start: 4, dur: 5, media: 'pic'},
      {id: 'c', track: 'v1', start: 9, dur: 2, media: 'vid'},
      {id: 's', track: 'a1', start: 0, dur: 3, media: 'mp3'},
      {id: 'u', track: 'a1', start: 5, dur: 2, media: 'mp3'},
    ],
  };
}

const opts = (more: Partial<Options> = {}): Options => ({magnet: true, snap: false, fps: 30, playhead: 0, snapWithin: 0.2, ...more});
const starts = (p: Project, track: string) =>
  p.clips
    .filter(c => c.track === track)
    .sort((x, y) => x.start - y.start)
    .map(c => `${c.id}@${+c.start.toFixed(3)}`);

describe('moving clips', () => {
  it('slots into the main track by order and closes up (magnet on)', () => {
    const p = project();
    // drag the last clip to the very start: it goes first, the others move along
    const layout = planMove(p, 'c', 'v1', 0.5, opts());
    expect(starts(withLayout(p, layout), 'v1')).toEqual(['c@0', 'a@2', 'b@6']);
    // a long clip can go before a shorter first one (the drop point counts even past the start)
    expect(starts(withLayout(p, planMove(p, 'b', 'v1', -1, opts())), 'v1')).toEqual(['b@0', 'a@5', 'c@9']);
    // dropping it about where it was changes nothing
    expect(planMove(p, 'c', 'v1', 9.4, opts())).toEqual({});
    expect(editsFor(p, layout).map(e => (e.type === 'replace_clip' ? `${e.clip.id}@${e.clip.start}` : e.type))).toEqual(['a@2', 'b@6', 'c@0']);
  });

  it('moves freely without the magnet, into the nearest free spot', () => {
    const p = project();
    // 6 s overlaps b (4–9): the nearest free place is after c (11 s)
    expect(starts(withLayout(p, planMove(p, 'a', 'v1', 8, opts({magnet: false}))), 'v1')).toEqual(['b@4', 'c@9', 'a@11']);
    // a gap that fits: make one first
    const q = withLayout(p, planMove(p, 'c', 'v1', 20, opts({magnet: false})));
    expect(starts(withLayout(q, planMove(q, 'a', 'v1', 9.5, opts({magnet: false}))), 'v1')).toEqual(['b@4', 'a@9.5', 'c@20']);
  });

  it('keeps sound on sound tracks, and snaps to edges and the playhead', () => {
    const p = project();
    // a song dragged over the main track stays on the audio track
    expect(planMove(p, 's', 'v1', 3, opts()).s?.track).toBe('a1');
    // dragged to 1.9 s, its end (4.9 s) snaps to u's start (5 s)
    expect(planMove(p, 's', 'a1', 1.9, opts({snap: true})).s?.start).toBe(2);
    // without snapping it lands where it was dropped
    expect(planMove(p, 's', 'a1', 1.9, opts()).s?.start).toBeCloseTo(1.9);
    const snapped = planMove(p, 'u', 'a1', 3.1, opts({snap: true}));
    expect(snapped.u?.start).toBe(3); // snaps to s's end
    const toHead = planMove(p, 'u', 'a1', 6.9, opts({snap: true, playhead: 7}));
    expect(toHead.u?.start).toBe(7);
  });

  it('closes the main track when a clip leaves it', () => {
    const p = project();
    p.tracks.splice(1, 0, {id: 'o1', kind: 'overlay'});
    const layout = planMove(p, 'b', 'o1', 4, opts());
    const after = withLayout(p, layout);
    expect(starts(after, 'v1')).toEqual(['a@0', 'c@4']);
    expect(starts(after, 'o1')).toEqual(['b@4']);
  });
});

describe('trimming clips', () => {
  it('trims the end within the file and ripples the main track', () => {
    const p = project();
    // a plays 2–6 s of a 10 s file: its end can grow by 4 s at most
    const longer = planTrim(p, 'a', 'r', 20, opts());
    expect(longer.a).toMatchObject({start: 0, dur: 8, source_in: 2});
    expect(starts(withLayout(p, longer), 'v1')).toEqual(['a@0', 'b@8', 'c@13']);
    // never shorter than a frame
    expect(planTrim(p, 'a', 'r', -5, opts()).a?.dur).toBeCloseTo(1 / 30);
    // a picture can last as long as you like
    expect(planTrim(p, 'b', 'r', 30, opts()).b?.dur).toBe(26);
  });

  it('trims the start back to the start of the file, keeping the clip in place on the main track', () => {
    const p = project();
    const layout = planTrim(p, 'a', 'l', -10, opts());
    expect(layout.a).toMatchObject({start: 0, dur: 6, source_in: 0});
    expect(starts(withLayout(p, layout), 'v1')).toEqual(['a@0', 'b@6', 'c@11']);
    expect(editsFor(p, layout)[0]).toMatchObject({type: 'replace_clip', clip: {id: 'a', start: 0, dur: 6, source_in: 0}});
  });

  it('stops at the neighbours without the magnet', () => {
    const p = project();
    // u (5–7) trimmed left stops at s's end (3); its file has only 0 s before it, so it cannot grow left
    expect(planTrim(p, 'u', 'l', 1, opts({magnet: false}))).toEqual({});
    p.clips.find(c => c.id === 'u')!.source_in = 4;
    expect(planTrim(p, 'u', 'l', 1, opts({magnet: false})).u).toMatchObject({start: 3, dur: 4, source_in: 2});
    // s (0–3) trimmed right stops at u's start (5)
    expect(planTrim(p, 's', 'r', 9, opts({magnet: false})).s?.dur).toBe(5);
  });
});
