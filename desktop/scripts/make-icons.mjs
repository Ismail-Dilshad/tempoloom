#!/usr/bin/env node
// Makes CuteCut's desktop icons and installer pictures from the brand pack (desktop/brand/).
// Run from desktop/: node scripts/make-icons.mjs   (needs the Tauri CLI, through pnpm, and FFmpeg on the PATH)
//
// One picture does not suit every size, so each size gets the source drawn for it:
//   16-24 px   brand/app/icon-small.svg    the mark alone, simplified (title bar, lists, small taskbar)
//   32-48 px   brand/app/icon-medium.svg   the tile without its rim, a bigger mark (desktop, Start menu)
//   64+ px     brand/app-icon-dark.svg     the brand pack's icon (large views, Linux, Windows Store tiles)
//   macOS      brand/app/icon-mac.svg      Apple's grid: an 824 px tile with a shadow in 1024 (icon.icns)
// The Windows icon.ico holds all of them (16, 20, 24, 32, 40, 48, 64, 128, 256). The installers get their
// pictures too: NSIS's sidebar and header, and the MSI's dialog and banner (BMP files, as Windows wants).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(desktop, 'apps/desktop');
const brand = path.join(desktop, 'brand');
const icons = path.join(app, 'src-tauri/icons');
const installer = path.join(icons, 'installer');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cutecut-icons-'));
const shell = process.platform === 'win32';

/** Renders an SVG to PNGs with the Tauri CLI: the default set into `out`, or only these sizes. */
function render(svg, out, sizes) {
  const args = ['tauri', 'icon', svg, '-o', out, ...(sizes ? ['-p', sizes.join(',')] : [])];
  // On Windows pnpm is a .cmd, run through the shell: quote each argument (the paths may have spaces).
  execFileSync('pnpm', shell ? args.map(a => `"${a}"`) : args, {cwd: app, stdio: 'ignore', shell});
}

/** A Windows .ico holding PNG pictures (Windows Vista and later read them at every size). */
export function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({size, data}, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); // colour planes
    head.writeUInt16LE(32, e + 6); // bits per pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map(p => p.data)]);
}

function main() {
  // 1. The full set (Linux PNGs, Windows Store tiles) from the brand pack's icon.
  render(path.join(brand, 'app-icon-dark.svg'), icons);
  for (const dir of ['android', 'ios']) fs.rmSync(path.join(icons, dir), {recursive: true, force: true}); // not a phone app

  // 2. Each size from its own source.
  const small = path.join(tmp, 'small');
  const medium = path.join(tmp, 'medium');
  const large = path.join(tmp, 'large');
  const mac = path.join(tmp, 'mac');
  render(path.join(brand, 'app/icon-small.svg'), small, [16, 20, 24, 64, 96]);
  render(path.join(brand, 'app/icon-medium.svg'), medium, [32, 40, 48]);
  render(path.join(brand, 'app-icon-dark.svg'), large, [64, 128, 256]);
  render(path.join(brand, 'app/icon-mac.svg'), mac);
  const png = (dir, s) => fs.readFileSync(path.join(dir, `${s}x${s}.png`));

  // 3. Windows: one .ico with every size; the 32 px PNG is the medium one too.
  const sizes = [
    [small, 16],
    [small, 20],
    [small, 24],
    [medium, 32],
    [medium, 40],
    [medium, 48],
    [large, 64],
    [large, 128],
    [large, 256],
  ];
  fs.writeFileSync(path.join(icons, 'icon.ico'), ico(sizes.map(([dir, size]) => ({size, data: png(dir, size)}))));
  fs.copyFileSync(path.join(medium, '32x32.png'), path.join(icons, '32x32.png'));

  // 4. macOS: the .icns from Apple's grid.
  fs.copyFileSync(path.join(mac, 'icon.icns'), path.join(icons, 'icon.icns'));

  // 5. The installers' pictures, drawn with FFmpeg: the mark, the name in the app's font, the brand's colours.
  fs.mkdirSync(installer, {recursive: true});
  fs.copyFileSync(path.join(app, 'src-tauri/fonts/Inter-Bold.ttf'), path.join(tmp, 'font.ttf'));
  fs.copyFileSync(path.join(small, '96x96.png'), path.join(tmp, 'mark96.png'));
  fs.copyFileSync(path.join(small, '64x64.png'), path.join(tmp, 'mark64.png'));
  fs.copyFileSync(path.join(small, '24x24.png'), path.join(tmp, 'mark24.png'));
  const ff = (w, h, bg, graph, inputs, out) =>
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${bg}:s=${w}x${h}:d=1`, ...inputs.flatMap(i => ['-i', i]), '-filter_complex', graph, '-frames:v', '1', '-pix_fmt', 'bgr24', out],
      {cwd: tmp},
    );
  const name = (x, y, size, colour) => `drawtext=fontfile=font.ttf:text=CuteCut:fontsize=${size}:fontcolor=${colour}:x=${x}:y=${y}`;
  const tag = (x, y) => `drawtext=fontfile=font.ttf:text=VIDEO EDITOR:fontsize=10:fontcolor=0xb993ff:x=${x}:y=${y}`;
  // NSIS: the welcome page's sidebar (164 x 314) and the pages' header (150 x 57)
  ff(164, 314, '0x0b0b12', `[0][1]overlay=34:78,${name('(w-text_w)/2', 196, 24, 'white')},${tag('(w-text_w)/2', 230)}`, ['mark96.png'], path.join(installer, 'nsis-sidebar.bmp'));
  ff(150, 57, 'white', `[0][1]overlay=8:16,${name(38, 19, 16, '0x0b0b12')}`, ['mark24.png'], path.join(installer, 'nsis-header.bmp'));
  // MSI (WiX): the welcome dialog (493 x 312, its text goes on the white part) and the pages' banner (493 x 58)
  ff(
    493,
    312,
    'white',
    `color=c=0x0b0b12:s=164x312:d=1[side];[0][side]overlay=0:0[a];[a][1]overlay=50:90,${name('(164-text_w)/2', 176, 22, 'white')},${tag('(164-text_w)/2', 208)}`,
    ['mark64.png'],
    path.join(installer, 'msi-dialog.bmp'),
  );
  ff(493, 58, 'white', `[0][1]overlay=455:17`, ['mark24.png'], path.join(installer, 'msi-banner.bmp'));

  fs.rmSync(tmp, {recursive: true, force: true});
  console.log('Made the icons in apps/desktop/src-tauri/icons and the installer pictures in icons/installer');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
