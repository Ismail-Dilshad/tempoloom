// Sample data for step 1: the interface is drawn from it until the engine provides real projects.
import type {Project} from '@/types/project';

export const sampleProject: Project = {
  version: 1,
  id: 'sample',
  name: 'Product launch',
  width: 1920,
  height: 1080,
  fps: 30,
  tracks: [
    {id: 't1', kind: 'text', name: 'Titles'},
    {id: 'o1', kind: 'overlay', name: 'Overlays'},
    {id: 'v1', kind: 'video', name: 'Main'},
    {id: 'a1', kind: 'audio', name: 'Voice'},
    {id: 'a2', kind: 'audio', name: 'Music'},
  ],
  clips: [
    {id: 'c1', track: 'v1', start: 0, dur: 6.5, media: 'm1'},
    {id: 'c2', track: 'v1', start: 6.5, dur: 5, media: 'm2'},
    {id: 'c3', track: 'v1', start: 11.5, dur: 7, media: 'm3'},
    {id: 'c4', track: 'o1', start: 3, dur: 4, media: 'm4'},
    {id: 'c5', track: 't1', start: 0.5, dur: 3, text: 'Meet Loom'},
    {id: 'c6', track: 't1', start: 12, dur: 3.5, text: 'Available today'},
    {id: 'c7', track: 'a1', start: 0, dur: 17, media: 'm5'},
    {id: 'c8', track: 'a2', start: 0, dur: 18.5, media: 'm6'},
  ],
  media: [
    {id: 'm1', name: 'intro-wide.mp4', kind: 'video', duration: 12.4},
    {id: 'm2', name: 'product-closeup.mov', kind: 'video', duration: 8.1},
    {id: 'm3', name: 'team-talk.mp4', kind: 'video', duration: 41.0},
    {id: 'm4', name: 'logo.png', kind: 'image'},
    {id: 'm5', name: 'voiceover.wav', kind: 'audio', duration: 17.2},
    {id: 'm6', name: 'upbeat-score.mp3', kind: 'audio', duration: 96.0},
  ],
};

/** The AI's last request and its changes waiting for review (the drawer's sample conversation). */
export const sampleChat = [
  {from: 'you' as const, text: 'Tighten the intro and add a title over the close-up.'},
  {from: 'ai' as const, text: 'Trimmed the intro to 6.5 s and added “Meet Loom” over the close-up. Keep or undo each change below.'},
];

export const sampleReview = [
  {id: 'r1', name: 'intro-wide.mp4', note: 'Changed: trimmed', kind: 'changed' as const},
  {id: 'r2', name: 'Meet Loom', note: 'Added', kind: 'added' as const},
];

/** The tools the AI can use (mirrors mcp/servers.json); all off until turned on. */
export const sampleTools = [
  {id: 'tempoloom', name: 'Tempoloom engine', area: 'Editing', on: true},
  {id: 'blender', name: 'Blender', area: '3D', on: false},
  {id: 'chrome', name: 'Chrome', area: 'Browser', on: false},
  {id: 'fetch', name: 'Web pages', area: 'Search', on: true},
  {id: 'files', name: 'Project files', area: 'Files', on: false},
  {id: 'git', name: 'Git', area: 'Coding', on: false},
];

/** Seconds as 00:00:00 (minutes, seconds, frames at 30 fps). */
export function timecode(seconds: number, fps = 30): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const f = Math.floor((s % 1) * fps);
  return [m, sec, f].map(n => String(n).padStart(2, '0')).join(':');
}
