// Speed, freeze frame, a clip growing into its neighbours, dragging several clips, the snap guide, and
// adding and removing tracks (and the order of edits those make).
import {describe, expect, it} from 'vitest';
import {diff, freeze, replaceClip, split} from '@/features/timeline/actions';
import {planGroupMove, planMove, planTrim, type Feedback, type Options} from '@/features/timeline/editing';
import {addTrack, removeTrack} from '@/features/timeline/TrackMenu';
import {withSpeed} from '@/features/inspector/Inspector';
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
const on = (p: Project, track: string) =>
  p.clips
    .filter(c => c.track === track)
    .sort((x, y) => x.start - y.start)
    .map(c => `${c.id}@${+c.start.toFixed(3)}+${+c.dur.toFixed(3)}`);

describe('speed', () => {
  it('keeps the part of the file, so the clip gets shorter or longer, never past the file', () => {
    const a = project().clips[0]!;
    const fast = withSpeed(a, 2, 10);
    expect(fast).toMatchObject({dur: 2, speed: 2});
    expect(withSpeed(fast, 1, 10)).toMatchObject({dur: 4, speed: undefined}); // back to as it was
    expect(withSpeed(a, 0.25, 10).dur).toBe(16);
    expect(withSpeed({...a, dur: 8}, 0.25, 5).dur).toBe(12); // only 3 s of the file are left: 12 s at 0.25x
  });

  it('trims and splits in file time', () => {
    const p = project();
    p.clips[0] = {...p.clips[0]!, dur: 2, speed: 2}; // shows 2..6 s of the file
    // the end can grow until the file ends: (10 - 2) / 2 = 4 s on the timeline
    expect(planTrim(p, 'a', 'r', 10, opts()).a).toMatchObject({dur: 4});
    const r = split(p, ['a'], 1, true);
    if (typeof r === 'string') throw new Error(r);
    const second = r.project.clips.find(c => c.id !== 'a' && c.media === 'vid' && c.start === 1)!;
    expect(second.source_in).toBe(4); // 1 s in at 2x is 2 s into the clip's part of the file
  });
});

describe('freeze frame and growing clips', () => {
  it('cuts the clip, holds the frame for 2 s and moves the rest along', () => {
    const p = project();
    p.media.push({id: 'still', name: 'Freeze beach.png', kind: 'image'});
    p.clips[0]!.scale = 0.5;
    const r = freeze(p, 'a', 1, 'still', true);
    expect(on(r.project, 'v1')).toEqual([`a@0+1`, `${r.select[0]}@1+2`, expect.stringMatching(/@3\+3$/), 'b@6+5', 'c@11+2']);
    expect(r.project.clips.find(c => c.id === r.select[0])).toMatchObject({media: 'still', scale: 0.5});
  });

  it('pushes the clips after a clip that got longer, off the main track', () => {
    const p = project();
    const next = replaceClip(p, {...p.clips[3]!, dur: 6});
    expect(on(next, 'a1')).toEqual(['s@0+6', 'u@6+2']);
  });
});

describe('dragging several clips', () => {
  it('moves them together on their tracks, and refuses an overlap', () => {
    const p = project();
    const fb: Feedback = {snap: null};
    expect(planGroupMove(p, ['s', 'u'], 1, opts(), fb)).toEqual({
      s: {track: 'a1', start: 1, dur: 3, source_in: 0},
      u: {track: 'a1', start: 6, dur: 2, source_in: 0},
    });
    expect(planGroupMove(p, ['s'], 3, opts())).toEqual({}); // would run into u
    // on the main track they slot in by where they were dropped, and the track closes up
    const layout = planGroupMove(p, ['a', 'b'], 5, opts());
    expect(Object.entries(layout).map(([id, pl]) => `${id}@${pl.start}`).sort()).toEqual(['b@6', 'c@4']); // a stays first (unchanged), c moves up, b goes last
  });

  it('says where a drag snapped, for the guide line', () => {
    const fb: Feedback = {snap: null};
    planMove(project(), 'u', 'a1', 3.1, opts({snap: true}), fb);
    expect(fb.snap).toBe(3); // the end of s
  });
});

describe('tracks', () => {
  it('adds a picture track above the main track and removes a track after its clips', () => {
    const p = project();
    const added = addTrack(p, 'overlay');
    expect(added.tracks.map(t => t.kind)).toEqual(['text', 'overlay', 'video', 'audio']);
    expect(diff(p, added)).toEqual([{type: 'add_track', track: added.tracks[1], index: 1}]);
    const gone = removeTrack(p, 'a1');
    expect(diff(p, gone).map(e => e.type)).toEqual(['remove_clip', 'remove_clip', 'remove_track']);
    expect(removeTrack(p, 'v1')).toBe(p); // the main track stays
  });
});
