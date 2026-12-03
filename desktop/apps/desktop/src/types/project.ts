// The project model as the interface sees it. It mirrors engine/tl-project (Rust is the source of
// truth); keep the two in step when either changes.

export const DEFAULT_FPS = 60;

export type Id = string;
export type TrackKind = 'video' | 'audio' | 'text' | 'overlay';
export type MediaKind = 'video' | 'audio' | 'image';

/** A property's value at a moment of a clip (seconds from its start), and how it moves on to the next. */
export interface Keyframe {
  t: number;
  v: number;
  /** The move to the next keyframe (smooth): a named easing, or a curve [x1, y1, x2, y2]. */
  e?: Ease;
}
export type Ease = 'smooth' | 'linear' | 'in' | 'out' | 'hold' | number[];

export interface Track {
  id: Id;
  kind: TrackKind;
  name?: string;
  locked?: boolean;
  hidden?: boolean;
  muted?: boolean;
  /** Sound level of every clip on the track (the mixer), 0 to 2 (1). */
  volume?: number;
  /** The track's colour on the timeline (a label colour name); none: its kind's own colour. */
  color?: string;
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
  // How it looks and sounds (tl_project::Look; absent means the default shown).
  /** Sound level, 0 to 2 (1). */
  volume?: number;
  muted?: boolean;
  /** Fades, seconds (0). */
  fade_in?: number;
  fade_out?: number;
  /** 0 to 1 (1). */
  opacity?: number;
  /** 1 fits the frame (1). */
  scale?: number;
  /** Offset from the centre in pixels of the frame (0). */
  x?: number;
  y?: number;
  /** Degrees clockwise (0). */
  rotation?: number;
  /** Text: letter size in pixels of the frame, and colour (#rrggbb). */
  size?: number;
  color?: string;
  /** How fast the source plays, 0.25 to 4 (1): at 2× the clip lasts half as long as the part of the file it shows. */
  speed?: number;
  /** Colour adjustments (absent: none). */
  adj?: Adjust;
  /** Held in place in the player (a drag on the picture does not move it). */
  position_locked?: boolean;
  /** Mirrored left to right, and upside down. */
  flip_h?: boolean;
  flip_v?: boolean;
  /** The part cut away at each edge, 0 to 1 of the picture's width or height; the rest stays where it was. */
  crop?: Crop;
  /** Text: how the lines line up (center). */
  align?: 'left' | 'center' | 'right';
  /** Text: an outline this wide in frame pixels (0), in this colour (black). */
  stroke?: number;
  stroke_color?: string;
  /** Text: false turns the soft shadow off (on). */
  shadow?: boolean;
  /** Text: a box behind the lines, in this colour (black). */
  text_box?: boolean;
  box_color?: string;
  /** Text: shown in capitals. */
  upper?: boolean;
  /** The label colour on the timeline: red, orange, yellow, green, teal, blue, purple or pink. */
  label?: string;
  /** Clips with the same group id are selected and moved together. */
  group?: string;
  /** The transition on the cut before this clip: its kind and length (0.2 to 2 s), centred on the cut. */
  trans?: {type: string; dur: number};
  /** A caption: its look (see captions.ts), its words' times from the clip's start, its language, the highlight. */
  caption?: {look: string; words?: Word[]; lang?: string; hl?: string};
}

/** A caption's word and when it is said (seconds from the clip's start). */
export interface Word {
  t: string;
  s: number;
  e: number;
}

export interface Crop {
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

/** Colour adjustments, 0 when unchanged: brightness, contrast, saturation, temperature -100 to 100, hue -180 to
 *  180 degrees, vignette 0 to 100, blur 0 to 30 px. */
export interface Adjust {
  brightness?: number;
  contrast?: number;
  saturation?: number;
  hue?: number;
  temperature?: number;
  vignette?: number;
  blur?: number;
}

/** The marked in and out points (seconds); either may be missing while only one is marked. */
export interface Range {
  in?: number;
  out?: number;
}

export interface Marker {
  t: number;
  name?: string;
}

export interface Media {
  id: Id;
  name: string;
  kind: MediaKind;
  duration?: number;
  /** Where the file is on this computer. */
  path?: string;
  width?: number;
  height?: number;
  has_audio?: boolean;
}

/** The id of the main video track, which every project has (tl_project::MAIN_TRACK). */
export const MAIN_TRACK = 'v1';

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
  markers?: Marker[];
  range?: Range;
  /** The colour behind every picture (#rrggbb; black). */
  background?: string;
}

/** Who made a change: you, the built-in AI, or an outside agent (mirrors tl-commands::Origin). */
export type Origin = {kind: 'you'} | {kind: 'ai'; request: Id} | {kind: 'agent'; name: string};

/** The open project as the shell sends it after every change (session::Snapshot). */
export interface Snapshot {
  project: Project;
  /** The file the project is saved to. */
  path: string;
  canUndo: boolean;
  canRedo: boolean;
  /** When it was last written to disk (milliseconds since 1970). */
  savedAt: number | null;
}

/** What an import did (session::Imported). */
export interface Imported {
  snapshot: Snapshot;
  added: string[];
  skipped: {name: string; reason: string}[];
}

/** The edits the interface sends (tl_commands::Command, the same JSON shape). A list of them is applied
 *  as one step. */
export type Edit =
  | {type: 'move_clip'; id: Id; track: Id; start: number}
  | {type: 'trim_clip'; id: Id; start: number; dur: number; source_in: number}
  | {type: 'add_clip'; clip: Clip}
  | {type: 'remove_clip'; id: Id}
  | {type: 'replace_clip'; clip: Clip}
  | {type: 'set_track'; track: Track}
  | {type: 'add_track'; track: Track; index: number}
  | {type: 'remove_track'; id: Id}
  | {type: 'set_markers'; markers: Marker[]}
  | {type: 'set_range'; range: Range | null}
  | {type: 'set_background'; color: string | null}
  | {type: 'set_format'; width: number; height: number; fps: number}
  | {type: 'rename'; name: string};
