// The project model as the interface sees it. It mirrors engine/tl-project (Rust is the source of
// truth); from step 2 these types are generated from the Rust structs instead of written by hand.

export type Id = string;
export type TrackKind = 'video' | 'audio' | 'text' | 'overlay';
export type MediaKind = 'video' | 'audio' | 'image';

export interface Keyframe {
  t: number;
  v: number;
}

export interface Track {
  id: Id;
  kind: TrackKind;
  name?: string;
  locked?: boolean;
  hidden?: boolean;
  muted?: boolean;
}

export interface Clip {
  id: Id;
  track: Id;
  start: number;
  dur: number;
  source_in?: number;
  media?: Id;
  text?: string;
  keyframes?: Record<string, Keyframe[]>;
}

export interface Media {
  id: Id;
  name: string;
  kind: MediaKind;
  duration?: number;
}

export interface Project {
  version: number;
  id: Id;
  name: string;
  width: number;
  height: number;
  fps: number;
  tracks: Track[];
  clips: Clip[];
  media: Media[];
}

/** Who made a change: you, the built-in AI, or an outside agent (mirrors tl-commands::Origin). */
export type Origin = {kind: 'you'} | {kind: 'ai'; request: Id} | {kind: 'agent'; name: string};
