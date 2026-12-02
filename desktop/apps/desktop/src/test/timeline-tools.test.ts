// The timeline's editing tools as in the web editor: paste attributes, groups, labels, swap, split all, select
// from the playhead, dynamic zoom, split screen, and the pro trims (ripple, roll, slip, slide).
import {describe, expect, it} from 'vitest';
import {duplicate, split} from '@/features/timeline/actions';
import {neighbours, planRipple, planRoll, planSlide, planSlip, proTrim, withLayout} from '@/features/timeline/editing';
import {
  attrGroups,
  checkTimeline,
  dynZoom,
  group,
  labelColour,
  pasteAttributes,
  selectFrom,
  setLabel,
  splitAll,
  splitScreen,
  swap,
  ungroup,
  withMates,
} from '@/features/timeline/tools';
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
      {id: 'v2', kind: 'overlay'},
      {id: 'v1', kind: 'video'},
      {id: 'a1', kind: 'audio'},
    ],
    media: [
      {id: 'vid', name: 'beach.mp4', kind: 'video', duration: 10, width: 1920, height: 1080},
      {id: 'pic', name: 'tall.png', kind: 'image', width: 1080, height: 1920},
      {id: 'mp3', name: 'song.mp3', kind: 'audio', duration: 30},
    ],
    clips: [
      {id: 'a', track: 'v1', start: 0, dur: 4, source_in: 1, media: 'vid', scale: 1.5, x: 40, adj: {brightness: 20}, volume: 0.5, fade_in: 1},
      {id: 'b', track: 'v1', start: 4, dur: 3, source_in: 2, media: 'vid'},
      {id: 'o', track: 'v2', start: 1, dur: 5, media: 'pic'},
      {id: 's', track: 'a1', start: 0, dur: 2, media: 'mp3'},
      {id: 'u', track: 'a1', start: 5, dur: 2, media: 'mp3'},
      {id: 'txt', track: 't1', start: 0, dur: 3, text: 'Hi', size: 80, color: '#ff0000'},
    ],
  };
}
const clip = (p: Project, id: string) => p.clips.find(c => c.id === id)!;
const opts = {magnet: false, snap: false, fps: 30, playhead: 0, snapWithin: 0.2};

describe('paste attributes', () => {
  it('copies the chosen groups onto the selected clips of a kind that has them', () => {
    const p = project();
    const r = pasteAttributes(p, clip(p, 'a'), ['b', 's'], {transform: true, colour: true, audio: true}, false);
    if (typeof r === 'string') throw new Error(r);
    const b = clip(r.project, 'b');
    expect([b.scale, b.x, b.adj?.brightness, b.volume, b.fade_in]).toEqual([1.5, 40, 20, 0.5, 1]);
    // a sound gets the sound settings but no position or colour
    const s = clip(r.project, 's');
    expect([s.scale, s.adj, s.volume]).toEqual([undefined, undefined, 0.5]);
    expect(r.count).toBe(2);
  });

  it('changes speed keeping the part of the file shown, and offers only what the copied clip has', () => {
    const p = project();
    clip(p, 'a').speed = 2;
    const r = pasteAttributes(p, clip(p, 'a'), ['b'], {speed: true}, false);
    if (typeof r === 'string') throw new Error(r);
    expect([clip(r.project, 'b').speed, clip(r.project, 'b').dur]).toEqual([2, 1.5]);
    const rows = attrGroups(p, clip(p, 'txt'));
    expect(rows.find(g => g.id === 'text')?.has).toBe(true);
    expect(rows.find(g => g.id === 'speed')?.has).toBe(false);
    expect(pasteAttributes(p, clip(p, 'a'), ['a'], {transform: true}, false)).toBe('Select the clips to paste onto.');
  });

  it('pastes keyframes but keeps a position-locked clip where it is', () => {
    const p = project();
    clip(p, 'a').keyframes = {scale: [{t: 0, v: 1}, {t: 3, v: 2}], opacity: [{t: 0, v: 0}, {t: 1, v: 1}]};
    clip(p, 'o').position_locked = true;
    const r = pasteAttributes(p, clip(p, 'a'), ['o'], {keyframes: true, transform: true}, false);
    if (typeof r === 'string') throw new Error(r);
    expect(Object.keys(clip(r.project, 'o').keyframes ?? {})).toEqual(['opacity']);
    expect(clip(r.project, 'o').scale).toBeUndefined();
  });
});

describe('groups and labels', () => {
  it('groups clips, selects the whole group, and ungroups', () => {
    const p = project();
    expect(group(p, ['a'])).toBe('Select two or more clips to group them.');
    const r = group(p, ['a', 'o']);
    if (typeof r === 'string') throw new Error(r);
    expect(withMates(r.project, 'a').sort()).toEqual(['a', 'o']);
    expect(withMates(r.project, 'a', true)).toEqual(['a']); // Alt: the clip alone
    const back = ungroup(r.project, ['a', 'o']);
    if (typeof back === 'string') throw new Error(back);
    expect(back.clips.some(c => c.group)).toBe(false);
    expect(ungroup(p, ['a'])).toBe('Nothing selected is grouped.');
  });

  it('gives copies a group of their own', () => {
    const r = group(project(), ['a', 'o']);
    if (typeof r === 'string') throw new Error(r);
    const g = clip(r.project, 'a').group;
    const d = duplicate(r.project, ['a', 'o'], false);
    const made = d.project.clips.filter(c => d.select.includes(c.id));
    expect(new Set(made.map(c => c.group)).size).toBe(1);
    expect(made[0]!.group).not.toBe(g);
    const s = split(r.project, ['a'], 2, false);
    if (typeof s === 'string') throw new Error(s);
    expect(clip(s.project, s.select[0]!).group).not.toBe(g);
  });

  it('labels clips with the web editor colour names (in muted tones), and takes a label away', () => {
    const r = setLabel(project(), ['a', 'b'], 'teal');
    if (typeof r === 'string') throw new Error(r);
    expect([clip(r, 'a').label, labelColour('teal')]).toEqual(['teal', '#64a09a']);
    const none = setLabel(r, ['a'], null);
    if (typeof none === 'string') throw new Error(none);
    expect(clip(none, 'a').label).toBeUndefined();
  });
});

