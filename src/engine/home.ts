// The app's home: what the brain holds, what is waiting, and what happened lately.
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from './config-root.js';
import {agentNow} from './studio-live.js';
import {platforms,PLATFORMS} from './safe-areas.js';
const appVersion=()=>{try{return String(JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8')).version);}catch{return '10.5.0';}};
const appUpdates=()=>[
 {version:'10.5.0',title:'Desktop-Grade Studio Redesign',items:['Pro NLE workspace layout inspired by DaVinci Resolve & Premiere Pro','Calibrated zinc/slate pro surfaces with 1px borders','Contextual Inspector adapting to selection','Single-lane consolidated captions and word-timing markers','Mobile phone bezel framing with TikTok & Reels safe area overlay guides','SMPTE timecode readout and audio peak meters']},
 {version:'10.4.0',title:'Multilingual Caption Hardening',items:['Full Kurdish Sorani & Kurmanji script alignment','Learned vocabulary fixes and punctuation support']}
];

export function home(){
 return {mascot:agentNow(),version:appVersion(),updates:appUpdates(),
  safe:{chosen:platforms(),platforms:Object.fromEntries(Object.entries(PLATFORMS).map(([id,p])=>[id,{label:p.label,top:p.top/1920,bottom:p.bottom/1920,left:p.left/1080,right:p.right/1080}]))}};
}
