// Minimize, the size button and Close at the right end of the top bar, drawn like the system's own caption
// buttons (Windows' caption-button icon font, size and colours). The window opens full screen; the size button
// switches it to one fixed, big window size and back (it never resizes by hand). Not shown on macOS, which keeps
// its native traffic lights.
import {useCallback, useEffect, useState} from 'react';
import {nativeWindowButtons, windowControls} from '@/lib/ipc';

const MINIMIZE = '\uE921';
const FULL = '\uE922';
const WINDOWED = '\uE923';
const CLOSE = '\uE8BB';

/** Whether the window is full screen, and the switch. */
export function useFullScreen() {
  const [full, setFull] = useState(true);
  useEffect(() => {
    void windowControls.isFullscreen().then(setFull);
  }, []);
  const toggle = useCallback(async () => {
    const next = !(await windowControls.isFullscreen());
    await windowControls.setFullscreen(next);
    setFull(next);
  }, []);
  return {full, toggle};
}

export function WindowControls({full, toggle}: {full: boolean; toggle: () => Promise<void>}) {
  if (nativeWindowButtons) return null;
  return (
    <div className="win-controls" role="group" aria-label="Window">
      <button type="button" className="win-btn" aria-label="Minimize" onClick={() => void windowControls.minimize()}>
        {MINIMIZE}
      </button>
      <button type="button" className="win-btn" aria-label={full ? 'Restore down' : 'Full screen'} onClick={() => void toggle()}>
        {full ? WINDOWED : FULL}
      </button>
      <button type="button" className="win-btn win-close" aria-label="Close" onClick={() => void windowControls.close()}>
        {CLOSE}
      </button>
    </div>
  );
}
