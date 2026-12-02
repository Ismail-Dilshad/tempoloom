// The timeline's edit actions: split, delete, ripple delete, duplicate, paste, Q/W, nudge, cuts, markers,
// and the diff that turns a changed project into edits.
import {describe, expect, it} from 'vitest';
import {diff, duplicate, nextCut, nudge, paste, remove, split, toggleMarker, trimTo} from '@/features/timeline/actions';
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
      {id: 'mp3', name: 'song.mp3', kind: 'audio', duration: 30},
    ],
    clips: [
      {id: 'a', track: 'v1', start: 0, dur: 4, source_in: 1, media: 'vid', fade_in: 1, fade_out: 1},
      {id: 'b', track: 'v1', start: 4, dur: 3, media: 'vid'},
      {id: 's', track: 'a1', start: 0, dur: 2, media: 'mp3'},
      {id: 'u', track: 'a1', start: 5, dur: 2, media: 'mp3'},
    ],
  };
}

const on = (p: Project, track: string) =>
  p.clips
    .filter(c => c.track === track)
    .sort((x, y) => x.start - y.start)
    .map(c => `${c.start}+${+c.dur.toFixed(4)}`);

describe('timeline actions', () => {
  it('splits the clip under the playhead in two, keeping the file in step', () => {
    const r = split(project(), [], 1.5, true);
    if (typeof r === 'string') throw Error(r);
    const [a, b] = r.project.clips.filter(c => c.track === 'v1').sort((x, y) => x.start - y.start);
    expect(a).toMatchObject({id: 'a', start: 0, dur: 1.5, source_in: 1, fade_in: 1, fade_out: 0});
    expect(b).toMatchObject({start: 1.5, dur: 2.5, source_in: 2.5, fade_in: 0, fade_out: 1});
    expect(r.select).toEqual([b!.id]);
    expect(split(project(), [], 20, true)).toBe('Move the playhead over a clip to split it.');
  });

  it('deletes, closing the main track with the magnet; ripple delete closes other tracks too', () => {
    expect(on(remove(project(), ['a'], false, true), 'v1')).toEqual(['0+3']);
    expect(on(remove(project(), ['a'], false, false), 'v1')).toEqual(['4+3']);
    expect(on(remove(project(), ['s'], false, true), 'a1')).toEqual(['5+2']);
    expect(on(remove(project(), ['s'], true, true), 'a1')).toEqual(['3+2']);
    // a locked track keeps its clips
    const p = project();
    p.tracks[2]!.locked = true;
    expect(on(remove(p, ['s'], false, true), 'a1')).toEqual(['0+2', '5+2']);
  });

  it('duplicates after the original and pastes at the playhead', () => {
    const d = duplicate(project(), ['a', 'u'], true);
    expect(on(d.project, 'v1')).toEqual(['0+4', '4+4', '8+3']);
    expect(on(d.project, 'a1')).toEqual(['0+2', '5+2', '7+2']);
    expect(d.select).toHaveLength(2);
    const copied = project().clips.filter(c => c.id === 's' || c.id === 'u'); // 0–2 and 5–7
    const pasted = paste(project(), copied, 10, true);
    expect(on(pasted.project, 'a1')).toEqual(['0+2', '5+2', '10+2', '15+2']);
  });

  it('trims to the playhead with Q and W and closes the space', () => {
    const q = trimTo(project(), [], 1, 'start', true);
    if (typeof q === 'string') throw Error(q);
    expect(q.project.clips.find(c => c.id === 'a')).toMatchObject({start: 0, dur: 3, source_in: 2});
    expect(on(q.project, 'v1')).toEqual(['0+3', '3+3']);
    expect(q.seek).toBe(0);
    const w = trimTo(project(), ['a'], 1, 'end', true);
    if (typeof w === 'string') throw Error(w);
    expect(on(w.project, 'v1')).toEqual(['0+1', '1+3']);
  });

  it('nudges by frames when there is room, and finds cuts and markers', () => {
    const moved = nudge(project(), ['u'], -30, false);
    if (typeof moved === 'string') throw Error(moved);
    expect(on(moved, 'a1')).toEqual(['0+2', '4+2']);
    expect(nudge(project(), ['u'], -100, false)).toBe('No room to move there.');
    expect(nextCut(project(), 'v1', 0, 1)).toBe(4);
    expect(nextCut(project(), 'v1', 4, -1)).toBe(0);
    expect(nextCut(project(), 'v1', 7, 1)).toBeNull();
    const marked = toggleMarker(project(), 2.01);
    expect(marked.markers).toEqual([{t: 2}]);
    expect(toggleMarker(marked, 2).markers).toEqual([]);
  });

  it('turns a change into edits in an order the engine accepts', () => {
    const p = project();
    const r = split(p, [], 1.5, true);
    if (typeof r === 'string') throw Error(r);
    const next = toggleMarker(remove(r.project, ['u'], false, true), 3);
    expect(diff(p, next).map(e => e.type)).toEqual(['remove_clip', 'replace_clip', 'add_clip', 'set_markers']);
    expect(diff(p, p)).toEqual([]);
  });
});
