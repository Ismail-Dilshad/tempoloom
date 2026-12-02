// The library's built-in sound effects, made here from oscillators and noise as the web editor makes them
// (edMakeSfx): no files to download and no licences. A sound is rendered offline, written as a WAV and, when
// added, saved by the shell beside the app's data so the export reads it like any other file.

/** The Sound effects groups and their sounds, as the web editor's ED_SFX_GROUPS. */
export const SFX_GROUPS: [string, [string, string][]][] = [
  ['Transitions', [['whoosh', 'Whoosh'], ['swipe', 'Swipe'], ['riser', 'Riser'], ['glitch', 'Glitch'], ['downlift', 'Reverse sweep']]],
  ['Impacts', [['pop', 'Pop'], ['boom', 'Boom'], ['subhit', 'Sub impact'], ['tap', 'Soft tap']]],
  ['Clicks & alerts', [['click', 'Click'], ['shutter', 'Camera'], ['ding', 'Ding'], ['notify', 'Notification'], ['success', 'Success chime']]],
  ['Ambience', [['wind', 'Soft wind'], ['rain', 'Gentle rain']]],
];
export const SFX = SFX_GROUPS.flatMap(([, effects]) => effects);

/** The library file a sound effect becomes (one per effect, made once per project). */
export const sfxName = (kind: string) => `SFX ${SFX.find(([k]) => k === kind)?.[1] ?? kind}.wav`;

const LENGTH: Record<string, number> = {
  whoosh: 0.9, pop: 0.25, click: 0.08, ding: 1.6, riser: 2.5, boom: 1.8, shutter: 0.35, notify: 0.7, swipe: 0.5,
  glitch: 0.6, downlift: 1.2, subhit: 0.75, tap: 0.15, success: 1.3, wind: 6, rain: 6,
};

/** Renders a sound effect (stereo, 48 kHz). */
export function makeSfx(kind: string): Promise<AudioBuffer> {
  const sr = 48000;
  const dur = LENGTH[kind] ?? 1;
  const ac = new OfflineAudioContext(2, Math.round(sr * dur), sr);
  const noise = () => {
    const b = ac.createBuffer(1, Math.round(sr * dur), sr);
    const d = b.getChannelData(0);
    let s = 7;
    for (let i = 0; i < d.length; i++) {
      s = (s * 16807) % 2147483647;
      d[i] = (s / 2147483647) * 2 - 1;
    }
    const n = ac.createBufferSource();
    n.buffer = b;
    return n;
  };
  const env = (g: GainNode, a: number, peak: number, hold: number, rel: number) => {
    g.gain.setValueAtTime(0, 0);
    g.gain.linearRampToValueAtTime(peak, a);
    g.gain.setValueAtTime(peak, a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, a + hold + rel);
  };
  const tone = (type: OscillatorType, f0: number, f1: number, a: number, peak: number, hold: number, rel: number, t0 = 0) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + a + hold + rel);
    env(g, a, peak, hold, rel);
    if (t0) {
      g.gain.cancelScheduledValues(0);
      g.gain.setValueAtTime(0, 0);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + hold + rel);
    }
    o.connect(g).connect(ac.destination);
    o.start(t0);
    o.stop(dur);
  };
  const swept = (f0: number, f1: number, q: number, a: number, peak: number, hold: number, rel: number) => {
    const n = noise();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, 0);
    f.frequency.exponentialRampToValueAtTime(f1, dur * 0.95);
    env(g, a, peak, hold, rel);
    n.connect(f).connect(g).connect(ac.destination);
    n.start();
  };
  if (kind === 'whoosh') swept(300, 3500, 1.2, 0.35, 0.9, 0.05, 0.45);
  else if (kind === 'swipe') swept(1800, 500, 2, 0.06, 0.8, 0.02, 0.35);
  else if (kind === 'pop') tone('sine', 900, 140, 0.003, 0.9, 0.01, 0.2);
  else if (kind === 'click') {
    const n = noise();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'highpass';
    f.frequency.value = 2500;
    env(g, 0.001, 0.9, 0.004, 0.05);
    n.connect(f).connect(g).connect(ac.destination);
    n.start();
  } else if (kind === 'ding') {
    tone('sine', 1320, 0, 0.004, 0.5, 0.02, 1.5);
    tone('sine', 2640, 0, 0.004, 0.18, 0.01, 0.9);
  } else if (kind === 'riser') {
    swept(200, 6000, 3, 2.2, 0.6, 0.05, 0.2);
    tone('sawtooth', 110, 880, 2.2, 0.08, 0.05, 0.2);
  } else if (kind === 'boom') {
    tone('sine', 110, 32, 0.005, 1, 0.05, 1.6);
    swept(400, 60, 0.7, 0.005, 0.6, 0.02, 0.6);
  } else if (kind === 'shutter') {
    const n = noise();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'bandpass';
    f.frequency.value = 3000;
    g.gain.setValueAtTime(0, 0);
    for (const t of [0, 0.12]) {
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    }
    n.connect(f).connect(g).connect(ac.destination);
    n.start();
  } else if (kind === 'notify') {
    tone('sine', 880, 0, 0.005, 0.45, 0.05, 0.25);
    tone('sine', 1320, 0, 0.005, 0.45, 0.05, 0.35, 0.16);
  } else if (kind === 'downlift') swept(4800, 140, 1.2, 0.06, 0.55, 0.05, 1.04);
  else if (kind === 'subhit') tone('sine', 105, 33, 0.006, 0.75, 0.02, 0.69);
  else if (kind === 'tap') tone('triangle', 420, 155, 0.002, 0.45, 0.009, 0.13);
  else if (kind === 'success') [523.25, 659.25, 783.99].forEach((f, i) => tone('sine', f, 0, 0.018, 0.24, 0.03, 0.8, i * 0.11));
  else if (kind === 'wind') {
    swept(320, 200, 0.7, 1.5, 0.33, 2.5, 1.85);
    swept(970, 620, 2, 2, 0.09, 2, 1.8);
  } else if (kind === 'rain') {
    swept(3200, 2800, 0.55, 0.5, 0.27, 5, 0.46);
    swept(1000, 1100, 1, 0.5, 0.15, 5, 0.46);
  } else if (kind === 'glitch') {
    for (let i = 0; i < 8; i++) {
      const t0 = i * 0.07;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'square';
      o.frequency.value = 200 + ((i * 7919) % 1600);
      g.gain.setValueAtTime(0, 0);
      g.gain.setValueAtTime(0.18, t0);
      g.gain.setValueAtTime(0, t0 + 0.04);
      o.connect(g).connect(ac.destination);
      o.start(0);
      o.stop(dur);
    }
  }
  return ac.startRendering();
}

