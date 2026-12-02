// A right-click menu at the pointer, as the web editor's edMenu: the shared popup (Popup) anchored to a point.
// Items run and close the menu; '-' is a separator; an item may open a further list in its place.
import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {Icon, type IconName} from './Icon';
import {Popup} from './Popup';

export interface MenuItem {
  label: string;
  icon?: IconName;
  run?: () => void;
  /** A list shown in place of this menu when the item is picked (for example the files to replace with). */
  submenu?: MenuEntry[];
  disabled?: boolean;
  danger?: boolean;
  /** The keyboard shortcut, shown on the right. */
  kbd?: string;
  /** Shown before the label (a colour swatch). */
  lead?: ReactNode;
}
export type MenuEntry = MenuItem | '-';

interface Props {
  x: number;
  y: number;
  label: string;
  items: MenuEntry[];
  onClose: () => void;
}

export function ContextMenu({x, y, label, items, onClose}: Props) {
  const point = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [list, setList] = useState<MenuEntry[]>(items);
  useLayoutEffect(() => setAnchor(point.current), []);
  return (
    <>
      <span ref={point} className="ed-menu-anchor" style={{position: 'fixed', left: `${x}px`, top: `${y}px`, width: 0, height: 0}} />
      {anchor && (
        <Popup anchor={anchor} label={label} onClose={onClose}>
          {list.map((it, i) =>
            it === '-' ? (
              <hr key={i} role="separator" />
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={`pop-item${it.danger ? ' danger' : ''}`}
                disabled={it.disabled}
                onClick={() => {
                  if (it.submenu) return setList(it.submenu);
                  onClose();
                  it.run?.();
                }}
              >
                {it.lead ?? (it.icon ? <Icon name={it.icon} /> : <i className="pop-icon-gap" />)}
                <span>{it.label}</span>
                {it.kbd && <kbd>{it.kbd}</kbd>}
              </button>
            ),
          )}
        </Popup>
      )}
    </>
  );
}
