// The Media tool once the project has media: search and sort, then a grid of tiles for the chosen category.
// A tile's + (or a double-click, or Enter) puts the file at the end of the timeline; dragging it drops it where
// it is let go; Delete takes it out of the project. A right-click offers these, and teaching the brain from a
// video.
import {useRef, useState} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {Popup} from '@/ui/Popup';
import {ContextMenu, type MenuEntry} from '@/ui/ContextMenu';
import {short} from '@/lib/time';
import type {Clip, Media} from '@/types/project';
import {startMediaDrag} from '@/features/timeline/mediaDrag';

/** What each Media category shows. */
const SHOWS: Record<string, (m: Media, used: Set<string>) => boolean> = {
  All: () => true,
  'On the timeline': (m, used) => used.has(m.id),
  Videos: m => m.kind === 'video',
  Photos: m => m.kind === 'image',
  Audio: m => m.kind === 'audio',
};
export const MEDIA_CATEGORIES = Object.keys(SHOWS);

const SORTS = [
  ['original', 'Import order'],
  ['reverse', 'Newest first'],
  ['name', 'Name A–Z'],
] as const;
type Sort = (typeof SORTS)[number][0];

interface Props {
  media: Media[];
  clips: Clip[];
  category: string;
  onAdd: (media: string) => void;
  onRemove: (media: string) => void;
  onTeach?: (path: string) => void;
  /** A picture for each file that has one, by media id. */
  thumbs?: Record<string, string>;
}

export function MediaBrowser({media, clips, category, onAdd, onRemove, onTeach, thumbs}: Props) {
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{x: number; y: number; m: Media} | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('original');
  const used = new Set(clips.flatMap(c => (c.media ? [c.media] : [])));
  const shows = SHOWS[category] ?? (() => true);
  const inCategory = media.filter(m => shows(m, used));
  const sorted =
    sort === 'reverse' ? [...inCategory].reverse() : sort === 'name' ? [...inCategory].sort((a, b) => a.name.localeCompare(b.name)) : inCategory;
  const q = query.trim().toLowerCase();
  const visible = q ? sorted.filter(m => m.name.toLowerCase().includes(q)) : sorted;

  return (
    <>
      <div className="cc-lib-tools">
        <label className="cc-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={160}
            placeholder="Search media"
            aria-label="Search media"
            dir="auto"
            value={query}
            onChange={e => setQuery(e.target.value)}
            data-media-search=""
          />
        </label>
        <SortMenu sort={sort} onSort={setSort} />
      </div>
      <div className="cc-tiles" data-media-browser="" role="listbox" aria-label="Media files">
        {visible.map(m => (
          <MediaTile
            key={m.id}
            m={m}
            used={used.has(m.id)}
            picked={picked === m.id}
            thumb={m.kind !== 'audio' ? thumbs?.[m.id] : undefined}
            onPick={() => setPicked(m.id)}
            onAdd={onAdd}
            onRemove={onRemove}
            onMenu={(x, y) => {
              setPicked(m.id);
              setMenu({x, y, m});
            }}
          />
        ))}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menu.m.name} items={tileMenu(menu.m, onAdd, onRemove, onTeach)} onClose={() => setMenu(null)} />}
      {!inCategory.length && <p className="cc-hint">{category === 'On the timeline' ? 'Nothing from your media is on the timeline yet.' : `No ${category.toLowerCase()} imported yet.`}</p>}
      {inCategory.length > 0 && !visible.length && (
        <p className="cc-hint" role="status">
          No matching media.
        </p>
      )}
    </>
  );
}

/** A file's right-click menu. Teaching the brain needs a video that is on this computer. */
function tileMenu(m: Media, onAdd: (id: string) => void, onRemove: (id: string) => void, onTeach?: (path: string) => void): MenuEntry[] {
  const items: MenuEntry[] = [{label: 'Add to the timeline', icon: 'plus', run: () => onAdd(m.id)}];
  if (onTeach && m.kind === 'video') items.push({label: 'Teach the brain…', icon: 'sparkles', disabled: !m.path, run: () => m.path && onTeach(m.path)});
  items.push('-', {label: 'Remove from project', icon: 'trash-2', danger: true, kbd: 'Del', run: () => onRemove(m.id)});
  return items;
}

/** The sort order: a button showing it, opening a short list to choose from. */
function SortMenu({sort, onSort}: {sort: Sort; onSort: (s: Sort) => void}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        ref={button}
        className="cc-btn sm cc-select"
        data-media-sort=""
        aria-label="Sort media"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span>{SORTS.find(s => s[0] === sort)![1]}</span>
        <Icon name="chevron-down" />
      </button>
      {open && button.current && (
        <Popup
          anchor={button.current}
          label="Sort media"
          align="end"
          onClose={refocus => {
            setOpen(false);
            if (refocus) button.current?.focus();
          }}
        >
          {SORTS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              className="pop-item"
              aria-checked={sort === id}
              onClick={() => {
                onSort(id);
                setOpen(false);
                button.current?.focus();
              }}
            >
              <span>{label}</span>
            </button>
          ))}
        </Popup>
      )}
    </>
  );
}

interface TileProps {
  m: Media;
  used: boolean;
  picked: boolean;
  thumb?: string;
  onPick: () => void;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onMenu: (x: number, y: number) => void;
}

/** A file in the library: click selects it (Delete then takes it out), double-click, Enter or + adds it. */
function MediaTile({m, used, picked, thumb, onPick, onAdd, onRemove, onMenu}: TileProps) {
  const icon: IconName = m.kind === 'audio' ? 'music' : m.kind === 'image' ? 'image' : 'film';
  return (
    <div
      className={`cc-tile${picked ? ' picked' : ''}`}
      data-mid={m.id}
      title={m.name}
      tabIndex={0}
      role="option"
      aria-selected={picked}
      onClick={onPick}
      onDoubleClick={() => onAdd(m.id)}
      onContextMenu={e => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      onPointerDown={e => !(e.target as Element).closest('button') && startMediaDrag(e, m.id, m.name)}
      onKeyDown={e => {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          onRemove(m.id);
        } else if (e.key === 'Enter') onAdd(m.id);
      }}
    >
      <div className="cc-tile-art">
        {thumb ? (
          <img src={thumb} alt="" draggable={false} />
        ) : (
          <span className="cc-tile-kind">
            <Icon name={icon} />
          </span>
        )}
        {used && (
          <span className="cc-tile-used" title="On the timeline">
            <Icon name="check" />
          </span>
        )}
        {m.kind !== 'image' && m.duration ? <span className="cc-tile-dur">{short(m.duration)}</span> : null}
        <button
          type="button"
          className="cc-tile-add"
          data-add={m.id}
          aria-label={`Add ${m.name} to the timeline`}
          data-tooltip="Add to the timeline"
          onClick={e => {
            e.stopPropagation();
            onAdd(m.id);
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <span className="cc-tile-name" dir="auto">
        {m.name}
      </span>
    </div>
  );
}
