// The status bar: whether the engine is connected, the project's format, and what the AI is doing.
import {useEffect, useState} from 'react';
import {appInfo, type AppInfo} from '@/lib/ipc';
import './StatusBar.css';

export function StatusBar({fps, clips}: {fps: number; clips: number}) {
  const [info, setInfo] = useState<AppInfo | null | undefined>(undefined);
  useEffect(() => {
    appInfo().then(setInfo, () => setInfo(null));
  }, []);
  const engine = info === undefined ? 'Connecting…' : info ? `Engine ${info.version} · ${info.editorTools} editor tools` : 'Design preview (no engine)';
  return (
    <footer className="statusbar">
      <span className={`dot ${info ? 'on' : ''}`} aria-hidden="true" />
      <span>{engine}</span>
      <span className="sep" />
      <span>{clips} clips</span>
      <span>{fps} fps</span>
      <span className="spacer" />
      <span>AI idle</span>
    </footer>
  );
}
