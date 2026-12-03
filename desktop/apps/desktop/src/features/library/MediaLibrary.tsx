// The library, in CuteCut's own design (ui/cc): a rail of tools down the left (Media, Audio, Text, Transitions,
// Filters), and the chosen tool beside it: its title and main action, a row of category chips, and its items.
// Each tool adds to the project or changes the selected clip or cut, except Captions: it shows what is coming,
// switched off, until the desktop can recognise speech and draw captions.
import {CAPTION_LOOKS, isCaption, projectLook} from '@/features/captions/captions';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon, type IconName} from '@/ui/Icon';
import {short} from '@/lib/time';
import {mediaUrl, type SpeechStatus} from '@/lib/ipc';
import {startMediaDrag} from '@/features/timeline/mediaDrag';
import type {Clip, Id, Media, Project} from '@/types/project';
import {MediaBrowser, MEDIA_CATEGORIES} from './MediaBrowser';
import {FILTERS, FILTER_GROUPS, TEXT_STYLES, filterArt, TEXT_TYPES, sameAdj, textStyle, textType, withFilter, type TextFields} from './presets';
import {LibrarySound, SFX_GROUPS, makeSfx, toWav} from './sounds';
import {AUDIO_TRANSITIONS, TRANSITIONS, TRANSITION_GROUPS} from '@/features/player/transitions';

type Tab = 'media' | 'audio' | 'text' | 'captions' | 'trans' | 'filters';

const TABS: {id: Tab; label: string; icon: IconName}[] = [
  {id: 'media', label: 'Media', icon: 'film'},
  {id: 'audio', label: 'Audio', icon: 'music'},
  {id: 'text', label: 'Text', icon: 'align-left'},
  {id: 'captions', label: 'Captions', icon: 'captions'},
  {id: 'trans', label: 'Transitions', icon: 'blend'},
  {id: 'filters', label: 'Filters', icon: 'list-filter'},
];

/** Each tool's categories (the first is chosen at the start). */
const CATEGORIES: Record<Tab, string[]> = {
  media: MEDIA_CATEGORIES,
  audio: ['Imported audio', 'Sound effects', ...SFX_GROUPS.map(([g]) => g)],
  text: ['Add text', 'Text styles'],
  captions: ['Auto captions', 'Caption styles', 'Subtitle files'],
  trans: ['All', ...TRANSITION_GROUPS.map(([g]) => g)],
  filters: ['All', ...FILTER_GROUPS.map(([g]) => g)],
};

interface Props {
  project: Project;
  selection: Id[];
  onImport: () => void;
  onAdd: (media: string) => void;
  onRemove: (media: string) => void;
  /** Opens Settings → Teach with a video file chosen to learn from. */
  onTeach?: (path: string) => void;
  /** Adds a text clip with these fields at the playhead. */
  onAddText: (fields: TextFields) => void;
  /** Adds a built-in sound effect at the playhead (made into a file the first time). */
  onAddSound: (kind: string, wav: () => Promise<Uint8Array>) => Promise<void>;
  /** Saves a changed clip (a filter applied). */
  onChangeClip: (clip: Clip) => void;
  onError: (message: string) => void;
  thumbs?: Record<string, string>;
  /** The selected cut (the clip after it), and whether it is between sounds. */
  cut?: Clip | null;
  cutAudio?: boolean;
  /** A transition picked: on the selected cut, or on every cut of its kind ('none' takes it away). */
  onTransition?: (type: string, everyCut: boolean) => void;
  /** Captions: import a subtitle file, export the captions as SRT, put every caption in a look. */
  onImportSubtitles?: () => void;
  onExportSrt?: () => void;
  onCaptionLook?: (look: string) => void;
  /** Captions from speech, read on this computer. */
  autoCaptions?: AutoCaptions;
}

/** Captions from speech: whether this computer can read speech, how far a reading is, and what starts and stops it. */
export interface AutoCaptions {
  status: SpeechStatus | null;
  listening: {file: number; files: number; done: number; total: number} | null;
  onGenerate: (replace: boolean) => void;
  onCancel: () => void;
}

