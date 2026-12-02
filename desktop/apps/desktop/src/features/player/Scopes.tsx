// Scopes over the picture, as the web editor's drawScopes: a brightness waveform, a vectorscope (colour and
// saturation, with the skin tone line) and an RGB histogram of the frame in the player, redrawn as it changes.
import {useEffect, useRef} from 'react';
import type {Playback} from './playback';

/** The three scopes of an RGBA frame 256 × 144: counts for the waveform (256 × 128), vectorscope (128 × 128)
 *  and the red, green and blue histograms (256 each). */
export function measure(d: Uint8ClampedArray) {
  const wave = new Float32Array(256 * 128);
  const vector = new Float32Array(128 * 128);
  const [hr, hg, hb] = [new Float32Array(256), new Float32Array(256), new Float32Array(256)];
  for (let y = 0; y < 144; y++)
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      wave[(127 - Math.round(luma / 2)) * 256 + x]!++;
      const cb = -0.1146 * r - 0.3854 * g + 0.5 * b;
      const cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
      vector[Math.round(64 - cr / 2.2) * 128 + Math.round(64 + cb / 2.2)]!++;
      hr[r]!++;
      hg[g]!++;
      hb[b]!++;
    }
  return {wave, vector, hist: [hr, hg, hb] as const};
}

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, counts: Float32Array, col: [number, number, number]) {
  const im = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = Math.min(255, counts[i]! * 60);
    im.data[i * 4] = (col[0] * v) / 255;
    im.data[i * 4 + 1] = (col[1] * v) / 255;
    im.data[i * 4 + 2] = (col[2] * v) / 255;
    im.data[i * 4 + 3] = v ? 255 : 0;
  }
  ctx.clearRect(0, 0, w, h);
  ctx.putImageData(im, 0, 0);
}

export function Scopes({playback}: {playback: Playback}) {
  const wave = useRef<HTMLCanvasElement>(null);
  const vector = useRef<HTMLCanvasElement>(null);
  const hist = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const small = document.createElement('canvas');
    small.width = 256;
    small.height = 144;
    let queued = 0;
    const draw = () => {
      queued = 0;
      const from = document.querySelector<HTMLCanvasElement>('.ed-preview-canvas');
      const sg = small.getContext('2d', {willReadFrequently: true});
      const [wv, vc, hs] = [wave.current?.getContext('2d'), vector.current?.getContext('2d'), hist.current?.getContext('2d')];
      if (!from || !sg || !wv || !vc || !hs) return;
      sg.drawImage(from, 0, 0, 256, 144);
      const m = measure(sg.getImageData(0, 0, 256, 144).data);
      paint(wv, 256, 128, m.wave, [120, 255, 160]);
      wv.strokeStyle = 'rgba(255,255,255,.18)';
      for (const l of [0, 0.25, 0.5, 0.75, 1]) {
        wv.beginPath();
        wv.moveTo(0, 127 - l * 127);
        wv.lineTo(256, 127 - l * 127);
        wv.stroke();
      }
      paint(vc, 128, 128, m.vector, [255, 255, 255]);
      vc.strokeStyle = 'rgba(255,255,255,.25)';
      vc.beginPath();
      vc.arc(64, 64, 58, 0, Math.PI * 2);
      vc.moveTo(64, 6);
      vc.lineTo(64, 122);
      vc.moveTo(6, 64);
      vc.lineTo(122, 64);
      vc.stroke();
      // the skin tone line (about 123° in this view)
      vc.strokeStyle = 'rgba(255,180,120,.5)';
      vc.beginPath();
      vc.moveTo(64, 64);
      vc.lineTo(64 - 56 * Math.cos(0.95), 64 - 56 * Math.sin(0.95));
      vc.stroke();
      hs.clearRect(0, 0, 256, 128);
      const max = Math.max(1, ...m.hist[0], ...m.hist[1], ...m.hist[2]);
      hs.globalCompositeOperation = 'lighter';
      m.hist.forEach((counts, k) => {
        hs.fillStyle = ['rgba(255,60,60,.8)', 'rgba(60,255,90,.8)', 'rgba(70,120,255,.8)'][k]!;
        hs.beginPath();
        hs.moveTo(0, 128);
        for (let i = 0; i < 256; i++) hs.lineTo(i, 128 - Math.sqrt(counts[i]! / max) * 126);
        hs.lineTo(255, 128);
        hs.fill();
      });
      hs.globalCompositeOperation = 'source-over';
    };
    // At most once a frame, after the player has drawn.
    const later = () => {
      if (!queued) queued = requestAnimationFrame(draw);
    };
    later();
    const stop = playback.subscribe(later);
    return () => {
      stop();
      cancelAnimationFrame(queued);
    };
  }, [playback]);

  return (
    <div className="ed-scopes" data-scopes-view="">
      <canvas ref={wave} data-scope="wave" width={256} height={128} title="Waveform: brightness across the picture" />
      <canvas ref={vector} data-scope="vector" width={128} height={128} title="Vectorscope: colour and saturation" />
      <canvas ref={hist} data-scope="hist" width={256} height={128} title="Histogram: red, green, blue levels" />
    </div>
  );
}
