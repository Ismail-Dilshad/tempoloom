// Captions: text clips made from a subtitle file or from speech, each with its look and its words' times (as the
// web editor's editor-captions.js). They sit on a text track named Captions, low in the frame. A look is text
// styling (outline, shadow, box, capitals); the word-timed looks also light up each word as it is said.
import {newId} from '@/features/timeline/actions';
import type {Clip, Project, Track, Word} from '@/types/project';

/** The caption looks (the web's ED_CAPS): id and name. */
export const CAPTION_LOOKS: [string, string][] = [
  ['clean', 'Clean'],
  ['karaoke', 'Karaoke'],
  ['word', 'Word by word'],
  ['build', 'Build up'],
  ['boxed', 'Boxed'],
  ['documentary', 'Documentary'],
  ['interview', 'Interview'],
  ['highlight', 'Spotlight'],
];

/** A caption from a subtitle file or from speech: when it is shown (seconds), its text, and its words if timed. */
export interface Cue {
  s: number;
  e: number;
  text: string;
  words?: Word[];
}

/** Whether a clip is a caption. */
export const isCaption = (c: Clip) => c.caption !== undefined && c.text !== undefined;

/** The words of a text (split at spaces and line breaks). */
export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** Words spread evenly over `dur` seconds (a subtitle file gives a line's times, not its words'). */
export function spread(words: string[], dur: number): Word[] {
  const d = dur / Math.max(1, words.length);
  return words.map((t, i) => ({t, s: round(i * d), e: round((i + 1) * d)}));
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Words as lines of at most `max` letters (a word longer than that gets a line of its own). */
export function wrap(words: string[], max = 42): string {
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && line.length + 1 + w.length > max) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

// ---------- subtitle files ----------

const time = (v: string) => {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(v.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
};

/** The cues of an SRT or WebVTT file, in order: their times and text (tags such as <i> and {\an8} taken out). */
export function parseSubtitles(src: string): Cue[] {
  const out: Cue[] = [];
  const blocks = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.trim() !== '');
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split('-->');
    const s = time(a ?? '');
    const e = time((b ?? '').trim().split(/\s+/)[0] ?? '');
    if (s === null || e === null || e <= s) continue;
    const text = lines
      .slice(at + 1)
      .map(l => l.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim())
      .filter(Boolean)
      .join('\n');
    if (text) out.push({s, e, text});
  }
  return out.sort((x, y) => x.s - y.s);
}