export function MediaLibrary({project, selection, onImport, onAdd, onRemove, onTeach, onAddText, onAddSound, onChangeClip, onError, thumbs, cut, cutAudio, onTransition, onImportSubtitles, onExportSrt, onCaptionLook, autoCaptions}: Props) {
  // Transitions: the selected cut, or every cut of its kind (selecting a cut goes back to the selected one).
  const [allCuts, setAllCuts] = useState(false);
  useEffect(() => {
    if (cut) setAllCuts(false);
  }, [cut?.id]);
  const {media, clips} = project;
  const [tab, setTab] = useState<Tab>('media');
  const [category, setCategory] = useState<Record<Tab, string>>(
    () => Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v[0]])) as Record<Tab, string>,
  );
  const [playing, setPlaying] = useState<string | null>(null);
  const sound = useRef<LibrarySound>(null);
  sound.current ??= new LibrarySound(setPlaying);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => () => sound.current?.stop(), []);

  const activate = (t: Tab) => {
    if (t !== 'audio') sound.current?.stop();
    setTab(t);
    if (body.current) body.current.scrollTop = 0;
  };
  const pick = (name: string) => {
    if (tab === 'audio') sound.current?.stop();
    setCategory(c => ({...c, [tab]: name}));
    if (body.current) body.current.scrollTop = 0;
  };
  const active = category[tab];
  /** Whether a section of this tool shows under the chosen category. */
  const shows = (name: string) => active === 'All' || active === name;
  const preview = (key: string, source: () => Promise<string | Uint8Array | null>) =>
    void sound.current!.toggle(key, source).catch((e: Error) => onError(e.message));

  // The one unlocked video or photo selected: filters apply to it.
  const one = selection.length === 1 ? clips.find(c => c.id === selection[0]) : undefined;
  const oneMedia = one?.media ? media.find(m => m.id === one.media) : undefined;
  const visual = one && oneMedia && oneMedia.kind !== 'audio' && !project.tracks.find(t => t.id === one.track)?.locked ? one : undefined;

  const importButton = (label: string) => (
    <button type="button" className="cc-btn primary sm" data-library-import="" aria-label={label} onClick={onImport}>
      <Icon name="plus" />
      <span>Import</span>
    </button>
  );
  // The chips (a sound cut has one kind of transition, so no chips then).
  const chips = tab === 'trans' && cutAudio ? [] : tab === 'media' && !media.length ? [] : CATEGORIES[tab];

  let action: ReactNode = null;
  let content: ReactNode;
  if (tab === 'media') {
    action = media.length ? importButton('Import media') : null;
    content = media.length ? (
      <MediaBrowser media={media} clips={clips} category={active} onAdd={onAdd} onRemove={onRemove} onTeach={onTeach} thumbs={thumbs} />
    ) : (
      <MediaWelcome onImport={onImport} />
    );
  } else if (tab === 'audio') {
    action = importButton('Import audio');
    content = (
      <AudioTab
        files={media.filter(m => m.kind === 'audio')}
        playing={playing}
        showFiles={active === 'Imported audio'}
        showGroup={g => active === 'Sound effects' || active === g}
        onAdd={onAdd}
        onPreviewFile={m => preview(m.id, async () => (m.path ? mediaUrl(m.path) : null))}
        onPreviewSound={k => preview(`sfx:${k}`, async () => toWav(await makeSfx(k)))}
        onAddSound={k => void onAddSound(k, async () => toWav(await makeSfx(k))).catch((e: Error) => onError(e.message))}
      />
    );
  } else if (tab === 'text')
    content = (
      <>
        <Group label="Add text" hidden={active !== 'Add text'}>
          {TEXT_TYPES.map(([label, size, weight, box], i) => (
            <Card key={label} name={label} attrs={{'data-text': i}} onClick={() => onAddText(textType(i, project.height))}>
              <b className={`cc-type${box ? ' boxed' : ''}`} style={{fontSize: Math.round(size / 3.5), fontWeight: weight}}>
                Aa
              </b>
            </Card>
          ))}
        </Group>
        <Group label="Text styles" hidden={active !== 'Text styles'}>
          {TEXT_STYLES.map((t, i) => (
            <Card key={t.name} name={t.name} attrs={{'data-tpl': `builtin:${i}`}} onClick={() => onAddText(textStyle(i, project.width, project.height))}>
              <b
                className={`cc-type${t.box ? ' boxed' : ''}`}
                style={{color: t.color ?? '#fff', background: t.box ?? 'none', fontSize: Math.min(20, Math.round(t.size / 3.6)), fontWeight: 700}}
              >
                {t.text}
              </b>
            </Card>
          ))}
        </Group>
      </>
    );
  else if (tab === 'captions') content = (
      <CaptionsTab
        category={active}
        look={projectLook(project)}
        hasCaptions={project.clips.some(isCaption)}
        onImport={onImportSubtitles}
        onExport={onExportSrt}
        onLook={onCaptionLook}
        auto={autoCaptions}
      />
    );
  else if (tab === 'filters') {
    const thumb = visual?.media ? thumbs?.[visual.media] : undefined;
    content = (
      <>
        {!visual && <Hint icon="image">Select an unlocked video or photo to apply a filter.</Hint>}
        {FILTER_GROUPS.map(([label, ids]) => (
          <Group key={label} label={label} hidden={!shows(label)}>
            {ids.map(id => {
              const [, name, adj] = FILTERS.find(f => f[0] === id)!;
              return (
                <Card
                  key={id}
                  name={name}
                  attrs={{'data-filter': id}}
                  pressed={!!visual && sameAdj(visual.adj, adj)}
                  disabled={!visual}
                  onClick={() => visual && onChangeClip(withFilter(visual, id))}
                >
                  <span className="cc-filter-art" style={{filter: filterArt(adj)}}>
                    {thumb && <img src={thumb} alt="" loading="lazy" />}
                  </span>
                </Card>
              );
            })}
          </Group>
        ))}
      </>
    );
  } else {
    const kind = cutAudio ? 'sound' : 'video';
    const groups: [string, string[]][] = cutAudio ? [['Crossfade', AUDIO_TRANSITIONS.map(([id]) => id)]] : TRANSITION_GROUPS;
    const can = !!cut || allCuts;
    const choose = (type: string) => onTransition?.(type, allCuts);
    action = (
      <button type="button" className="cc-btn ghost sm" data-lib-transition="none" disabled={!can} onClick={() => choose('none')}>
        <Icon name="x" />
        <span>{allCuts ? 'Remove all' : 'Remove'}</span>
      </button>
    );
    content = (
      <>
        <button type="button" role="switch" className="cc-switch cc-scope" data-transition-scope="" aria-checked={allCuts} onClick={() => setAllCuts(a => !a)}>
          <span className="cc-track" aria-hidden="true" />
          <span>Apply to every {kind} cut</span>
        </button>
        {!allCuts && !cut && <Hint icon="scissors">Select the join between two clips on the timeline to add a transition.</Hint>}
        {groups.map(([label, ids]) => (
          <Group key={label} label={label} hidden={!cutAudio && !shows(label)}>
            {ids.map(id => (
              <Card
                key={id}
                name={[...TRANSITIONS, ...AUDIO_TRANSITIONS].find(t => t[0] === id)![1]}
                attrs={{'data-lib-transition': id}}
                pressed={!allCuts && cut?.trans?.type === id}
                disabled={!can}
                onClick={() => choose(id)}
              >
                <span className={`ed-trans-swatch t-${id}`} />
              </Card>
            ))}
          </Group>
        ))}
      </>
    );
  }

  const label = TABS.find(t => t.id === tab)!.label;
  return (
    <section className="ed-panel ed-lib cc cc-lib" aria-label="Media library">
      <ToolRail tab={tab} onTab={activate} />
      <div className="cc-lib-main" id="ed-library-content" role="tabpanel" aria-labelledby={`ed-library-${tab}`}>
        <header className="cc-lib-head">
          <h2 className="cc-title">{label}</h2>
          {action}
        </header>
        {chips.length > 0 && (
          <nav className="cc-chips cc-lib-chips" aria-label="Library categories">
            {chips.map(name => (
              <button key={name} type="button" className="cc-chip" data-library-category={name} aria-pressed={active === name} onClick={() => pick(name)}>
                {name}
              </button>
            ))}
          </nav>
        )}
        <div className="cc-lib-body" data-library-tab={tab} ref={body}>
          {content}
        </div>
      </div>
    </section>
  );
}