describe('moving clips', () => {
  it('swaps neighbours keeping the gap between them', () => {
    const p = project();
    const r = swap(p, 'u', -1);
    if (!r || typeof r === 'string') throw new Error(String(r));
    expect([clip(r, 'u').start, clip(r, 's').start]).toEqual([0, 5]);
    expect(swap(p, 'u', 1)).toBe('Nothing after this clip to swap with.');
  });

  it('splits every track at the playhead and selects from the playhead', () => {
    const r = splitAll(project(), 1.5, false);
    if (typeof r === 'string') throw new Error(r);
    expect(r.count).toBe(4); // a, o, s and the text
    expect(r.project.clips.length).toBe(10);
    expect(splitAll(project(), 9, false)).toBe('Nothing under the playhead to split.');
    expect(selectFrom(project(), 4.5, 1).sort()).toEqual(['b', 'o', 'u']);
    expect(selectFrom(project(), 1, -1).sort()).toEqual(['a', 's', 'txt']);
  });
});

describe('keyframe tools', () => {
  it('zooms in by a fifth over the clip, or out', () => {
    const p = project();
    expect(clip(dynZoom(p, 'a', 1)!, 'a').keyframes?.scale).toEqual([{t: 0, v: 1.5}, {t: 4, v: 1.8}]);
    expect(clip(dynZoom(p, 'a', -1)!, 'a').keyframes?.scale).toEqual([{t: 0, v: 1.8}, {t: 4, v: 1.5}]);
    expect(dynZoom(p, 's', 1)).toBeNull(); // sound has no size
  });
});

describe('split screen', () => {
  it('fills the cells, each picture cropped to its cell and the size that fits it', () => {
    const r = splitScreen(project(), ['a', 'o'], '2h');
    if (typeof r === 'string') throw new Error(r);
    // the overlay (top track) goes in the left cell; a tall picture in a 640 x 720 cell is cropped top and bottom
    const o = clip(r.project, 'o');
    expect([o.x, o.y]).toEqual([-320, 0]);
    expect(o.crop?.top).toBeCloseTo((1 - 0.5625 / (640 / 720)) / 2, 3);
    // the wide video is cropped at the sides and fills the right cell
    const a = clip(r.project, 'a');
    expect([a.x, a.y, a.rotation]).toEqual([320, 0, undefined]);
    const fit = Math.min(1280 / 1920, 720 / 1080);
    expect(1920 * fit * a.scale! * (1 - (a.crop?.left ?? 0) - (a.crop?.right ?? 0))).toBeCloseTo(640, 0);
    expect(splitScreen(project(), ['a'], '2h')).toMatch(/two to four/);
  });
});

describe('pro trims', () => {
  it('picks the tool from the modifiers, or the armed one', () => {
    expect([proTrim(true, true, false), proTrim(true, false, true), proTrim(false, true, false), proTrim(false, true, true), proTrim(false, false, false)]).toEqual([
      'ripple',
      'roll',
      'slip',
      'slide',
      null,
    ]);
    expect(proTrim(false, false, false, 'roll')).toBe('roll');
  });

  it('ripple trims on any track, moving what comes after', () => {
    const p = project();
    const l = planRipple(p, 's', 'r', 3, opts);
    expect([l.s?.dur, l.u?.start]).toEqual([3, 6]);
  });

  it('rolls the cut between two clips', () => {
    const p = project();
    expect(neighbours(p, 'a').next?.id).toBe('b');
    const l = withLayout(p, planRoll(p, 'a', 'r', 5, opts));
    expect([clip(l, 'a').dur, clip(l, 'b').start, clip(l, 'b').dur, clip(l, 'b').source_in]).toEqual([5, 5, 2, 3]);
  });

  it('slips the file under a clip and slides a clip between its neighbours', () => {
    const p = project();
    const slipped = withLayout(p, planSlip(p, 'b', -1, opts));
    expect([clip(slipped, 'b').start, clip(slipped, 'b').source_in]).toEqual([4, 3]);
    p.clips.push({id: 'c', track: 'v1', start: 7, dur: 2, source_in: 1, media: 'vid'});
    const slid = withLayout(p, planSlide(p, 'b', 1, opts));
    expect([clip(slid, 'a').dur, clip(slid, 'b').start, clip(slid, 'c').start, clip(slid, 'c').dur, clip(slid, 'c').source_in]).toEqual([5, 5, 8, 1, 2]);
  });
});

describe('check timeline', () => {
  it('finds gaps on the main track and clips whose file is missing, in the whole video or the marked part', () => {
    const p = project();
    clip(p, 'b').start = 5; // a 1 s gap after the first clip
    expect(checkTimeline(p, null, []).map(i => i.text)).toEqual(['Main track gap (1.00 s)']);
    const missing = checkTimeline(p, null, ['mp3']);
    expect(missing.filter(i => i.text === 'Missing media: song.mp3').map(i => i.time)).toEqual([0, 5]);
    // only the part between the marks: 0 to 3 s has no gap, and 8 to 10 s is empty
    expect(checkTimeline(p, {s: 0, e: 3}, [])).toEqual([]);
    expect(checkTimeline(p, {s: 7, e: 10}, [])[0]).toMatchObject({text: 'Main track gap (2.00 s)', time: 8});
  });
});
