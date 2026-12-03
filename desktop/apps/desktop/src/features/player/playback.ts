// Playback: the clock that moves the playhead, and the picture and sound that follow it.
//
// The preview plays the project's files with the webview's own <video>, <audio> and <img> elements (read
// through the asset protocol), one per clip, and draws every visible layer on the player's canvas, bottom
// track first, with each clip's scale, position, rotation, opacity and fades; text clips are drawn too.
// Sound goes through Web Audio: a gain per clip (volume up to 200%, fades, mute) into a master that the
// sound meter reads. The clock is the master: each frame it works out what is at the playhead and nudges
// the media back when it drifts. The engine's GPU compositor (tl-render) replaces the drawing later.
//
// Kept outside React: it ticks 60 times a second, and only the parts that show the time subscribe to it.
import {captionFrame, highlightOf} from '@/features/captions/captions';
import {parseGradient} from '@/lib/background';
import {mediaUrl} from '@/lib/ipc';
import type {Adjust, Clip, Media, Project} from '@/types/project';
import {at, valueAt} from './keyframes';
import {joins, transitionFrame, type Mod} from './transitions';


/** Media drifting further than this from the clock is put back in place (seconds). */
const DRIFT = 0.3;

/** The end of the last clip (seconds). */
export function duration(p: Project): number {
  return p.clips.reduce((end, c) => Math.max(end, c.start + c.dur), 0);
}

export interface Active {
  clip: Clip;
  /** Undefined for a text clip. */
  media?: Media;
  /** Where in the file the playhead is (seconds). */
  at: number;
}

const live = (c: Clip, t: number) => t >= c.start && t < c.start + c.dur;
const activeAt = (p: Project, c: Clip, t: number): Active | null => {
  if (!live(c, t)) return null;
  const media = c.media ? p.media.find(m => m.id === c.media) : undefined;
  if (c.media && !media) return null;
  return {clip: c, media, at: (c.source_in ?? 0) + (t - c.start) * (c.speed ?? 1)};
};

/** The pictures at time `t`, bottom layer first (tracks are listed top first): video, pictures and text. */
export function layersAt(p: Project, t: number): Active[] {
  const out: Active[] = [];
  for (const track of [...p.tracks].reverse()) {
    if (track.hidden || track.kind === 'audio') continue;
    for (const c of p.clips) {
      if (c.track !== track.id) continue;
      const a = activeAt(p, c, t);
      if (a && (a.media ? a.media.kind !== 'audio' : c.text !== undefined)) out.push(a);
    }
  }
  return out;
}

/** A clip held at `t`, which may be outside its time (during a transition): its first or last frame there. */
const held = (p: Project, c: Clip, t: number): Active | null => {
  const media = c.media ? p.media.find(m => m.id === c.media) : undefined;
  if (c.media && !media) return null;
  return {clip: c, media, at: (c.source_in ?? 0) + Math.max(0, Math.min(c.dur, t - c.start)) * (c.speed ?? 1)};
};

/** One step of drawing the frame: a layer (with what a transition changes), or a colour over the whole frame. */
export type Paint = {layer: Active; mod?: Mod} | {wash: {colour: string; alpha: number; add?: boolean}};

/** What the player draws at `t` in a `W` by `H` frame, bottom first, as the web editor's paint: each track's clips,
 *  and over a cut with a transition both clips as the transition says (see transitions.ts). */
export function paintAt(p: Project, t: number, W: number, H: number): Paint[] {
  const out: Paint[] = [];
  const all = joins(p);
  for (const track of [...p.tracks].reverse()) {
    if (track.hidden || track.kind === 'audio') continue;
    const on = p.clips.filter(c => c.track === track.id).sort((a, b) => a.start - b.start);
    const done = new Set<string>();
    for (const c of on) {
      if (done.has(c.id)) continue;
      const j = all.find(x => x.a.id === c.id && t >= x.t0 && t < x.t0 + x.d);
      if (j) {
        const f = transitionFrame(j.type, (t - j.t0) / j.d, t, W, H);
        for (const d of f.draws) {
          const l = held(p, d.clip === 'A' ? j.a : j.b, t);
          if (l) out.push({layer: l, mod: d.mod});
        }
        if (f.wash) out.push({wash: f.wash});
        done.add(j.b.id);
        continue;
      }
      const a = activeAt(p, c, t);
      if (a && (a.media ? a.media.kind !== 'audio' : c.text !== undefined)) out.push({layer: a});
    }
  }
  return out;
}

