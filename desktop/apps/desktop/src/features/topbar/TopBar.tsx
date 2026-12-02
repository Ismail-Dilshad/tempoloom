// The bar along the top of the editor, in CuteCut's design (ui/cc/topbar.css): the brand, the main menu and
// the save state on the left, the project's name in the middle (click it to rename), then the layout, Ask AI and
// Export on the right. In the desktop app it is also the window's title bar, with the window buttons at its
// end. Out of full screen its empty spots move the window (which keeps its one fixed size).
import {useCallback, useState} from 'react';
import {APP_MARK, APP_NAME} from '@/app/brand';
import {useEditor} from '@/app/store';
import {Icon} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {MainMenu, RenamePop, type MenuActions} from './MainMenu';
import {LAYOUTS} from './bar';
import {WindowControls, useFullScreen} from './WindowControls';

// Empty spots of the bar move the window (Tauri reads this attribute on the element under the pointer).
const DRAG = {'data-tauri-drag-region': ''};


interface Props {
  projectName: string;
  /** The open project's file. */
  projectPath: string;
  /** True while a change is being written (Saving…). */
  saving?: boolean;
  /** When the project was last saved, as hh:mm:ss; null while it has not been. */
  savedAt: string | null;
  onExport: () => void;
  /** True while an export runs (the button waits). */
  exporting?: boolean;
  menu: MenuActions;
  /** Opens Settings (the main menu's last item). */
  onSettings: () => void;
}

export function TopBar({projectName, projectPath, saving, savedAt, onExport, exporting, menu, onSettings}: Props) {
  // the layout and Ask AI come from the editor's store
  const layout = useEditor(st => st.layout);
  const onLayout = useEditor(st => st.setLayout);
  const aiOpen = useEditor(st => st.aiOpen);
  const setAiOpen = useEditor(st => st.setAiOpen);
  const onAi = () => setAiOpen(o => !o);
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const [layoutAt, setLayoutAt] = useState<HTMLElement | null>(null);
  const closeLayout = useCallback(
    (refocus: boolean) => {
      if (refocus) layoutAt?.focus();
      setLayoutAt(null);
    },
    [layoutAt],
  );
  const [renameAt, setRenameAt] = useState<HTMLElement | null>(null);
  const shown = saving ? 'Saving…' : savedAt ? 'Auto saved' : 'Not saved';
  const win = useFullScreen();
  const drag = win.full ? {} : DRAG;
  return (
    <header className="ed-top ws-bar titlebar cc cc-top" {...drag}>
      <div className="ed-top-group" {...drag}>
        <span className="ed-top-brand cc-top-brand" {...drag}>
          <img className="ed-top-logo" src={APP_MARK} alt="" width={20} height={20} draggable={false} />
          <span {...drag}>{APP_NAME}</span>
        </span>
        <button
          type="button"
          className="cc-btn sm ghost cc-select ws-menu"
          data-ws-menu=""
          aria-label="Main menu"
          aria-haspopup="menu"
          aria-expanded={!!menuAt}
          onClick={e => {
            const btn = e.currentTarget;
            setMenuAt(at => (at ? null : btn));
          }}
        >
          <span>Menu</span>
          <Icon name="chevron-down" />
        </button>
        {menuAt && <MainMenu anchor={menuAt} projectName={projectName} projectPath={projectPath} actions={menu} onSettings={onSettings} onClose={closeMenu} />}
        <span className="ed-saved cc-saved" role="status" data-saving={saving ? '' : undefined} data-tooltip={savedAt ? `Saved at ${savedAt}` : 'Not saved yet'}>
          <span className="cc-saved-dot" aria-hidden="true" />
          <span data-save-label="">{shown}</span>
        </span>
      </div>
      <div className="ed-top-context" {...drag}>
        <button
          type="button"
          className="ed-top-project cc-top-name"
          data-project-name=""
          aria-label="Project name"
          aria-haspopup="dialog"
          data-tooltip="Rename"
          onClick={e => setRenameAt(e.currentTarget)}
        >
          <span dir="auto">{projectName}</span>
          <Icon name="pencil" />
        </button>
        {renameAt && <RenamePop anchor={renameAt} value={projectName} save={menu.rename} align="center" onClose={() => setRenameAt(null)} />}
      </div>
      <div className="ed-top-group ed-top-actions" {...drag}>
        <button
          type="button"
          className="cc-btn icon sm ghost ed-layout-btn"
          data-editor-layout=""
          aria-label="Layout"
          aria-haspopup="menu"
          aria-expanded={!!layoutAt}
          data-tooltip="Layout"
          onClick={e => {
            const btn = e.currentTarget;
            setLayoutAt(at => (at ? null : btn));
          }}
        >
          <Icon name={layout === 'media' ? 'layout-media' : 'layout'} />
        </button>
        {layoutAt && (
          <Popup anchor={layoutAt} label="Layout" align="end" onClose={closeLayout}>
            {LAYOUTS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="pop-item"
                role="menuitemradio"
                aria-checked={layout === id}
                data-layout={id}
                onClick={() => {
                  closeLayout(true);
                  onLayout(id);
                }}
              >
                <Icon name={id === 'media' ? 'layout-media' : 'layout'} />
                <span>{label}</span>
              </button>
            ))}
          </Popup>
        )}
        <button type="button" className="cc-btn sm ghost ed-ai-btn" data-editor-ai="" aria-label="Ask AI" aria-expanded={aiOpen} aria-pressed={aiOpen} aria-controls="panel" onClick={onAi}>
          <Icon name="sparkles" />
          <span>Ask AI</span>
        </button>
        <button type="button" className="cc-btn sm primary cc-export" data-export="" aria-label="Export" disabled={exporting} onClick={onExport}>
          <Icon name="upload" />
          <span>Export</span>
        </button>
        <WindowControls {...win} />
      </div>
    </header>
  );
}