/** The samples as a 16-bit PCM WAV file (the web editor's edWav). */
export function toWav(b: {numberOfChannels: number; length: number; sampleRate: number; getChannelData: (c: number) => Float32Array}): Uint8Array {
  const ch = b.numberOfChannels;
  const n = b.length;
  const bytes = n * ch * 2;
  const d = new DataView(new ArrayBuffer(44 + bytes));
  const s = (o: number, t: string) => {
    for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i));
  };
  s(0, 'RIFF');
  d.setUint32(4, 36 + bytes, true);
  s(8, 'WAVE');
  s(12, 'fmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, ch, true);
  d.setUint32(24, b.sampleRate, true);
  d.setUint32(28, b.sampleRate * ch * 2, true);
  d.setUint16(32, ch * 2, true);
  d.setUint16(34, 16, true);
  s(36, 'data');
  d.setUint32(40, bytes, true);
  const cs = Array.from({length: ch}, (_, k) => b.getChannelData(k));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < ch; k++) {
      const v = Math.max(-1, Math.min(1, cs[k]![i]!));
      d.setInt16(o, v < 0 ? v * 32768 : v * 32767, true);
      o += 2;
    }
  return new Uint8Array(d.buffer);
}

/**
 * The library's sound preview: one sound at a time, at a gentle level; a second press on the same one stops it.
 * `key` names what plays (a file's id or an effect), so its button can show pause.
 */
export class LibrarySound {
  key: string | null = null;
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private request = 0;
  constructor(private changed: (key: string | null) => void) {}

  /** Plays `source` (a URL, or WAV bytes); stops instead when `key` is already playing. */
  async toggle(key: string, source: () => Promise<string | Uint8Array | null>) {
    const same = this.key === key;
    this.stop();
    if (same) return;
    const request = this.request;
    this.key = key;
    this.changed(key);
    try {
      const got = await source();
      if (request !== this.request || got == null) {
        if (request === this.request) this.stop();
        return;
      }
      const src = typeof got === 'string' ? got : (this.url = URL.createObjectURL(new Blob([got as BlobPart], {type: 'audio/wav'})));
      const audio = new Audio(src);
      audio.volume = 0.45;
      audio.onended = () => request === this.request && this.stop();
      this.audio = audio;
      await audio.play();
    } catch {
      // stopped meanwhile (another sound, the tab closed): nothing went wrong
      if (request !== this.request) return;
      this.stop();
      throw new Error('Could not play the sound preview.');
    }
  }

  stop() {
    this.request++;
    this.audio?.pause();
    this.audio = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    if (this.key !== null) {
      this.key = null;
      this.changed(null);
    }
  }
}