/** Whether a clip is sound only: a sound file, or a clip on a sound track. */
const soundOnly = (p: Project, c: Clip) =>
  p.media.find(m => m.id === c.media)?.kind === 'audio' || p.tracks.find(tr => tr.id === c.track)?.kind === 'audio';

/** How far before its start and after its end a sound clip plays for its crossfades (the web's sndSpan): half the
 *  crossfade, as far as its file allows, at normal speed only. */
export function soundReach(p: Project, c: Clip): [number, number] {
  if (!soundOnly(p, c) || (c.speed ?? 1) !== 1) return [0, 0];
  const head = c.trans ? Math.max(0, Math.min(c.trans.dur / 2, c.source_in ?? 0)) : 0;
  const next = p.clips.find(o => o.track === c.track && o.id !== c.id && Math.abs(c.start + c.dur - o.start) < 0.05);
  const len = p.media.find(m => m.id === c.media)?.duration;
  const tail = next?.trans && len != null ? Math.max(0, Math.min(next.trans.dur / 2, len - (c.source_in ?? 0) - c.dur)) : 0;
  return [head, tail];
}

/** A sound clip's crossfade gain at `t` (the web's fade): rising over the cut before it, falling over the cut after. */
export function crossfadeAt(p: Project, c: Clip, t: number): number {
  if (!soundOnly(p, c)) return 1;
  let v = 1;
  const clamp = (u: number) => Math.max(0, Math.min(1, u));
  if (c.trans) v *= Math.sin((Math.PI / 2) * clamp((t - (c.start - c.trans.dur / 2)) / c.trans.dur));
  const next = p.clips.find(o => o.track === c.track && o.id !== c.id && Math.abs(c.start + c.dur - o.start) < 0.05);
  if (next?.trans) v *= Math.cos((Math.PI / 2) * clamp((t - (c.start + c.dur - next.trans.dur / 2)) / next.trans.dur));
  return v;
}

/** The top picture at time `t` (the clip on the highest visible picture track). */
export function pictureAt(p: Project, t: number): Active | null {
  const layers = layersAt(p, t).filter(l => l.media);
  return layers[layers.length - 1] ?? null;
}

/** The sound at time `t`: every clip with sound, not muted, on a track that is not muted. */
export function soundsAt(p: Project, t: number): Active[] {
  const out: Active[] = [];
  for (const track of p.tracks) {
    if (track.muted || track.kind === 'text') continue;
    for (const c of p.clips) {
      if (c.track !== track.id || c.muted) continue;
      const [head, tail] = soundReach(p, c);
      const a = head || tail ? (t >= c.start - head && t < c.start + c.dur + tail ? {...held(p, c, t)!, at: (c.source_in ?? 0) + (t - c.start)} : null) : activeAt(p, c, t);
      if (a?.media && (a.media.kind === 'audio' || (a.media.kind === 'video' && a.media.has_audio))) out.push(a);
    }
  }
  return out;
}

/** How far into its fades a clip is at time `t`: 0 silent or clear, 1 full. */
export function fadeAt(c: Clip, t: number): number {
  const into = t - c.start;
  const left = c.start + c.dur - t;
  const fin = c.fade_in ? Math.min(1, Math.max(0, into / c.fade_in)) : 1;
  const fout = c.fade_out ? Math.min(1, Math.max(0, left / c.fade_out)) : 1;
  return fin * fout;
}

type MediaEl = HTMLVideoElement | HTMLAudioElement | HTMLImageElement;

interface Player {
  media: string;
  el: MediaEl;
  gain?: GainNode;
}

