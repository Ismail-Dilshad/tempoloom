// Export in CuteCut's design (ui/cc/export.css): the frame at the playhead as a cover on the left with the
// size, length and the file's rough size under it; the settings on the right (name, the part, preset, then
// resolution, frame rate, bit rate and format two by two); Check timeline, Cancel and Export at the foot.
// FFmpeg makes the file: MP4, WebM, a looping GIF, or the sound alone.
import {useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {Modal} from '@/ui/Modal';
import {ratioOf} from '@/features/player/Player';

const RESOLUTIONS: [number, string][] = [
  [480, '480p'],
  [720, '720p'],
  [1080, '1080p'],
  [1440, '2K'],
  [2160, '4K'],
];
type Quality = 'standard' | 'high' | 'best';
const QUALITIES: [Quality, string][] = [
  ['standard', 'Smaller file'],
  ['high', 'Recommended'],
  ['best', 'Best'],
];
/** The encoder's quality for each choice: x264's as the web editor's MP4 export; VP9 counts higher for the same look. */
export const CRF: Record<Quality, number> = {standard: 23, high: 19, best: 16};
const VP9_CRF: Record<Quality, number> = {standard: 40, high: 33, best: 28};
export type Format = 'mp4' | 'webm' | 'gif' | 'mp3' | 'wav';
const FORMATS: [Format, string][] = [
  ['mp4', 'mp4'],
  ['webm', 'webm'],
  ['gif', 'gif'],
  ['mp3', 'mp3 (sound only)'],
  ['wav', 'wav (sound only)'],
];
const soundOnly = (f: Format) => f === 'mp3' || f === 'wav';
const RATES = [15, 24, 25, 30, 60];

interface Preset {
  id: string;
  label: string;
  set?: {ratio?: string; res?: number; fps?: number; quality?: Quality; format?: Format};
}
const PRESETS: Preset[] = [
  {id: 'custom', label: 'Custom'},
  {id: 'social', label: 'TikTok · Reels · Shorts', set: {ratio: '9:16', res: 1080, fps: 30, quality: 'high'}},
  {id: 'youtube', label: 'YouTube 1080p', set: {ratio: '16:9', res: 1080, fps: 30, quality: 'high'}},
  {id: 'youtube4k', label: 'YouTube 4K', set: {ratio: '16:9', res: 2160, fps: 30, quality: 'best'}},
  {id: 'insta', label: 'Instagram post (4:5)', set: {ratio: '4:5', res: 1080, fps: 30, quality: 'high'}},
  {id: 'square', label: 'Square post (1:1)', set: {ratio: '1:1', res: 1080, fps: 30, quality: 'high'}},
  {id: 'gif', label: 'GIF (loop, no sound)', set: {res: 480, fps: 15, format: 'gif'}},
  {id: 'sound', label: 'Sound only (MP3)', set: {format: 'mp3'}},
];

/** The size an export makes: `res` on the short side, the project's shape, even numbers (H.264 needs them). */
export function exportSize(width: number, height: number, res: number): [number, number] {
  const k = res / Math.min(width, height);
  return [Math.round((width * k) / 2) * 2, Math.round((height * k) / 2) * 2];
}

/** About how big the file will be: a typical bit rate for the format and quality, times the length (as the web's guess). */
export function estimateBytes(width: number, height: number, fps: number, quality: Quality, seconds: number, format: Format = 'mp4'): number {
  if (format === 'wav') return (seconds * 1411e3) / 8;
  if (format === 'mp3') return (seconds * 192e3) / 8;
  const perPixel = format === 'gif' ? 0.5 : {standard: 0.07, high: 0.13, best: 0.2}[quality] * (format === 'webm' ? 0.8 : 1);
  return (width * height * fps * perPixel * seconds) / 8 + (format === 'gif' ? 0 : (seconds * 160e3) / 8);
}

const bytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.max(1, Math.round(b / 1e6))} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const length = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))}s` : `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s`);

export interface ExportChoice {
  name: string;
  width: number;
  height: number;
  fps: number;
  crf: number;
  format: Format;
  /** Only from the in mark to the out mark. */
  range: [number, number] | null;
}

interface Props {
  project: {name: string; width: number; height: number; fps: number};
  duration: number;
  /** The in and out marks, when set: the dialog offers to export only that part. */
  range?: {s: number; e: number} | null;
  /** Start with "In to out" chosen (from the timeline's range menu). */
  onlyRange?: boolean;
  /** The preview, copied as the cover. */
  preview: () => HTMLCanvasElement | null;
  onClose: () => void;
  onExport: (choice: ExportChoice) => void;
  /** Check timeline (the whole video, or the marked part when that is chosen), closing the dialog. */
  onCheck?: (range: boolean) => void;
}

export function ExportDialog({project, duration: whole, range, onlyRange, preview, onClose, onExport, onCheck}: Props) {
  const [part, setPart] = useState<'all' | 'range'>(range && onlyRange ? 'range' : 'all');
  const cut = part === 'range' && range ? range : null;
  const duration = cut ? cut.e - cut.s : whole;
  const [name, setName] = useState(project.name);
  const [preset, setPreset] = useState('custom');
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState(project.fps);
  const [quality, setQuality] = useState<Quality>('high');
  const [format, setFormat] = useState<Format>('mp4');
  const sound = soundOnly(format);
  const gif = format === 'gif';
  const cover = useRef<HTMLCanvasElement>(null);
  const rates = RATES.includes(project.fps) ? RATES : [...RATES, project.fps].sort((a, b) => a - b);
  // A GIF stays small: at most 480 on the short side and 15 frames a second (as the web editor).
  const [w, h] = exportSize(project.width, project.height, gif ? Math.min(res, 480) : res);
  const rate = gif ? Math.min(fps, 15) : fps;
  const ratio = ratioOf(project.width, project.height);
  const wanted = PRESETS.find(p => p.id === preset)?.set?.ratio;

  useEffect(() => {
    const from = preview();
    const to = cover.current;
    if (!from?.width || !to) return;
    to.width = from.width;
    to.height = from.height;
    try {
      to.getContext('2d')?.drawImage(from, 0, 0);
    } catch {
      // a blank cover is fine
    }
  }, [preview]);

  const custom = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPreset('custom');
  };
  const choosePreset = (id: string) => {
    setPreset(id);
    const set = PRESETS.find(p => p.id === id)?.set;
    if (!set) return;
    if (set.res) setRes(set.res);
    if (set.fps) setFps(set.fps);
    if (set.quality) setQuality(set.quality);
    setFormat(set.format ?? 'mp4');
  };

  const select = <T extends string | number>(label: string, value: T, options: [T, string][], set: (v: T) => void, hidden = false, num = false) => (
    <label className="cc-x-field" hidden={hidden}>
      <span>{label}</span>
      <span className="cc-x-select">
        <select aria-label={label} value={value} onChange={e => set((num ? Number(e.target.value) : e.target.value) as T)}>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </span>
    </label>
  );

  return (
    <Modal label="Export" wide onClose={onClose}>
      <form
        className="cc cc-export-dlg"
        onSubmit={e => {
          e.preventDefault();
          onExport({name: name.trim() || project.name, width: w, height: h, fps: rate, crf: format === 'webm' ? VP9_CRF[quality] : CRF[quality], format, range: cut ? [cut.s, cut.e] : null});
        }}
      >
        <header className="cc-x-head">
          <h2 className="cc-title">Export</h2>
          <button type="button" className="cc-btn icon sm ghost" aria-label="Close dialog" data-tooltip="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="cc-x-body">
          <div className="cc-x-side">
            <div className="cc-x-cover" style={{aspectRatio: `${project.width} / ${project.height}`}}>
              <canvas ref={cover} role="img" aria-label="Cover: the frame at the playhead" />
            </div>
            <dl className="cc-x-facts">
              <div hidden={sound}>
                <dt>Size</dt>
                <dd>
                  {w} × {h}
                </dd>
              </div>
              <div>
                <dt>Length</dt>
                <dd>{length(duration)}</dd>
              </div>
              <div>
                <dt>File</dt>
                <dd>about {bytes(estimateBytes(w, h, rate, quality, duration, format))}</dd>
              </div>
            </dl>
          </div>
          <div className="cc-x-settings">
            <label className="cc-x-field">
              <span>Name</span>
              <span className="cc-x-input">
                <input value={name} maxLength={80} dir="auto" onChange={e => setName(e.target.value)} />
              </span>
            </label>
            {range &&
              select(
                'Export part',
                part,
                [
                  ['all', 'Whole video'],
                  ['range', `In to out (${length(range.e - range.s)})`],
                ],
                v => setPart(v as 'all' | 'range'),
              )}
            {select(
              'Preset',
              preset,
              PRESETS.map(p => [p.id, p.label] as [string, string]),
              choosePreset,
            )}
            <div className="cc-x-pair">
              {select('Resolution', res, RESOLUTIONS, custom(setRes), sound, true)}
              {select('Frame rate', fps, rates.map(r => [r, `${r} fps`] as [number, string]), custom(setFps), sound, true)}
              {select('Bit rate', quality, QUALITIES, custom(setQuality), sound || gif)}
              {select('Format', format, FORMATS, custom(setFormat))}
            </div>
            {wanted && wanted !== ratio && (
              <p className="cc-x-note warn">
                This preset is {wanted}; your video is {ratio ?? `${project.width}×${project.height}`}. Change it from the player's Ratio
                button, or export anyway.
              </p>
            )}
            <p className="cc-x-note">
              {sound
                ? 'Sound only: the same mix you hear, with volumes and fades.'
                : gif
                  ? 'Loops, no sound; at most 15 fps and 480p to keep it small.'
                  : 'FFmpeg draws every frame exactly; long or 4K videos take a while.'}
            </p>
          </div>
        </div>
        <footer className="cc-x-foot">
          {onCheck && (
            <button type="button" className="cc-btn ghost" data-preflight="" onClick={() => onCheck(!!cut)}>
              <Icon name="search" />
              <span>Check timeline</span>
            </button>
          )}
          <span className="cc-x-gap" />
          <button type="button" className="cc-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="cc-btn primary" type="submit">
            <Icon name="upload" />
            <span>Export</span>
          </button>
        </footer>
      </form>
    </Modal>
  );
}
