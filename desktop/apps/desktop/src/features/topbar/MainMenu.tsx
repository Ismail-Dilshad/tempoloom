// The main menu under the Menu button: the project actions (new, open, recent, rename, save a copy). The desktop
// app saves every change on its own, so there is no Save; "Save a copy" writes the project to a file of your
// choosing. The project's name is renamed from here or from the name in the middle of the top bar.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import type {RecentProject} from '@/lib/ipc';

export interface MenuActions {
  create: () => void;
  open: () => void;
  saveCopy: () => void;
  rename: (name: string) => Promise<boolean>;
  recent: () => Promise<RecentProject[]>;
  openPath: (path: string) => void;
}

interface Props {
  anchor: HTMLElement;
  projectName: string;
  /** The open project's file. */
  projectPath: string;
  actions: MenuActions;
  onSettings: () => void;
  onClose: () => void;
}

export function MainMenu({anchor, projectName, projectPath, actions, onSettings, onClose}: Props) {
  const [view, setView] = useState<'menu' | 'rename' | 'recent'>('menu');
  const close = useCallback(
    (refocus: boolean) => {
      onClose();
      if (refocus) anchor.focus();
    },
    [anchor, onClose],
  );

  if (view === 'rename') return <RenamePop anchor={anchor} value={projectName} save={actions.rename} onClose={close} />;
  if (view === 'recent') return <RecentPop anchor={anchor} current={projectPath} actions={actions} onClose={close} />;

  const item = (icon: IconName, label: string, run: () => void) => (
    <button
      type="button"
      className="pop-item"
      role="menuitem"
      onClick={() => {
        close(false);
        run();
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );

  return (
    <Popup anchor={anchor} label="Main menu" onClose={close}>
      {item('plus', 'New project', actions.create)}
      {item('folder', 'Open project…', actions.open)}
      <button type="button" className="pop-item" role="menuitem" onClick={() => setView('recent')}>
        <Icon name="history" />
        <span>Recent projects</span>
        <Icon name="chevron-right" />
      </button>
      <hr role="separator" />
      <button type="button" className="pop-item" role="menuitem" onClick={() => setView('rename')}>
        <Icon name="pencil" />
        <span>Rename project…</span>
      </button>
      {item('copy', 'Save a copy…', actions.saveCopy)}
      <hr role="separator" />
      <button
        type="button"
        className="pop-item"
        role="menuitem"
        onClick={() => {
          close(false);
          onSettings();
        }}
      >
        <Icon name="settings" />
        <span>Settings…</span>
        <kbd>Ctrl+,</kbd>
      </button>
    </Popup>
  );
}

/** Recent projects, as the web editor's switcher: the newest eight (the open one ticked), and a new one. */
function RecentPop({anchor, current, actions, onClose}: {anchor: HTMLElement; current: string; actions: MenuActions; onClose: (refocus: boolean) => void}) {
  const [list, setList] = useState<RecentProject[] | null>(null);
  // Asked once, when it opens.
  const ask = useRef(actions.recent);
  useEffect(() => {
    let live = true;
    void ask.current().then(l => live && setList(l));
    return () => {
      live = false;
    };
  }, []);
  const same = (a: string, b: string) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();
  return (
    <Popup anchor={anchor} label="Switch project" onClose={onClose}>
      <div className="pop-head">Recent projects</div>
      {list === null ? (
        <div className="pop-note">Loading…</div>
      ) : (
        list.map(p => (
          <button
            key={p.path}
            type="button"
            className="pop-item"
            role="menuitemradio"
            aria-checked={same(p.path, current)}
            data-open-project={p.path}
            title={p.path}
            onClick={() => {
              onClose(false);
              if (!same(p.path, current)) actions.openPath(p.path);
            }}
          >
            <span dir="auto">{p.name}</span>
          </button>
        ))
      )}
      <hr />
      <button
        type="button"
        className="pop-item"
        role="menuitem"
        onClick={() => {
          onClose(false);
          actions.create();
        }}
      >
        <Icon name="plus" />
        <span>New project</span>
      </button>
    </Popup>
  );
}

/** Renames in a small popup by the button (the project, a track): one soft field, Enter or the tick saves,
 *  Escape or the cross cancels. */
export function RenamePop({
  anchor,
  value,
  save,
  align = 'end',
  onClose,
}: {
  anchor: HTMLElement;
  value: string;
  save: (name: string) => Promise<boolean>;
  align?: 'start' | 'center' | 'end';
  onClose: (refocus: boolean) => void;
}) {
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Popup anchor={anchor} label="Rename" role="dialog" align={align} onClose={onClose}>
      <form
        className="cc rename-pop cc-rename"
        onSubmit={async e => {
          e.preventDefault();
          const name = text.trim();
          if (!name) return;
          if (name === value || (await save(name))) onClose(true);
          else input.current?.focus();
        }}
      >
        <input
          className="cc-input-surface"
          ref={input}
          type="text"
          dir="auto"
          aria-label="Project name"
          value={text}
          maxLength={80}
          required
          spellCheck={false}
          autoFocus
          onFocus={e => e.currentTarget.select()}
          onChange={e => setText(e.target.value)}
        />
        <button type="submit" className="cc-btn icon sm primary rename-save" aria-label="Save name" disabled={!text.trim()}>
          <Icon name="check" />
        </button>
        <button type="button" className="cc-btn icon sm ghost" aria-label="Cancel rename" onClick={() => onClose(true)}>
          <Icon name="x" />
        </button>
      </form>
    </Popup>
  );
}
