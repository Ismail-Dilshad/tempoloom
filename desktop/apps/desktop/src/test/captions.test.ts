import {describe, expect, it} from 'vitest';
import {addCaptions, captionFrame, lookAll, soundSources, speechCues, parseSubtitles, projectLook, retext, shiftWords, splitWords, toSrt, wrap} from '@/features/captions/captions';
import {diff, split, trimTo} from '@/features/timeline/actions';
import type {Clip, Project} from '@/types/project';

const project = (more: Partial<Project> = {}): Project => ({
  version: 1,
  id: 'p',
  name: 'P',
  width: 1280,
  height: 720,
  fps: 30,
  tracks: [
    {id: 't1', kind: 'text'},
    {id: 'v1', kind: 'video'},
  ],
  media: [],
  clips: [],
  ...more,
});

const SRT = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> there\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n{\\an8}Second line\r\n';

describe('subtitle files', () => {
  it('reads SRT and WebVTT cues, taking tags out', () => {
    expect(parseSubtitles(SRT)).toEqual([
      {s: 1, e: 2.5, text: 'Hello there'},
      {s: 3, e: 4, text: 'Second line'},
    ]);
    const vtt = 'WEBVTT\n\n00:05.200 --> 00:06.000 align:start\nShort form\n\n01:00:00.000 --> 01:00:01.000\nAn hour in\n';
    expect(parseSubtitles(vtt)).toEqual([
      {s: 5.2, e: 6, text: 'Short form'},
      {s: 3600, e: 3601, text: 'An hour in'},
    ]);
    // no times, or an end before the start: skipped
    expect(parseSubtitles('1\nno times here\n\n2\n00:00:02,000 --> 00:00:01,000\nBackwards')).toEqual([]);
  });

  it('round-trips through SRT', () => {
    const {project: p} = addCaptions(project(), parseSubtitles(SRT), {look: 'clean'});
    const out = toSrt(p);
    expect(out).toBe('1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line\n');
    expect(parseSubtitles(out)).toEqual(parseSubtitles(SRT));
  });
});

describe('placing captions', () => {
  it('puts the cues on a new Captions track, low in the frame, with evenly spread words', () => {
    const {project: p, count} = addCaptions(project(), [{s: 0, e: 2, text: 'one two'}], {look: 'boxed'});
    expect(count).toBe(1);
    expect(p.tracks[0]).toMatchObject({kind: 'text', name: 'Captions'});
    const c = p.clips[0]!;
    expect(c).toMatchObject({track: p.tracks[0]!.id, start: 0, dur: 2, text: 'one two', y: 259, text_box: true, box_color: '#000000', stroke: 0});
    expect(c.caption).toEqual({
      look: 'boxed',
      words: [
        {t: 'one', s: 0, e: 1},
        {t: 'two', s: 1, e: 2},
      ],
    });
  });

  it('ends a cue where the next begins, reuses a free Captions track, and replaces only unlocked captions', () => {
    let {project: p} = addCaptions(project(), [{s: 0, e: 1, text: 'a'}], {look: 'clean'});
    const track = p.tracks[0]!.id;
    ({project: p} = addCaptions(p, [{s: 2, e: 5, text: 'b'}, {s: 3, e: 4, text: 'c'}], {look: 'clean'}));
    expect(p.tracks.filter(t => t.name === 'Captions')).toHaveLength(1);
    expect(p.clips.map(c => [c.track === track, c.start, c.dur])).toEqual([
      [true, 0, 1],
      [true, 2, 1],
      [true, 3, 1],
    ]);
    const locked = {...p, tracks: p.tracks.map(t => (t.id === track ? {...t, locked: true} : t))};
    const r = addCaptions(locked, [{s: 0, e: 1, text: 'new'}], {look: 'clean', replace: true});
    expect(r.project.clips.filter(c => c.track === track)).toHaveLength(3); // the locked track keeps its captions
    expect(r.project.tracks.filter(t => t.name === 'Captions')).toHaveLength(2);
  });

  it('wraps long lines and puts every unlocked caption in one look', () => {
    expect(wrap('a quick brown fox jumps over the lazy dog and keeps running far'.split(' '))).toBe('a quick brown fox jumps over the lazy dog\nand keeps running far');
    const {project: p} = addCaptions(project(), [{s: 0, e: 1, text: 'x'}, {s: 1, e: 2, text: 'y'}], {look: 'clean'});
    expect(projectLook(p)).toBe('clean');
    const r = lookAll(p, 'interview');
    expect(r.count).toBe(2);
    expect(projectLook(r.project)).toBe('interview');
    expect(r.project.clips[0]).toMatchObject({text_box: true, box_color: '#19233a', shadow: false});
    expect(lookAll(r.project, 'clean').project.clips[0]!.box_color).toBeUndefined();
  });
});

