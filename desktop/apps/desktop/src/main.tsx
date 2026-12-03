import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '@/app/App';
// The web editor's stylesheets, in the order its index.html loads them.
import '@/ui/web/tokens.css';
import '@/ui/web/app.css';
import '@/ui/web/shell.css';
import '@/ui/web/components.css';
import '@/ui/web/editor-studio.css';
// Desktop-only additions (the title bar and window buttons).
import '@/ui/desktop.css';
import '@/ui/brand.css';
import '@/ui/cc/base.css';
import '@/ui/cc/library.css';
import '@/ui/cc/player.css';
import '@/ui/cc/props.css';
import '@/ui/cc/timeline.css';
import '@/ui/cc/topbar.css';
import '@/ui/cc/assistant.css';
import '@/ui/cc/export.css';
import '@/ui/cc/settings.css';
import '@/ui/cc/menus.css';
import '@/ui/cc/sheet.css';
import '@/ui/cc/cursors.css';
import '@/ui/cc/inputs.css';
import '@/ui/cc/colour.css';
import {nativeWindowButtons} from '@/lib/ipc';

if (nativeWindowButtons) document.documentElement.classList.add('mac');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
