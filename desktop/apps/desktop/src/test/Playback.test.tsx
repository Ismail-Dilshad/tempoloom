// Playback: which clip is seen and heard at a time, the clock (play, pause, end, loop, seek), and the
// Player's controls and shortcuts. The media elements themselves need the desktop app (they read files
// through the asset protocol), so here no file is loaded and only the clock and the controls are checked.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {Playback, duration, pictureAt, soundsAt} from '@/features/player/playback';
import {Player} from '@/features/player/Player';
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
      {id: 'beach', name: 'beach.mp4', kind: 'video', duration: 6, has_audio: true},
      {id: 'quiet', name: 'quiet.mp4', kind: 'video', duration: 6, has_audio: false},
      {id: 'logo', name: 'logo.png', kind: 'image'},
      {id: 'song', name: 'song.mp3', kind: 'audio', duration: 8},
    ],
    clips: [
      {id: 'c1', track: 'v1', start: 0, dur: 4, source_in: 1, media: 'beach'},
      {id: 'c2', track: 'v1', start: 4, dur: 2, media: 'quiet'},
      {id: 'c3', track: 'o1', start: 1, dur: 1, media: 'logo'},
      {id: 'c4', track: 'a1', start: 0, dur: 8, media: 'song'},
      {id: 'c5', track: 't1', start: 0, dur: 3, text: 'Hello'},
    ],
  };
}

describe('what plays at a time', () => {
  it('shows the top picture and plays every sound', () => {
    const p = project();
    expect(duration(p)).toBe(8);
    expect(pictureAt(p, 0.5)).toMatchObject({clip: {id: 'c1'}, at: 1.5}); // from 1 s into the file
    expect(pictureAt(p, 1.5)?.clip.id).toBe('c3'); // the overlay is above the main track
    expect(pictureAt(p, 4)?.clip.id).toBe('c2'); // a clip starts exactly at its start
    expect(pictureAt(p, 7)).toBeNull(); // only sound there
    expect(soundsAt(p, 0.5).map(s => s.clip.id)).toEqual(['c1', 'c4']);
    expect(soundsAt(p, 4.5).map(s => s.clip.id)).toEqual(['c4']); // the silent video adds no sound
    p.tracks[1]!.hidden = true;
    p.tracks[3]!.muted = true;
    expect(pictureAt(p, 1.5)?.clip.id).toBe('c1');
    expect(soundsAt(p, 0.5).map(s => s.clip.id)).toEqual(['c1']);
  });
});

describe('the clock', () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  const run = (ms: number) => {
    now += ms;
    const due = frames;
    frames = [];
    for (const f of due) f(now);
  };

  beforeEach(() => {
    now = 1000;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('plays, pauses, stops at the end and starts over', () => {
    const pb = new Playback();
    pb.setProject(project());
    pb.play();
    run(500);
    expect(pb.time).toBeCloseTo(0.5);
    pb.pause();
    run(500);
    expect(pb.time).toBeCloseTo(0.5);
    pb.seek(7.5);
    pb.play();
    run(1000);
    expect(pb.playing).toBe(false);
    expect(pb.time).toBe(8);
    pb.play(); // at the end, play starts over
    expect(pb.time).toBe(0);
  });

  it('loops, and keeps the playhead inside the project', () => {
    const pb = new Playback();
    pb.setProject(project());
    pb.setLoop(true);
    pb.seek(7.9);
    pb.play();
    run(200);
    expect(pb.playing).toBe(true);
    expect(pb.time).toBe(0);
    pb.seek(-3);
    expect(pb.time).toBe(0);
    pb.seek(99);
    expect(pb.time).toBe(8);
    // a shorter project brings the playhead back to its end
    const p = project();
    p.clips = p.clips.filter(c => c.id === 'c1');
    pb.setProject(p);
    expect(pb.time).toBe(4);
  });

  it('plays in to out and stops at the out mark; a pause forgets the stop', () => {
    const pb = new Playback();
    pb.setProject(project());
    pb.playRange(1, 2);
    expect(pb.time).toBe(1);
    run(600);
    expect(pb.playing).toBe(true);
    run(600);
    expect(pb.playing).toBe(false);
    expect(pb.time).toBe(2);
    pb.playRange(1, 2);
    pb.pause();
    pb.play();
    run(1500);
    expect(pb.playing).toBe(true); // a plain play goes on past the old out mark
    pb.dispose();
  });

  it('keeps a preview volume, and turning it up unmutes', () => {
    const pb = new Playback();
    pb.setMuted(true);
    pb.setVolume(0.4);
    expect([pb.volume, pb.muted]).toEqual([0.4, false]);
    pb.setVolume(3);
    expect(pb.volume).toBe(1);
  });

  it('does not play an empty project', () => {
    const pb = new Playback();
    pb.setProject({...project(), clips: []});
    pb.play();
    expect(pb.playing).toBe(false);
  });
});

describe('the player', () => {
  it('plays and pauses from the button and the keyboard, and shows the time', () => {
    const pb = new Playback();
    pb.setProject(project());
    render(<Player project={project()} playback={pb} selection={[]} onSelect={() => {}} onPreview={() => {}} onChange={() => {}} onRatio={() => {}} onSaveFrame={() => {}} />);
    const player = screen.getByRole('region', {name: 'Player'});
    expect(within(player).getByText('00:00:08:00')).toBeInTheDocument();
    fireEvent.click(within(player).getByRole('button', {name: 'Play'}));
    expect(within(player).getByRole('button', {name: 'Pause'})).toBeInTheDocument();
    fireEvent.click(within(player).getByRole('button', {name: 'Pause'}));
    act(() => pb.seek(2.5));
    expect(within(player).getByText('00:00:02:15')).toBeInTheDocument();
    fireEvent.click(within(player).getByRole('button', {name: 'Preview options'}));
    fireEvent.click(screen.getByRole('menuitemcheckbox', {name: /Loop playback/}));
    expect(pb.loop).toBe(true);
    // a click on the speaker mutes the preview (right-click opens its volume)
    fireEvent.click(within(player).getByRole('button', {name: 'Preview volume'}));
    expect(pb.muted).toBe(true);
    expect(within(player).getByRole('button', {name: 'Preview volume'})).toHaveAttribute('aria-pressed', 'true');
    pb.dispose();
  });

  it('invites adding media while the project is empty', () => {
    const pb = new Playback();
    const p = {...project(), clips: []};
    pb.setProject(p);
    render(<Player project={p} playback={pb} selection={[]} onSelect={() => {}} onPreview={() => {}} onChange={() => {}} onRatio={() => {}} onSaveFrame={() => {}} />);
    const player = screen.getByRole('region', {name: 'Player'});
    expect(within(player).getByRole('heading', {name: 'Your video plays here'})).toBeInTheDocument();
    expect(within(player).getByRole('heading', {level: 2})).toHaveTextContent('Player');
    pb.dispose();
  });
});
