// The video's cover, as the web editor's edBindCover: a button beside the main track showing the cover (or "Cover"),
// with a menu to use the frame at the playhead, upload a picture, download the cover or remove it. The cover is a
// JPEG at most 960 px on its long side, kept beside the project file.
import {useEffect, useRef, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {ContextMenu, type MenuEntry} from '@/ui/ContextMenu';
import {pick, project as shell} from '@/lib/ipc';
import type {Playback} from '@/features/player/playback';

/** A picture as the cover: scaled to at most 960 px on its long side, JPEG at 86% (the web's edCoverImage). */
export async function coverImage(source: CanvasImageSource, width: number, height: number): Promise<Uint8Array> {
  const scale = Math.min(1, 960 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', 0.86));
  if (!blob) throw new Error('Could not create the cover image.');
  return new Uint8Array(await blob.arrayBuffer());
}

interface Props {
  /** The project's id and name (a new project loads its own cover). */
  projectId: string;
  projectName: string;
  hasClips: boolean;
  playback: Playback;
  /** Where the main track's head is (the cover sits beside it), or null to hide it. */
  place: {top: number; height: number} | null;
  onNotice: (message: string, bad?: boolean) => void;
}

export function Cover({projectId, projectName, hasClips, playback, place, onNotice}: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{x: number; y: number} | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const show = (bytes: Uint8Array | null) =>
    setUrl(old => {
      if (old) URL.revokeObjectURL(old);
      return bytes ? URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'image/jpeg'})) : null;
    });

  useEffect(() => {
    let live = true;
    void shell
      .cover()
      .then(b => live && show(b))
      .catch(() => live && show(null));
    return () => {
      live = false;
    };
  }, [projectId]);

  const change = async (make: () => Promise<Uint8Array | null | undefined>) => {
    if (busy) return;
    setBusy(true);
    try {
      const image = await make();
      if (image === undefined) return;
      await shell.setCover(image);
      show(image);
      onNotice(image ? 'Cover saved' : 'Cover removed');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e), true);
    } finally {
      setBusy(false);
    }
  };

  const items: MenuEntry[] = [
    {
      label: 'Use current frame',
      icon: 'film',
      disabled: !hasClips,
      run: () =>
        void change(async () => {
          playback.pause();
          const png = await playback.framePng();
          if (!png) return undefined;
          const bitmap = await createImageBitmap(png);
          try {
            return await coverImage(bitmap, bitmap.width, bitmap.height);
          } finally {
            bitmap.close();
          }
        }),
    },
    {label: 'Upload image', icon: 'upload', run: () => file.current?.click()},
    ...(url
      ? ([
          '-',
          {
            label: 'Download cover',
            icon: 'arrow-down',
            run: async () => {
              const path = await pick.cover(projectName);
              if (!path) return;
              try {
                await shell.saveCover(path);
                onNotice('Cover downloaded');
              } catch (e) {
                onNotice(String(e), true);
              }
            },
          },
          {label: 'Remove cover', icon: 'trash-2', danger: true, run: () => void change(async () => null)},
        ] as MenuEntry[])
      : []),
  ];

  const label = url ? 'Edit cover' : 'Add cover';
  return (
    <div className="ed-cover" hidden={!place} style={place ? {top: `${place.top}px`, height: `${place.height}px`} : undefined}>
      <button
        type="button"
        className="ed-cover-button"
        data-cover=""
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={e => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({x: r.left, y: r.bottom});
        }}
      >
        {url ? (
          <img src={url} alt="" draggable={false} />
        ) : (
          <>
            <Icon name="image" />
            <span>Cover</span>
          </>
        )}
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        data-cover-file=""
        hidden
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void change(async () => {
            const bitmap = await createImageBitmap(f).catch(() => {
              throw new Error('Could not open this cover image. Try a JPG, PNG, or WebP.');
            });
            try {
              return await coverImage(bitmap, bitmap.width, bitmap.height);
            } finally {
              bitmap.close();
            }
          });
        }}
      />
      {menu && <ContextMenu x={menu.x} y={menu.y} label="Video cover" items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}