export class Playback {
  time = 0;
  playing = false;
  loop = false;
  muted = false;
  /** Shuttle speed (J, K, L): 1 normal, 2, 4, 8 faster, below 0 backwards. */
  rate = 1;
  /** How loud the preview plays, 0 to 1 (the speaker's right-click slider; the project is not changed). */
  volume = 1;
  /** Playing stops here (Play in to out), or null. */
  private stopAt: number | null = null;
  private project: Project | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private players = new Map<string, Player>();
  private listeners = new Set<() => void>();
  private frame = 0;
  private startedAt = 0;
  private startTime = 0;
  private audio: {ctx: AudioContext; master: GainNode; meters: AnalyserNode[]} | null = null;

  /** Calls back whenever the time, playing, loop or mute changes; returns a stop function. */
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  private changed() {
    for (const fn of this.listeners) fn();
  }

  get end() {
    return this.project ? duration(this.project) : 0;
  }

  setProject(p: Project) {
    this.project = p;
    // Clips that are gone, or now show another file, let go of their element.
    for (const [id, pl] of this.players) {
      const c = p.clips.find(x => x.id === id);
      if (!c || c.media !== pl.media) this.drop(id);
    }
    if (this.time > this.end) this.time = this.end;
    this.sync();
    this.changed();
  }

  setCanvas(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.draw();
  }

  play() {
    if (this.playing || !this.project) return;
    if (this.end <= 0) return;
    if (this.rate > 0 && this.time >= this.end - 1e-3) this.time = 0;
    void this.audio?.ctx.resume();
    this.ensureAudio();
    this.playing = true;
    this.startedAt = performance.now();
    this.startTime = this.time;
    this.frame = requestAnimationFrame(this.tick);
    this.sync();
    this.changed();
  }

  pause() {
    this.stopAt = null;
    if (!this.playing) return;
    this.playing = false;
    this.rate = 1;
    cancelAnimationFrame(this.frame);
    // Stop where the picture is: take the playing video's own position, so pausing needs no seek (a seek
    // in a long file can take a moment, and the frame shown would not match the time).
    const top = this.project ? pictureAt(this.project, this.time) : null;
    const el = top ? this.players.get(top.clip.id)?.el : undefined;
    if (top && el instanceof HTMLVideoElement && el.readyState >= 2) {
      const t = top.clip.start + (el.currentTime - (top.clip.source_in ?? 0)) / (top.clip.speed ?? 1);
      if (Math.abs(t - this.time) < DRIFT) this.time = Math.max(top.clip.start, Math.min(t, top.clip.start + top.clip.dur - 1e-6));
    }
    this.sync();
    this.changed();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  /** J (back), K (stop), L (forward); pressed again, J and L go 2, 4 and 8 times as fast. */
  shuttle(dir: -1 | 0 | 1) {
    if (dir === 0) return this.pause();
    if (!this.project || this.end <= 0) return;
    const rate = this.playing && Math.sign(this.rate) === dir ? Math.max(-8, Math.min(8, this.rate * 2)) : dir;
    if (this.playing) {
      this.startTime = this.time;
      this.startedAt = performance.now();
      this.rate = rate;
      this.sync(true);
      this.changed();
    } else {
      this.rate = rate;
      this.play();
    }
  }

  seek(t: number) {
    this.time = Math.max(0, Math.min(t, this.end));
    this.startedAt = performance.now();
    this.startTime = this.time;
    this.sync(true);
    this.changed();
  }

  setLoop(on: boolean) {
    this.loop = on;
    this.changed();
  }

  /** Plays from `from` and stops at `to` (the in and out marks). */
  playRange(from: number, to: number) {
    if (to - from <= 0.01) return;
    this.pause();
    this.seek(from);
    this.play();
    this.stopAt = to;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume > 0) this.muted = false;
    this.sync();
    this.changed();
  }

  /** The picture size of a clip's file as it plays (0 × 0 before it loads). */
  sizeOf(id: string): [number, number] {
    const el = this.players.get(id)?.el;
    if (el instanceof HTMLImageElement) return [el.naturalWidth, el.naturalHeight];
    if (el instanceof HTMLVideoElement) return [el.videoWidth, el.videoHeight];
    return [0, 0];
  }

  setMuted(on: boolean) {
    this.muted = on;
    this.sync();
    this.changed();
  }

  /** The sound level now, left and right, 0 to 1 (for the meter). */
  levels(): [number, number] {
    if (!this.audio || !this.playing) return [0, 0];
    const buf = new Float32Array(this.audio.meters[0]!.fftSize);
    return this.audio.meters.map(a => {
      a.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      return Math.min(1, peak);
    }) as [number, number];
  }