describe('word times', () => {
  const cap: Clip = {
    id: 'c',
    track: 't1',
    start: 1,
    dur: 3,
    text: 'one two three',
    caption: {
      look: 'clean',
      words: [
        {t: 'one', s: 0, e: 1},
        {t: 'two', s: 1, e: 2},
        {t: 'three', s: 2, e: 3},
      ],
    },
  };

  it('keeps times when a fix keeps the word count, else spreads them', () => {
    expect(retext(cap, 'won two three').caption!.words![0]).toEqual({t: 'won', s: 0, e: 1});
    expect(retext(cap, 'just two').caption!.words).toEqual([
      {t: 'just', s: 0, e: 1.5},
      {t: 'two', s: 1.5, e: 3},
    ]);
  });

  it('splits words between the parts and shifts them when the start is trimmed', () => {
    const [a, b] = splitWords(cap, 1.5);
    expect(a.text).toBe('one two');
    expect(a.caption!.words!.at(-1)).toEqual({t: 'two', s: 1, e: 1.5});
    expect(b.text).toBe('three');
    expect(b.caption!.words).toEqual([{t: 'three', s: 0.5, e: 1.5}]);
    expect(shiftWords(cap, 1).caption!.words!.map(w => w.s)).toEqual([-1, 0, 1]);
  });

  it('follows the timeline’s split and trim', () => {
    const p = project({clips: [cap]});
    const r = split(p, ['c'], 2.5, false);
    if (typeof r === 'string') throw new Error(r);
    expect(r.project.clips.map(c => c.text).sort()).toEqual(['one two', 'three']);
    const t = trimTo(p, ['c'], 2, 'start', false);
    if (typeof t === 'string') throw new Error(t);
    expect(t.project.clips[0]!.caption!.words!.map(w => w.s)).toEqual([-1, 0, 1]);
    // dragging the start edge in by a second (the end stays) keeps each word on its moment
    const [edit] = diff(p, {...p, clips: [{...cap, start: 2, dur: 2}]});
    expect(edit!.type === 'replace_clip' && edit.clip.caption!.words!.map(w => w.s)).toEqual([-1, 0, 1]);
  });
});

describe('drawing word by word', () => {
  const words = [
    {t: 'one', s: 0, e: 1},
    {t: 'two', s: 1, e: 2},
    {t: 'three', s: 2, e: 3},
  ];
  const cap = (look: string): Clip => ({id: 'c', track: 't1', start: 0, dur: 3, text: 'one two\nthree', caption: {look, words}});
  const lines = ['one two', 'three'];

  it('lights the word being said, shows one word popping in, or builds up', () => {
    expect(captionFrame(cap('karaoke'), lines, 1.5)).toEqual({lines: [{words: ['one', 'two'], lit: 1}, {words: ['three'], lit: -1}], pop: 1});
    expect(captionFrame(cap('build'), lines, 0.5)).toEqual({lines: [{words: ['one'], lit: 0}], pop: 1});
    expect(captionFrame(cap('build'), lines, 2.5)!.lines).toEqual([
      {words: ['one', 'two'], lit: -1},
      {words: ['three'], lit: 0},
    ]);
    const w = captionFrame(cap('word'), lines, 1.06)!;
    expect(w.lines).toEqual([{words: ['two'], lit: -1}]);
    expect(w.pop).toBeCloseTo(1.09);
    expect(captionFrame(cap('word'), lines, 1.5)!.pop).toBe(1);
  });

  it('leaves phrase looks and text that no longer matches its words to plain drawing', () => {
    expect(captionFrame(cap('clean'), lines, 1)).toBeNull();
    expect(captionFrame(cap('karaoke'), ['one two'], 1)).toBeNull();
  });
});

describe('captions from speech', () => {
  const p = project({
    tracks: [
      {id: 't1', kind: 'text'},
      {id: 'v1', kind: 'video'},
      {id: 'a1', kind: 'audio', muted: true},
    ],
    media: [
      {id: 'm', name: 'talk.mp4', kind: 'video', has_audio: true},
      {id: 'quiet', name: 'b-roll.mp4', kind: 'video', has_audio: false},
      {id: 'song', name: 'song.mp3', kind: 'audio'},
    ],
    clips: [
      {id: 'a', track: 'v1', start: 10, dur: 4, media: 'm', source_in: 2, speed: 2},
      {id: 'b', track: 'v1', start: 14, dur: 2, media: 'quiet'},
      {id: 's', track: 'a1', start: 0, dur: 9, media: 'song'},
    ],
  });

  it('reads only clips whose sound is heard', () => {
    expect(soundSources(p).map(x => x.clip.id)).toEqual(['a']);
  });

  it('puts the words on the timeline through each clip, in lines that end at pauses and sentences', () => {
    const words = [
      {t: 'before', s: 0, e: 1}, // before the clip's part of the file
      {t: 'hello', s: 2, e: 2.4},
      {t: 'there.', s: 2.6, e: 3},
      {t: 'next', s: 3.2, e: 3.6},
      {t: 'line', s: 3.8, e: 4},
      {t: 'later', s: 6, e: 6.4},
    ];
    const cues = speechCues(p, {m: words});
    expect(cues).toEqual([
      {s: 10, e: 10.5, text: 'Hello there.', words: [{t: 'Hello', s: 0, e: 0.2}, {t: 'there.', s: 0.3, e: 0.5}]},
      {s: 10.6, e: 11, text: 'Next line', words: [{t: 'Next', s: 0, e: 0.2}, {t: 'line', s: 0.3, e: 0.4}]},
      {s: 12, e: 12.2, text: 'Later', words: [{t: 'Later', s: 0, e: 0.2}]},
    ]);
    // each line becomes a caption with its words' times
    const {project: out, count} = addCaptions(p, cues, {look: 'karaoke', lang: 'en'});
    expect(count).toBe(3);
    expect(out.clips.at(-1)).toMatchObject({start: 12, text: 'Later', caption: {look: 'karaoke', lang: 'en', words: [{t: 'Later', s: 0, e: 0.2}]}});
  });
});