const stamp = (v: number) => {
  const ms = Math.max(0, Math.round(v * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** The project's captions as an SRT file, in time order. */
export function toSrt(p: Project): string {
  return p.clips
    .filter(isCaption)
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.start + c.dur)}\n${(c.upper ? c.text!.toUpperCase() : c.text!).trim()}\n`)
    .join('\n');
}

// ---------- looks ----------

/** A caption's text fields for a look (the web's capLook), for a frame `height` pixels tall. */
export function lookFields(look: string, height: number): Partial<Clip> {
  const size = Math.round((44 * height) / 720);
  const base: Partial<Clip> = {size, color: '#ffffff', stroke: 3, stroke_color: '#000000', shadow: true, text_box: false, box_color: undefined, upper: false};
  const looks: Record<string, Partial<Clip>> = {
    word: {upper: true, size: Math.round((56 * height) / 720)},
    boxed: {text_box: true, box_color: '#000000', stroke: 0, shadow: false},
    documentary: {stroke: 2},
    interview: {text_box: true, box_color: '#19233a', stroke: 0, shadow: false},
  };
  return {...base, ...(looks[look] ?? {})};
}

/** A caption with another look (its words, language and highlight kept). */
export function withLook(c: Clip, look: string, height: number): Clip {
  const next: Clip = {...c, ...lookFields(look, height), caption: {...c.caption, look}};
  if (next.box_color === undefined) delete next.box_color;
  return next;
}

/** The look most captions in the project have (Clean when there are none). */
export function projectLook(p: Project): string {
  const count = new Map<string, number>();
  for (const c of p.clips) if (isCaption(c)) count.set(c.caption!.look, (count.get(c.caption!.look) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'clean';
}

/** Every caption on an unlocked track in one look: the project and how many changed. */
export function lookAll(p: Project, look: string): {project: Project; count: number} {
  let count = 0;
  const locked = new Set(p.tracks.filter(t => t.locked).map(t => t.id));
  const clips = p.clips.map(c => {
    if (!isCaption(c) || locked.has(c.track) || c.caption!.look === look) return c;
    count++;
    return withLook(c, look, p.height);
  });
  return {project: {...p, clips}, count};
}

// ---------- placing captions ----------

/** Captions added to the project, one clip a cue, on a text track named Captions (a new one when the cues would
 *  overlap what is there); with `replace`, the captions on unlocked tracks go first. One edit, one undo. */
export function addCaptions(
  p: Project,
  cues: Cue[],
  o: {look: string; lang?: string; replace?: boolean},
): {project: Project; count: number} {
  const locked = new Set(p.tracks.filter(t => t.locked).map(t => t.id));
  let clips = o.replace ? p.clips.filter(c => !isCaption(c) || locked.has(c.track)) : [...p.clips];
  let tracks = [...p.tracks];
  // Each cue ends where the next begins at the latest (a subtitle file's cues may overlap).
  const list = cues
    .filter(q => q.e > q.s && q.text.trim())
    .sort((a, b) => a.s - b.s)
    .map((q, i, all) => ({...q, e: Math.min(q.e, all[i + 1]?.s ?? q.e)}))
    .filter(q => q.e - q.s >= 0.05);
  if (!list.length) return {project: p, count: 0};
  const free = (t: Track) =>
    t.kind === 'text' && !t.locked && t.name === 'Captions' && !clips.some(c => c.track === t.id && list.some(q => q.s < c.start + c.dur && q.e > c.start));
  let track = tracks.find(free);
  if (!track) {
    track = {id: newId(), kind: 'text', name: 'Captions'};
    tracks = [track, ...tracks];
  }
  const fields = lookFields(o.look, p.height);
  const y = Math.round(0.36 * p.height);
  for (const q of list) {
    const dur = round(q.e - q.s);
    const said = q.words?.length ? q.words : spread(wordsOf(q.text), dur);
    const clip: Clip = {
      id: newId(),
      track: track.id,
      start: round(q.s),
      dur,
      text: wrap(said.map(w => w.t)),
      y,
      ...fields,
      caption: {look: o.look, words: said, ...(o.lang && o.lang !== 'auto' ? {lang: o.lang} : {})},
    };
    if (clip.box_color === undefined) delete clip.box_color;
    clips = [...clips, clip];
  }
  return {project: {...p, tracks, clips}, count: list.length};
}

// ---------- keeping word times right ----------

/** A caption's new text: its words keep their times when there are as many, or share its length evenly. */
export function retext(c: Clip, text: string): Clip {
  if (!isCaption(c)) return {...c, text};
  const words = wordsOf(text);
  const old = c.caption!.words ?? [];
  const timed = words.length === old.length ? words.map((t, i) => ({...old[i]!, t})) : spread(words, c.dur);
  return {...c, text, caption: {...c.caption!, words: timed}};
}

/** A caption split `at` seconds into it: the words said before and after, the second part's timed from its own
 *  start. A part with no words of its own keeps the whole text and every word (timed from its start, as a trim
 *  keeps them), so its text and times still agree. */
export function splitWords(c: Clip, at: number): [Clip, Clip] {
  const words = c.caption?.words ?? [];
  const shifted = words.map(w => ({...w, s: round(w.s - at), e: round(w.e - at)}));
  const before = words.filter(w => w.s < at).map(w => ({...w, e: Math.min(w.e, at)}));
  const after = shifted.filter(w => w.s >= 0);
  const part = (ws: Word[], all: Word[]): Partial<Clip> =>
    ws.length ? {text: wrap(ws.map(w => w.t)), caption: {...c.caption!, words: ws}} : {caption: {...c.caption!, words: all}};
  return [{...c, ...part(before, words)}, {...c, ...part(after, shifted)}];
}

/** A caption whose start moved later by `by` seconds (trimmed): its words timed from the new start (the ones now
 *  before it are kept, as the engine keeps them, so undo and a trim back bring them back). */
export function shiftWords(c: Clip, by: number): Clip {
  if (!isCaption(c) || !by) return c;
  const words = (c.caption!.words ?? []).map(w => ({...w, s: round(w.s - by), e: round(w.e - by)}));
  return {...c, caption: {...c.caption!, words}};
}

// ---------- drawing word by word ----------

/** The looks drawn word by word as they are said. */
export const WORD_TIMED = new Set(['karaoke', 'word', 'build', 'highlight']);

/** The highlight colour of a caption (its own, else its look's, as the web editor's). */
export const highlightOf = (c: Clip) => c.caption?.hl ?? (c.caption?.look === 'highlight' ? '#78efbc' : '#ffd400');

/** What a word-timed caption shows `lt` seconds into it, as the export's script does: its lines of words (from
 *  its text, timed by its words by index), which word is lit (-1: none, by index in its line), and how far a
 *  popping word has grown (1: settled). Null for a phrase look or words that do not match the text. */
export function captionFrame(c: Clip, lines: string[], lt: number): {lines: {words: string[]; lit: number}[]; pop: number} | null {
  const look = c.caption?.look ?? '';
  const words = c.caption?.words ?? [];
  if (!WORD_TIMED.has(look)) return null;
  const rows = lines.map(wordsOf).filter(r => r.length);
  if (!words.length || rows.reduce((n, r) => n + r.length, 0) !== words.length) return null;
  const cur = words.findIndex(w => w.s <= lt && lt < w.e);
  let last = -1;
  words.forEach((w, i) => w.s <= lt && (last = i));
  if (look === 'word') {
    const i = cur >= 0 ? cur : Math.max(0, last);
    const pop = cur >= 0 ? 1 + 0.18 * (1 - Math.min(1, (lt - words[i]!.s) / 0.12)) : 1;
    return {lines: [{words: [rows.flat()[i]!], lit: -1}], pop};
  }
  const upto = look === 'build' ? last : Infinity;
  const out: {words: string[]; lit: number}[] = [];
  let i = 0;
  for (const r of rows) {
    const shown = r.filter((_, j) => i + j <= upto);
    const lit = cur >= i && cur < i + shown.length ? cur - i : -1;
    if (shown.length) out.push({words: shown, lit});
    i += r.length;
  }
  return {lines: out, pop: 1};
}

// ---------- captions from speech ----------

/** The clips whose sound is heard, with their media: video and sound on tracks that are not muted. */
export function soundSources(p: Project): {clip: Clip; media: string}[] {
  const muted = new Set(p.tracks.filter(t => t.muted || t.kind === 'text').map(t => t.id));
  return p.clips.flatMap(c => {
    const m = c.media ? p.media.find(x => x.id === c.media) : undefined;
    const heard = m && (m.kind === 'audio' || (m.kind === 'video' && m.has_audio !== false));
    return heard && !c.muted && !muted.has(c.track) ? [{clip: c, media: m.id}] : [];
  });
}

/** Caption lines from the words heard in each media file (timed in the file): each clip's words on the
 *  timeline, a line ending at a pause, after about 3 seconds, at the end of a sentence or when it is long (as
 *  the web editor's). Speech models write no capitals, so each line starts with one. */
export function speechCues(p: Project, heard: Record<string, Word[]>, lang?: string): Cue[] {
  const cues: Cue[] = [];
  for (const {clip: c, media} of soundSources(p)) {
    const speed = c.speed ?? 1;
    const from = c.source_in ?? 0;
    const to = from + c.dur * speed + 0.05;
    const at = (v: number) => round(c.start + (v - from) / speed);
    const words = (heard[media] ?? []).filter(w => w.s >= from && w.e <= to && w.t.trim()).map(w => ({t: w.t.trim(), s: at(w.s), e: at(Math.min(w.e, to))}));
    let line: Word[] = [];
    const close = () => {
      if (!line.length) return;
      const s = line[0]!.s;
      const first = line[0]!.t;
      line[0] = {...line[0]!, t: first.charAt(0).toLocaleUpperCase(lang && lang !== 'auto' ? lang : undefined) + first.slice(1)};
      cues.push({s, e: line.at(-1)!.e, text: line.map(w => w.t).join(' '), words: line.map(w => ({...w, s: round(w.s - s), e: round(w.e - s)}))});
      line = [];
    };
    for (const w of words) {
      const last = line.at(-1);
      const text = line.map(x => x.t).join(' ');
      if (last && (w.s - last.e > 0.6 || last.e - line[0]!.s > 3.2 || /\p{Sentence_Terminal}$/u.test(last.t) || text.length + 1 + w.t.length > 42)) close();
      line.push(w);
    }
    close();
  }
  return cues;
}