  /** The frame shown now, as a PNG. */
  framePng(): Promise<Blob | null> {
    const cv = this.canvas;
    return cv ? new Promise(res => cv.toBlob(res, 'image/png')) : Promise.resolve(null);
  }

  /** Stops everything (the editor is closing). */
  dispose() {
    this.pause();
    for (const id of [...this.players.keys()]) this.drop(id);
    this.listeners.clear();
    void this.audio?.ctx.close();
    this.audio = null;
  }

  private drop(id: string) {
    const pl = this.players.get(id);
    if (!pl) return;
    if (!(pl.el instanceof HTMLImageElement)) pl.el.pause();
    pl.gain?.disconnect();
    pl.el.removeAttribute('src');
    this.players.delete(id);
  }

  private tick = () => {
    if (!this.playing) return;
    let t = this.startTime + ((performance.now() - this.startedAt) / 1000) * this.rate;
    if (this.stopAt !== null && this.rate > 0 && t >= this.stopAt) {
      this.time = this.stopAt;
      this.pause();
      this.sync(true);
      this.changed();
      return;
    }
    if ((this.rate > 0 && t >= this.end) || (this.rate < 0 && t <= 0)) {
      if (this.loop && this.end > 0) {
        t = this.rate > 0 ? 0 : this.end;
        this.startedAt = performance.now();
        this.startTime = t;
      } else {
        this.time = Math.max(0, Math.min(t, this.end));
        this.pause();
        return;
      }
    }
    this.time = t;
    this.sync();
    this.changed();
    this.frame = requestAnimationFrame(this.tick);
  };