/** The tools down the left: Arrow keys, Home and End move between them. */
function ToolRail({tab, onTab}: {tab: Tab; onTab: (t: Tab) => void}) {
  const rail = useRef<HTMLElement>(null);
  const go = (i: number) => {
    const t = TABS[(i + TABS.length) % TABS.length]!;
    onTab(t.id);
    rail.current?.querySelector<HTMLElement>(`[data-tab=${t.id}]`)?.focus();
  };
  return (
    <nav className="cc-rail" role="tablist" aria-label="Library tools" aria-orientation="vertical" ref={rail}>
      {TABS.map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`ed-library-${t.id}`}
          aria-controls="ed-library-content"
          aria-selected={tab === t.id}
          tabIndex={tab === t.id ? 0 : -1}
          data-tab={t.id}
          onClick={() => onTab(t.id)}
          onKeyDown={e => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const to = {ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1}[e.key];
            if (to === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            go(to);
          }}
        >
          <span className="cc-rail-icon" aria-hidden="true">
            <Icon name={t.icon} />
          </span>
          <span className="cc-rail-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

function Hint({icon, children}: {icon: IconName; children: ReactNode}) {
  return (
    <p className="cc-hint">
      <Icon name={icon} />
      <span>{children}</span>
    </p>
  );
}

function Group({label, hidden, children}: {label: string; hidden?: boolean; children: ReactNode}) {
  return (
    <section className="cc-group" aria-label={label} hidden={hidden}>
      <h3>{label}</h3>
      <div className="cc-cards">{children}</div>
    </section>
  );
}

function Card({
  name,
  attrs,
  pressed,
  disabled,
  onClick,
  children,
}: {
  name: string;
  attrs: Record<string, string | number>;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="cc-card" {...attrs} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="cc-card-art" aria-hidden="true">
        {children}
      </span>
      <span className="cc-card-name" dir="auto">
        {name}
      </span>
    </button>
  );
}

interface AudioProps {
  files: Media[];
  playing: string | null;
  showFiles: boolean;
  showGroup: (group: string) => boolean;
  onAdd: (media: string) => void;
  onPreviewFile: (m: Media) => void;
  onPreviewSound: (kind: string) => void;
  onAddSound: (kind: string) => void;
}

/** Imported audio files (preview, add, drag to the timeline) and the built-in sound effects. */
function AudioTab({files, playing, showFiles, showGroup, onAdd, onPreviewFile, onPreviewSound, onAddSound}: AudioProps) {
  const play = (key: string, name: string, attrs: Record<string, string>, run: () => void) => (
    <button type="button" className={`cc-play${playing === key ? ' on' : ''}`} {...attrs} aria-label={`Preview ${name}`} aria-pressed={playing === key} onClick={run}>
      <Icon name={playing === key ? 'pause' : 'play'} />
    </button>
  );
  return (
    <>
      <section className="cc-group" aria-label="Imported audio" hidden={!showFiles}>
        {files.length ? (
          <ul className="cc-rows">
            {files.map(m => (
              <li
                key={m.id}
                className="cc-row"
                data-mid={m.id}
                title={m.name}
                onPointerDown={e => !(e.target as Element).closest('button') && startMediaDrag(e, m.id, m.name)}
                onDoubleClick={() => onAdd(m.id)}
              >
                {play(m.id, m.name, {'data-source-audio': m.id}, () => onPreviewFile(m))}
                <span className="cc-row-name" dir="auto">
                  {m.name}
                </span>
                <span className="cc-row-meta">{m.duration ? short(m.duration) : ''}</span>
                <button type="button" className="cc-btn icon sm ghost" data-add={m.id} aria-label={`Add ${m.name} to the timeline`} onClick={() => onAdd(m.id)}>
                  <Icon name="plus" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Hint icon="music">No sound yet. Import a song or voice-over, or drop it here.</Hint>
        )}
      </section>
      {SFX_GROUPS.map(([label, list]) => (
        <section key={label} className="cc-group" aria-label={label} hidden={!showGroup(label)}>
          <h3>{label}</h3>
          <ul className="cc-rows">
            {list.map(([key, name]) => (
              <li key={key} className="cc-row">
                {play(`sfx:${key}`, name, {'data-sfx-preview': key}, () => onPreviewSound(key))}
                <span className="cc-row-name">{name}</span>
                <button type="button" className="cc-btn icon sm ghost" data-sfx={key} aria-label={`Add ${name}`} data-tooltip={`Add ${name} at the playhead`} onClick={() => onAddSound(key)}>
                  <Icon name="plus" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The Media tool before anything is imported: one invitation to bring footage in. */
function MediaWelcome({onImport}: {onImport: () => void}) {
  return (
    <div className="cc-welcome" data-import="">
      <span className="cc-welcome-mark" aria-hidden="true">
        <Icon name="upload" />
      </span>
      <h3 className="cc-title">Bring in your footage</h3>
      <p className="cc-note" id="ed-media-drop-hint">
        Drop videos, photos or sound anywhere here.
      </p>
      <button type="button" className="cc-btn primary" data-library-import="" aria-label="Import media" aria-describedby="ed-media-drop-hint" onClick={onImport}>
        <Icon name="plus" />
        <span>Import media</span>
      </button>
    </div>
  );
}

/** Auto captions: what the speech in the clips says, read on this computer, as captions. Says plainly what is
 *  missing when this computer cannot read speech yet. */
function AutoCaptionsGroup({hidden, hasCaptions, auto}: {hidden: boolean; hasCaptions: boolean; auto?: AutoCaptions}) {
  const [replace, setReplace] = useState(false);
  const st = auto?.status;
  const ready = !!st && st.runtime && !!st.model;
  const busy = auto?.listening;
  const share = busy ? (busy.file + busy.done / Math.max(1, busy.total)) / busy.files : 0;
  let why = '';
  if (!auto || !st) why = 'Checking whether this computer can read speech…';
  else if (st.error || !st.runtime) why = `The speech helper could not start${st.error ? `: ${st.error}` : '.'}`;
  else if (!st.model) why = `The speech model is not on this computer yet (about ${st.downloadMb} MB). It is looked for in ${st.modelDir}.`;
  return (
    <section className="cc-group" aria-label="Auto captions" hidden={hidden}>
      {why ? (
        <Hint icon="captions">{why}</Hint>
      ) : (
        <p className="cc-note">The speech in your clips is read on this computer, in any language, and nothing is uploaded. Captions get the look picked under Caption styles.</p>
      )}
      <div className="cc-form">
        <label className="cc-form-check">
          <input type="checkbox" className="cc-check" data-cap-replace="" checked={replace} disabled={!ready || !hasCaptions || !!busy} onChange={e => setReplace(e.target.checked)} />
          <span>Replace existing captions</span>
        </label>
        {busy ? (
          <div className="cc-listen" role="status">
            <span className="cc-listen-text">
              Listening{busy.files > 1 ? ` to file ${busy.file + 1} of ${busy.files}` : ''}… {Math.round(share * 100)}%
            </span>
            <span className="cc-listen-bar" aria-hidden="true">
              <span style={{width: `${Math.round(share * 100)}%`}} />
            </span>
            <button type="button" className="cc-btn sm" data-captions-cancel="" onClick={auto!.onCancel}>
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" className="cc-btn primary" data-captions="" aria-label="Generate captions" disabled={!ready} onClick={() => auto!.onGenerate(replace && hasCaptions)}>
            <Icon name="sparkles" />
            <span>Generate</span>
          </button>
        )}
      </div>
    </section>
  );
}

interface CaptionsProps {
  category: string;
  /** The look most captions have. */
  look: string;
  hasCaptions: boolean;
  onImport?: () => void;
  onExport?: () => void;
  onLook?: (look: string) => void;
  auto?: AutoCaptions;
}

/** Captions: from speech (read on this computer), in a look, and from or to subtitle files. */
function CaptionsTab({category, look, hasCaptions, onImport, onExport, onLook, auto}: CaptionsProps) {
  return (
    <>
      <AutoCaptionsGroup hidden={category !== 'Auto captions'} hasCaptions={hasCaptions} auto={auto} />
      <Group label="Caption styles" hidden={category !== 'Caption styles'}>
        {CAPTION_LOOKS.map(([id, name]) => (
          <Card key={id} name={name} attrs={{'data-caption-style': id}} pressed={hasCaptions && look === id} disabled={!onLook} onClick={() => onLook?.(id)}>
            <b className={`ed-cap-example ed-cap-example-${id}`}>
              Read <em>along</em>
            </b>
          </Card>
        ))}
      </Group>
      <section className="cc-group" aria-label="Subtitle files" hidden={category !== 'Subtitle files'}>
        <p className="cc-note">Each line of the file becomes a caption on a Captions track, in the look you picked.</p>
        <div className="cc-form-actions">
          <button type="button" className="cc-btn primary" data-srt-in="" disabled={!onImport} onClick={onImport}>
            <Icon name="upload" />
            <span>Import SRT or VTT</span>
          </button>
          <button type="button" className="cc-btn" data-srt-out="" disabled={!onExport || !hasCaptions} onClick={onExport}>
            <Icon name="arrow-down" />
            <span>Export SRT</span>
          </button>
        </div>
      </section>
    </>
  );
}
