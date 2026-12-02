#!/usr/bin/env node
// Copies the web editor's stylesheets (../src/teach/ui) into the desktop app, so both look the same.
// Run from desktop/ after the web editor's design changes: node scripts/sync-web-design.mjs
// It adapts three things: font URLs (served from apps/desktop/public/fonts), the UI font's family name,
// and body-level selectors (React mounts the app inside #root).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.resolve(desktop, '../src/teach/ui');
const to = path.join(desktop, 'apps/desktop/src/ui/web');
const FILES = ['tokens', 'app', 'shell', 'components', 'editor-studio'];
const FONTS = {'/font-ui.ttf': 'Inter', '/font-ui-ar.ttf': 'NotoSansArabic', '/font.ttf': 'Fredoka', '/font-ar.ttf': 'Vazirmatn'};

export function adapt(name, css) {
  let out = css.replace(/\r\n/g, '\n');
  for (const [url, font] of Object.entries(FONTS)) out = out.replaceAll(`url(${url})`, `url(/fonts/${font}-Variable.ttf)`);
  out = out.replaceAll("'Tempoloom UI'", "'App UI'").replace('/* Tempoloom design tokens', '/* Design tokens');
  out = out.replaceAll('body:has(> .shell', 'body:has(> #root > .shell');
  return `/* Copied from src/teach/ui/${name}.css (the web editor) by scripts/sync-web-design.mjs. Edit the web file and re-run it. */\n${out}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(to, {recursive: true});
  for (const name of FILES) {
    const css = adapt(name, fs.readFileSync(path.join(from, `${name}.css`), 'utf8'));
    fs.writeFileSync(path.join(to, `${name}.css`), css);
    console.log(`Updated apps/desktop/src/ui/web/${name}.css`);
  }
}