  /** Web Audio, made on the first play (a browser allows sound to start only after a click or key). */
  private ensureAudio() {
    if (this.audio || typeof AudioContext === 'undefined') return;
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      const split = ctx.createChannelSplitter(2);
      const meters = [ctx.createAnalyser(), ctx.createAnalyser()];
      master.connect(ctx.destination);
      master.connect(split);
      meters.forEach((m, i) => {
        m.fftSize = 1024;
        split.connect(m, i);
      });
      this.audio = {ctx, master, meters};
      // Elements made before sound was on join it now.
      for (const pl of this.players.values()) this.connect(pl);
    } catch {
      this.audio = null;
    }
  }

  private connect(pl: Player) {
    if (!this.audio || pl.gain || pl.el instanceof HTMLImageElement) return;
    try {
      const src = this.audio.ctx.createMediaElementSource(pl.el);
      pl.gain = this.audio.ctx.createGain();
      src.connect(pl.gain).connect(this.audio.master);
    } catch {
      // Without Web Audio the element plays on its own (volume up to 100%).
    }
  }

  /** The element that plays a clip's file, made the first time it is needed. Null outside the desktop app. */
  private element(c: Clip, m: Media): MediaEl | null {
    const have = this.players.get(c.id);
    if (have) return have.el;
    const src = m.path ? mediaUrl(m.path) : null;
    if (!src) return null;
    const el = m.kind === 'image' ? new Image() : document.createElement(m.kind === 'video' ? 'video' : 'audio');
    // Read as CORS so the canvas stays readable (saving a frame, thumbnails) after a frame is drawn on it.
    el.crossOrigin = 'anonymous';
    if (!(el instanceof HTMLImageElement)) {
      el.preload = 'auto';
      el.addEventListener('seeked', () => this.draw());
      el.addEventListener('loadeddata', () => this.draw());
    } else el.addEventListener('load', () => this.draw());
    el.src = src;
    const pl: Player = {media: m.id, el};
    this.players.set(c.id, pl);
    this.connect(pl);
    return el;
  }

  /** Puts every clip's file where the clock says, plays or pauses it, sets its sound, and draws. */
  private sync(seeking = false) {
    const p = this.project;
    if (!p) return;
    const layers = paintAt(p, this.time, p.width, p.height).flatMap(x => ('layer' in x ? [x.layer] : []));
    const sounds = soundsAt(p, this.time);
    const now = new Map<string, Active>();
    for (const l of layers) if (l.media && l.media.kind !== 'image') now.set(l.clip.id, l);
    // A clip about to come in with a transition is made ready, on its first frame, a second ahead.
    for (const j of joins(p))
      if (this.time >= j.t0 - 1 && this.time < j.t0 && !now.has(j.b.id)) {
        const b = held(p, j.b, j.t0);
        if (b?.media && b.media.kind !== 'image') {
          const el = this.element(b.clip, b.media);
          if (el && !(el instanceof HTMLImageElement) && el.paused && Math.abs(el.currentTime - b.at) > 0.05) el.currentTime = b.at;
        }
      }
    for (const s of sounds) now.set(s.clip.id, s);
    const forward = this.playing && this.rate > 0;

    for (const [id, a] of now) {
      const el = this.element(a.clip, a.media!);
      if (!el || el instanceof HTMLImageElement) continue;
      const heard = !this.muted && sounds.some(s => s.clip.id === id);
      const track = p.tracks.find(tr => tr.id === a.clip.track);
      const level = heard
        ? valueAt(a.clip, 'volume', this.time) * (track?.volume ?? 1) * fadeAt(a.clip, Math.max(a.clip.start, Math.min(a.clip.start + a.clip.dur, this.time))) * crossfadeAt(p, a.clip, this.time) * this.volume
        : 0;
      const gain = this.players.get(id)?.gain;
      if (gain) {
        gain.gain.value = level;
        el.muted = false;
        el.volume = 1;
      } else {
        el.muted = level === 0;
        el.volume = Math.min(1, level);
      }
      const off = Math.abs(el.currentTime - a.at);
      const rate = this.rate * (a.clip.speed ?? 1);
      // Outside its own time (a transition) a picture holds its edge frame.
      const holding = !sounds.some(s => s.clip.id === id) && (this.time < a.clip.start || this.time >= a.clip.start + a.clip.dur);
      if (holding) {
        if (!el.paused) el.pause();
        if (off > 1 / (p.fps * 2) && !el.seeking) el.currentTime = a.at;
      } else if (forward) {
        if (el.playbackRate !== rate) el.playbackRate = rate;
        if (seeking || off > DRIFT * Math.max(1, rate)) el.currentTime = a.at;
        if (el.paused) void el.play().catch(() => {});
      } else {
        if (!el.paused) el.pause();
        // Backwards (J) the picture follows by seeking, a frame at a time as each seek lands.
        if (seeking || (off > 1 / (p.fps * 2) && !(this.playing && el.seeking))) el.currentTime = a.at;
      }
    }
    for (const [id, pl] of this.players) if (!now.has(id) && !(pl.el instanceof HTMLImageElement) && !pl.el.paused) pl.el.pause();
    for (const l of layers) if (l.media?.kind === 'image') this.element(l.clip, l.media);
    this.draw();
  }

  /** Draws every layer at the playhead, bottom first, fitted in the frame and then scaled, moved, turned
   *  and faded as each clip says. While a file is still seeking the last frame stays up. */
  private draw() {
    const cv = this.canvas;
    const g = cv?.getContext('2d');
    const p = this.project;
    if (!cv || !g || !p) return;
    const paints = paintAt(p, this.time, cv.width, cv.height);
    const layers = paints.flatMap(x => ('layer' in x ? [x.layer] : []));
    const ready = (el: MediaEl) =>
      el instanceof HTMLImageElement ? el.complete && el.naturalWidth > 0 : el instanceof HTMLVideoElement && el.readyState >= 2 && !el.seeking;
    const elOf = (l: Active) => (l.media ? this.players.get(l.clip.id)?.el : undefined);
    if (layers.some(l => l.media && elOf(l) && !ready(elOf(l)!))) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const fill = parseGradient(p.background);
    if (fill) {
      const {type, stops} = fill;
      const {width, height} = cv;
      const gradient = type === 'Radial'
        ? g.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.min(width, height) / 2)
        : g.createLinearGradient(0, 0, type === 'Horizontal' ? width : 0, type === 'Vertical' ? height : 0);
      gradient.addColorStop(0, stops[0]);
      gradient.addColorStop(1, stops[1]);
      g.fillStyle = gradient;
    } else {
      g.fillStyle = p.background ?? '#000';
    }
    g.fillRect(0, 0, cv.width, cv.height);
    // The canvas is the project's frame; positions are in its pixels.
    const k = cv.width / p.width;
    paints.forEach(item => {
      if ('wash' in item) {
        g.save();
        g.globalCompositeOperation = item.wash.add ? 'lighter' : 'source-over';
        g.globalAlpha = Math.max(0, Math.min(1, item.wash.alpha));
        g.fillStyle = item.wash.colour;
        g.fillRect(0, 0, cv.width, cv.height);
        g.restore();
        return;
      }
      const l = item.layer;
      const o: Mod = item.mod ?? {};
      // Keyframes: each picture as it is at this moment (held at its edges outside its time).
      const c = at(l.clip, Math.max(l.clip.start, Math.min(l.clip.start + l.clip.dur, this.time)));
      const alpha = (c.opacity ?? 1) * fadeAt(c, Math.max(c.start, Math.min(c.start + c.dur, this.time))) * (o.alpha ?? 1);
      if (alpha <= 0) return;
      g.save();
      // A transition's wipe or circle, in the frame's pixels.
      if (o.clipX != null) {
        g.beginPath();
        g.rect(0, 0, o.clipX, cv.height);
        g.clip();
      }
      if (o.clipTop != null) {
        g.beginPath();
        g.rect(0, o.clipTop, cv.width, cv.height - o.clipTop);
        g.clip();
      }
      if (o.clipR != null) {
        g.beginPath();
        g.arc(cv.width / 2, cv.height / 2, Math.max(0.1, o.clipR), 0, Math.PI * 2);
        g.clip();
      }
      if (o.add) g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, alpha);
      g.translate(cv.width / 2 + (c.x ?? 0) * k + (o.dx ?? 0), cv.height / 2 + (c.y ?? 0) * k + (o.dy ?? 0));
      const turn = (c.rotation ?? 0) + (o.rot ?? 0);
      if (turn) g.rotate((turn * Math.PI) / 180);
      const s = (c.scale ?? 1) * (o.k ?? 1);
      g.scale(s, s);
      if (c.flip_h || c.flip_v) g.scale(c.flip_h ? -1 : 1, c.flip_v ? -1 : 1);
      const el = elOf(l);
      if (l.media && el) {
        const w = el instanceof HTMLImageElement ? el.naturalWidth : (el as HTMLVideoElement).videoWidth;
        const h = el instanceof HTMLImageElement ? el.naturalHeight : (el as HTMLVideoElement).videoHeight;
        if (w && h) {
          const fit = Math.min(cv.width / w, cv.height / h);
          const [dw, dh] = [w * fit, h * fit];
          // Cropped: only the part inside the kept edges shows, where it was (as the export pads it back).
          const cr = c.crop;
          if (cr && (cr.left || cr.top || cr.right || cr.bottom)) {
            const [l, t, r, b] = [cr.left ?? 0, cr.top ?? 0, cr.right ?? 0, cr.bottom ?? 0];
            g.beginPath();
            g.rect(-dw / 2 + l * dw, -dh / 2 + t * dh, dw * (1 - l - r), dh * (1 - t - b));
            g.clip();
          }
          g.filter = cssFilter(o.blur ? {...c.adj, blur: (c.adj?.blur ?? 0) + o.blur} : c.adj, k);
          g.drawImage(el as CanvasImageSource, -dw / 2, -dh / 2, dw, dh);
          g.filter = 'none';
          tint(g, c.adj, dw, dh);
        }
      } else if (c.text !== undefined) drawText(g, c, k, this.time - c.start);
      g.restore();
    });
  }
}

