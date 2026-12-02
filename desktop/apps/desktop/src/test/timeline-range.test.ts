// The in and out marks, gaps, fit to fill, detaching the sound, a library file dropped on the timeline,
// and find in timeline.
import {describe, expect, it} from 'vitest';
import {closeGap, detachAudio, diff, dropMedia, fitToFill, gapAt, rangeSpan, setRange} from '@/features/timeline/actions';
import {findClips} from '@/features/timeline/TimelineFind';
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
      {id: 'o1', kind: 'overlay'},
      {id: 'v1', kind: 'video'},
      {id: 'a1', kind: 'audio'},
    ],
    media: [
      {id: 'vid', name: 'beach.mp4', kind: 'video', duration: 10, has_audio: true},
      {id: 'pic', name: 'logo.png', kind: 'image'},
      {id: 'mp3', name: 'song.mp3', kind: 'audio', duration: 8},
    ],
    clips: [
      {id: 'a', track: 'v1', start: 0, dur: 4, media: 'vid'},
      {id: 'b', track: 'v1', start: 6, dur: 3, media: 'pic'},
      {id: 's', track: 'a1', start: 0, dur: 3, media: 'mp3'},
      {id: 'x', track: 't1', start: 1, dur: 2, text: 'Hello beach'},
    ],
  };
}
const on = (p: Project, track: string) =>
  p.clips
    .filter(c => c.track === track)
    .sort((a, b) => a.start - b.start)
    .map(c => [c.id, +c.start.toFixed(3), +c.dur.toFixed(3)]);

describe('in and out marks', () => {
  it('sets each side on a frame, drops the other side when they cross, and gives the span', () => {
    let p = setRange(project(), 'in', 1.01);
    expect(p.range).toEqual({in: 1});
    expect(rangeSpan(p)).toEqual({s: 1, e: 9});
    p = setRange(p, 'out', 5);
    expect(rangeSpan(p)).toEqual({s: 1, e: 5});
    p = setRange(p, 'out', 0.5);
    expect(p.range).toEqual({out: 0.5});
    expect(diff(project(), p)).toEqual([{type: 'set_range', range: {out: 0.5}}]);
    expect(diff(p, {...p, range: undefined})).toEqual([{type: 'set_range', range: null}]);
  });
});

describe('gaps and fit to fill', () => {
  it('finds the gap under the playhead and closes it', () => {
    const p = project();
    expect(gapAt(p, 'v1', 5)).toEqual({s: 4, e: 6});
    expect(gapAt(p, 'v1', 1)).toBeNull();
    expect(on(closeGap(p, 'v1', 5), 'v1')).toEqual([
      ['a', 0, 4],
      ['b', 4, 3],
    ]);
  });

  it('slows a clip down to fill the gap after it, and refuses pictures', () => {
    const r = fitToFill(project(), 'a');
    if (typeof r === 'string') throw new Error(r);
    expect(r.clips.find(c => c.id === 'a')).toMatchObject({dur: 6, speed: 0.667});
    expect(fitToFill(project(), 'b')).toMatch(/video and audio/);
  });
});

describe('detach the sound', () => {
  it('mutes the video and puts its sound on a free audio track (or a new one)', () => {
    const r = detachAudio(project(), 'a');
    if (typeof r === 'string') throw new Error(r);
    // a1 has a song at 0–3, so the sound needs a new track.
    const track = r.project.tracks.at(-1)!;
    expect(track.kind).toBe('audio');
    expect(r.project.clips.find(c => c.id === 'a')?.muted).toBe(true);
    expect(r.project.clips.find(c => c.id === r.select[0])).toMatchObject({track: track.id, start: 0, dur: 4, media: 'vid'});
    expect(detachAudio(project(), 'b')).toMatch(/video with sound/);
  });
});

describe('a library file dropped on the timeline', () => {
  it('slots into the main track by where it lands (past the middle of a clip: after it), with the magnet', () => {
    const r = dropMedia(project(), 'vid', 'v1', 3, true);
    if (typeof r === 'string') throw new Error(r);
    expect(on(r.project, 'v1').map(c => c[0])).toEqual(['a', r.select[0], 'b']);
    expect(on(r.project, 'v1')[1]!.slice(1)).toEqual([4, 10]);
  });

  it('goes to a free spot on other tracks, falls back to a track that takes it, or makes a new one', () => {
    const pic = dropMedia(project(), 'pic', 'o1', 2, true);
    if (typeof pic === 'string') throw new Error(pic);
    expect(pic.project.clips.find(c => c.id === pic.select[0])).toMatchObject({track: 'o1', start: 2, dur: 5});
    // A song dropped on a picture track goes to the audio track, after the song there.
    const song = dropMedia(project(), 'mp3', 'v1', 1, true);
    if (typeof song === 'string') throw new Error(song);
    expect(song.project.clips.find(c => c.id === song.select[0])).toMatchObject({track: 'a1', start: 3});
    // At the top edge, a picture gets a new track above the others.
    const top = dropMedia(project(), 'pic', 'new-top', 0, true);
    if (typeof top === 'string') throw new Error(top);
    expect(top.project.tracks.map(t => t.kind)).toEqual(['text', 'overlay', 'overlay', 'video', 'audio']);
    expect(top.project.tracks[1]!.id).toBe(top.project.clips.find(c => c.id === top.select[0])?.track);
    // Edits put the track in before the clip.
    expect(diff(project(), top.project).map(e => e.type)).toEqual(['add_track', 'add_clip']);
  });
});

describe('find in timeline', () => {
  it('matches file names and texts in time order', () => {
    expect(findClips(project(), 'BEACH').map(c => c.id)).toEqual(['a', 'x']);
    expect(findClips(project(), '  ')).toEqual([]);
  });
});