/** The colour adjustments a canvas can do itself (as the web editor's filterOf). */
export function cssFilter(a: Adjust | undefined, k = 1): string {
  if (!a) return 'none';
  const f: string[] = [];
  if (a.brightness) f.push(`brightness(${1 + a.brightness / 100})`);
  if (a.contrast) f.push(`contrast(${1 + a.contrast / 100})`);
  if (a.saturation) f.push(`saturate(${1 + a.saturation / 100})`);
  if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
  if (a.blur) f.push(`blur(${a.blur * k}px)`);
  return f.join(' ') || 'none';
}

/** Warmth and darker corners over a picture `w` × `h` centred at the origin (as the web editor draws them). */
function tint(g: CanvasRenderingContext2D, a: Adjust | undefined, w: number, h: number) {
  if (!a) return;
  if (a.temperature) {
    g.globalCompositeOperation = 'soft-light';
    const k = Math.abs(a.temperature) / 100 * 0.7;
    g.fillStyle = a.temperature > 0 ? `rgba(255,140,30,${k})` : `rgba(30,130,255,${k})`;
    g.fillRect(-w / 2, -h / 2, w, h);
    g.globalCompositeOperation = 'source-over';
  }
  if (a.vignette) {
    const gr = g.createRadialGradient(0, 0, Math.min(w, h) * 0.3, 0, 0, Math.hypot(w, h) / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, `rgba(0,0,0,${(a.vignette / 100) * 0.85})`);
    g.fillStyle = gr;
    g.fillRect(-w / 2, -h / 2, w, h);
  }
}

/** The lines a text clip shows (in capitals when it says so). */
export const textLines = (c: Clip) => ((c.upper ? c.text?.toUpperCase() : c.text) || ' ').split('\n');

/** A text clip: lines in the app's font lined up left, centre or right, with a box behind them, an outline
 *  and a soft shadow (as the export's drawtext draws them). */
export function drawText(g: CanvasRenderingContext2D, c: Clip, k: number, lt = 0) {
  const size = (c.size ?? 64) * k;
  const all = textLines(c);
  // A caption lit word by word shows only some words, and lights one (as the export's libass script does).
  const frame = c.caption ? captionFrame(c, all, lt) : null;
  if (frame && !frame.lines.length) return;
  const lines = frame ? frame.lines.map(l => l.words.join(' ')) : all;
  if (frame && frame.pop !== 1) g.scale(frame.pop, frame.pop);
  g.font = `700 ${size}px 'App UI', system-ui, sans-serif`;
  g.textBaseline = 'middle';
  const lh = size * 1.2;
  const block = Math.max(...lines.map(l => g.measureText(l).width));
  const align = c.align ?? 'center';
  g.textAlign = align;
  const x = align === 'left' ? -block / 2 : align === 'right' ? block / 2 : 0;
  if (c.text_box) {
    const pad = Math.round(size * 0.25);
    const h = lines.length * lh;
    g.fillStyle = c.box_color ?? '#000000';
    g.fillRect(-block / 2 - pad, -h / 2 - pad, block + pad * 2, h + pad * 2);
  }
  if (c.shadow !== false) {
    g.shadowColor = 'rgba(0,0,0,.55)';
    g.shadowBlur = size / 8;
  }
  const y = (i: number) => (i - (lines.length - 1) / 2) * lh;
  if (c.stroke) {
    // The export's outline grows outward from the letters; a canvas stroke is centred, so twice as wide.
    g.lineWidth = c.stroke * 2 * k;
    g.lineJoin = 'round';
    g.strokeStyle = c.stroke_color ?? '#000000';
    lines.forEach((line, i) => g.strokeText(line, x, y(i)));
  }
  g.fillStyle = c.color ?? '#ffffff';
  lines.forEach((line, i) => g.fillText(line, x, y(i)));
  // The word being said, drawn again in the highlight colour over just its own place in the line (the line
  // is drawn whole so its letters keep their shaping; right-to-left lines count from the right).
  frame?.lines.forEach((l, i) => {
    if (l.lit < 0) return;
    const line = lines[i]!;
    const full = g.measureText(line).width;
    const before = g.measureText(l.words.slice(0, l.lit).join(' ') + (l.lit ? ' ' : '')).width;
    const word = g.measureText(l.words[l.lit]!).width;
    const left = x - (align === 'left' ? 0 : align === 'right' ? full : full / 2);
    const from = RTL.test(line) ? left + full - before - word : left + before;
    g.save();
    g.beginPath();
    g.rect(from - size * 0.05, y(i) - lh / 2, word + size * 0.1, lh);
    g.clip();
    g.shadowColor = 'transparent';
    g.fillStyle = highlightOf(c);
    g.fillText(line, x, y(i));
    g.restore();
  });
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
