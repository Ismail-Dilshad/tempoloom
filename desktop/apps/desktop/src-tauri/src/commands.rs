//! Commands the interface can call (`invoke("project_get")` in TypeScript, through `src/lib/ipc.ts`).
//! They are thin: each takes the session's lock, calls [`Session`], and returns plain data. File dialogs
//! stay in the interface (the dialog plugin), so these take paths and are tested without a window.

use crate::session::{self, Imported, Session, Snapshot};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;
use tl_commands::Command;
use tl_media::Ffprobe;

/// The open project, shared by every command.
pub type Shared = Mutex<Session>;

type Answer<T> = Result<T, String>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: &'static str,
    pub project_format: u32,
    pub editor_tools: usize,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        project_format: tl_project::FORMAT_VERSION,
        editor_tools: tl_agent::editor_tools().len(),
    }
}

fn lock<'a>(s: &'a State<'_, Shared>) -> std::sync::MutexGuard<'a, Session> {
    // A panic while holding the lock leaves the project as it was after its last full change.
    s.lock().unwrap_or_else(|e| e.into_inner())
}

fn home(app: &tauri::AppHandle) -> Answer<std::path::PathBuf> {
    use tauri::Manager;
    app.path().app_data_dir().map_err(|e| e.to_string())
}

/// Lets the window read the project's media files (to play them), and nothing else on disk: the asset
/// protocol starts with an empty scope, and each file is added once it is in a project you opened.
fn share_media(app: &tauri::AppHandle, snap: &Snapshot) {
    use tauri::Manager;
    let scope = app.asset_protocol_scope();
    for path in snap.project.media.iter().filter_map(|m| m.path.as_deref()) {
        let _ = scope.allow_file(path);
    }
}

#[tauri::command]
pub fn project_get(app: tauri::AppHandle, s: State<'_, Shared>) -> Snapshot {
    let snap = lock(&s).snapshot();
    share_media(&app, &snap);
    snap
}

#[tauri::command]
pub fn project_new(app: tauri::AppHandle, s: State<'_, Shared>) -> Answer<Snapshot> {
    let session = Session::create(&home(&app)?)?;
    let snap = session.snapshot();
    *lock(&s) = session;
    Ok(snap)
}

#[tauri::command]
pub fn project_open(app: tauri::AppHandle, s: State<'_, Shared>, path: String) -> Answer<Snapshot> {
    let session = Session::open(&home(&app)?, path.as_ref())?;
    let snap = session.snapshot();
    share_media(&app, &snap);
    *lock(&s) = session;
    Ok(snap)
}

/// The main menu's Recent projects.
#[tauri::command]
pub fn project_recent(app: tauri::AppHandle) -> Answer<Vec<session::Recent>> {
    Ok(session::recent(&home(&app)?))
}

#[tauri::command]
pub fn project_save_copy(s: State<'_, Shared>, path: String) -> Answer<()> {
    lock(&s).save_copy(path.as_ref())
}

#[tauri::command]
pub fn project_rename(s: State<'_, Shared>, name: String) -> Answer<Snapshot> {
    let name = name.trim();
    if name.is_empty() {
        return Err("a project needs a name".into());
    }
    lock(&s).apply(Command::Rename { name: name.into() })
}

/// Reads the files with FFmpeg first (async: off the main thread, without the lock), then adds them.
#[tauri::command]
pub async fn media_import(
    app: tauri::AppHandle,
    s: State<'_, Shared>,
    paths: Vec<String>,
) -> Answer<Imported> {
    let probes =
        tauri::async_runtime::spawn_blocking(move || session::probe_all(&Ffprobe::default(), &paths))
            .await
            .map_err(|e| e.to_string())?;
    let imported = lock(&s).import(probes)?;
    share_media(&app, &imported.snapshot);
    Ok(imported)
}

#[tauri::command]
pub fn media_remove(s: State<'_, Shared>, id: String) -> Answer<Snapshot> {
    lock(&s).apply(Command::RemoveMedia { id })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipAdded {
    pub clip: String,
    pub snapshot: Snapshot,
}

#[tauri::command]
pub fn clip_add(s: State<'_, Shared>, media: String) -> Answer<ClipAdded> {
    let (clip, snapshot) = lock(&s).add_clip(&media)?;
    Ok(ClipAdded { clip, snapshot })
}

/// What the timeline draws in a clip of this file: thumbnails (file paths the window may read) and peaks.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub thumbs: Vec<String>,
    pub every: f64,
    pub peaks: Vec<f32>,
    pub peaks_per_second: u32,
}

const PEAKS_PER_SECOND: u32 = 20;

/// Makes (once, then keeps in the app's cache) a file's thumbnails and sound peaks.
#[tauri::command]
pub async fn media_preview(app: tauri::AppHandle, s: State<'_, Shared>, id: String) -> Answer<Preview> {
    use tauri::Manager;
    use tl_media::preview;
    use tl_project::MediaKind;
    let media = lock(&s)
        .media(&id)
        .ok_or_else(|| format!("there is no media {id}"))?;
    let path = PathBuf::from(media.path.clone().ok_or("this file has no place on disk")?);
    // The cache folder is named by the media id, which the app makes (letters and digits only).
    if !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("bad media id".into());
    }
    let cache = home(&app)?.join("cache").join(&id);
    let every = preview::thumb_every(media.duration.unwrap_or(1.0));
    let made = tauri::async_runtime::spawn_blocking(move || {
        let thumbs = match media.kind {
            MediaKind::Image => vec![path.clone()],
            MediaKind::Video => preview::thumbnails(&path, &cache.join("thumbs"), every).unwrap_or_default(),
            MediaKind::Audio => Vec::new(),
        };
        let peaks = if media.kind == MediaKind::Audio || (media.kind == MediaKind::Video && media.has_audio) {
            let saved = cache.join("peaks.json");
            match std::fs::read(&saved)
                .ok()
                .and_then(|b| serde_json::from_slice::<Vec<f32>>(&b).ok())
            {
                Some(p) => p,
                None => {
                    let p = preview::peaks(&path, PEAKS_PER_SECOND).unwrap_or_default();
                    let _ = std::fs::create_dir_all(&cache);
                    let _ = std::fs::write(&saved, serde_json::to_vec(&p).unwrap_or_default());
                    p
                }
            }
        } else {
            Vec::new()
        };
        (thumbs, peaks, cache)
    })
    .await
    .map_err(|e| e.to_string())?;
    let (thumbs, peaks, cache) = made;
    let _ = app.asset_protocol_scope().allow_directory(&cache, true);
    Ok(Preview {
        thumbs: thumbs.iter().map(|p| p.display().to_string()).collect(),
        every,
        peaks,
        peaks_per_second: PEAKS_PER_SECOND,
    })
}

/// Saves the frame on screen as a PNG where you chose (Save frame). Only .png files are written.
/// Freeze frame: the frame `at` seconds into a video, saved as a picture beside the app's data and added to
/// the library. Answers what import answers (the new picture is in `added`).
#[tauri::command]
pub async fn media_freeze(
    app: tauri::AppHandle,
    s: State<'_, Shared>,
    id: String,
    at: f64,
) -> Answer<Imported> {
    let media = lock(&s)
        .media(&id)
        .ok_or_else(|| format!("there is no media {id}"))?;
    let file = PathBuf::from(media.path.clone().ok_or("this file has no place on disk")?);
    let stem = file
        .file_stem()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "clip".into());
    let dir = home(&app)?.join("frames");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let label = format!(
        "{:02}.{:02}.{:02}",
        (at / 60.0) as u32,
        at as u32 % 60,
        ((at.fract()) * 100.0) as u32
    );
    let mut out = dir.join(format!("Freeze {stem} {label}.png"));
    let mut n = 2;
    while out.exists() {
        out = dir.join(format!("Freeze {stem} {label} ({n}).png"));
        n += 1;
    }
    let probes = tauri::async_runtime::spawn_blocking(move || -> Result<_, String> {
        tl_media::preview::frame_at(&file, at, &out).map_err(|e| e.to_string())?;
        Ok(session::probe_all(
            &Ffprobe::default(),
            &[out.display().to_string()],
        ))
    })
    .await
    .map_err(|e| e.to_string())??;
    let imported = lock(&s).import(probes)?;
    share_media(&app, &imported.snapshot);
    Ok(imported)
}

/// Whether `name` is a plain file name for a made sound: letters, digits, spaces and `&-.()`, ending in .wav.
fn sound_name_ok(name: &str) -> bool {
    name.len() <= 80
        && name.to_ascii_lowercase().ends_with(".wav")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_alphanumeric() || " &-.()".contains(c))
}

/// Whether `wav` is a WAV file of a sensible size (a made sound effect is a few seconds long).
fn wav_ok(wav: &[u8]) -> bool {
    wav.len() > 44 && wav.len() <= 8 * 1024 * 1024 && wav.starts_with(b"RIFF") && &wav[8..12] == b"WAVE"
}

/// A sound effect the interface made (the library's Sound effects): saved as a WAV beside the app's data,
/// so the export can read it, and added to the library. Answers what import answers.
#[tauri::command]
pub async fn media_sound(
    app: tauri::AppHandle,
    s: State<'_, Shared>,
    name: String,
    wav: Vec<u8>,
) -> Answer<Imported> {
    if !sound_name_ok(&name) {
        return Err(format!("{name} is not a sound effect's name"));
    }
    if !wav_ok(&wav) {
        return Err("a sound effect is a WAV file of at most 8 MB".into());
    }
    let dir = home(&app)?.join("sounds");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let out = dir.join(&name);
    let probes = tauri::async_runtime::spawn_blocking(move || -> Result<_, String> {
        std::fs::write(&out, wav).map_err(|e| e.to_string())?;
        Ok(session::probe_all(
            &Ffprobe::default(),
            &[out.display().to_string()],
        ))
    })
    .await
    .map_err(|e| e.to_string())??;
    let imported = lock(&s).import(probes)?;
    share_media(&app, &imported.snapshot);
    Ok(imported)
}

/// Check timeline: the library files whose file is no longer where it was.
#[tauri::command]
pub fn media_missing(s: State<'_, Shared>) -> Vec<String> {
    lock(&s).missing_media()
}

/// The project's cover (JPEG bytes), if it has one.
#[tauri::command]
pub fn cover_get(s: State<'_, Shared>) -> Option<Vec<u8>> {
    lock(&s).cover()
}

/// Sets the project's cover (JPEG bytes), or with none takes it away.
#[tauri::command]
pub fn cover_set(s: State<'_, Shared>, jpeg: Option<Vec<u8>>) -> Answer<()> {
    lock(&s).set_cover(jpeg.as_deref())
}

/// Download cover: writes the cover to a .jpg file the person chose.
#[tauri::command]
pub fn cover_save(s: State<'_, Shared>, path: String) -> Answer<()> {
    let p = PathBuf::from(&path);
    if !p
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("jpg") || e.eq_ignore_ascii_case("jpeg"))
    {
        return Err("a cover is saved as a .jpg file".into());
    }
    let jpeg = lock(&s).cover().ok_or("this project has no cover")?;
    std::fs::write(&p, jpeg).map_err(|e| format!("could not save {path}: {e}"))
}

/// A subtitle file's text (.srt or .vtt, at most 5 MB, read as UTF-8 with any byte order mark taken off). The
/// interface reads its cues into captions.
#[tauri::command]
pub fn subtitles_read(path: String) -> Answer<String> {
    let p = PathBuf::from(&path);
    if !has_ext(&p, &["srt", "vtt"]) {
        return Err("captions are read from an .srt or .vtt file".into());
    }
    let size = std::fs::metadata(&p)
        .map_err(|e| format!("could not read {path}: {e}"))?
        .len();
    if size > 5 * 1024 * 1024 {
        return Err("this subtitle file is over 5 MB".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| format!("could not read {path}: {e}"))?;
    subtitles_text(&bytes).ok_or_else(|| {
        "this subtitle file is not saved as Unicode text (UTF-8 or UTF-16); save it as UTF-8 and import it again"
            .into()
    })
}

/// A subtitle file's bytes as text: UTF-16 by its byte order mark, else UTF-8 (none when it is neither, as an
/// older Arabic or Cyrillic code page would be, rather than garbled letters).
fn subtitles_text(bytes: &[u8]) -> Option<String> {
    let utf16 = |rest: &[u8], le: bool| {
        let units = rest.as_chunks::<2>().0.iter().map(|b| {
            if le {
                u16::from_le_bytes([b[0], b[1]])
            } else {
                u16::from_be_bytes([b[0], b[1]])
            }
        });
        char::decode_utf16(units).collect::<Result<String, _>>().ok()
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, true),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, false),
        _ => std::str::from_utf8(bytes)
            .ok()
            .map(|t| t.trim_start_matches('\u{feff}').to_string()),
    }
}

/// Export SRT: writes the captions the interface made into a .srt file the person chose.
#[tauri::command]
pub fn subtitles_save(path: String, text: String) -> Answer<()> {
    let p = PathBuf::from(&path);
    if !has_ext(&p, &["srt"]) {
        return Err("captions are saved as an .srt file".into());
    }
    std::fs::write(&p, text).map_err(|e| format!("could not save {path}: {e}"))
}

fn has_ext(p: &std::path::Path, list: &[&str]) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| list.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

#[tauri::command]
pub fn frame_save(path: String, png: Vec<u8>) -> Answer<()> {
    let p = PathBuf::from(&path);
    if !p.extension().is_some_and(|e| e.eq_ignore_ascii_case("png"))
        || !png.starts_with(&[0x89, b'P', b'N', b'G'])
    {
        return Err("a frame is saved as a .png file".into());
    }
    std::fs::write(&p, png).map_err(|e| format!("could not save {path}: {e}"))
}

#[tauri::command]
pub fn clip_remove(s: State<'_, Shared>, id: String) -> Answer<Snapshot> {
    lock(&s).apply(Command::RemoveClip { id })
}

/// Applies edits made by hand on the timeline (moves, trims) as one step: several become one batch, so
/// a single undo takes back a drag that also shifted the clips after it.
#[tauri::command]
pub fn edit(s: State<'_, Shared>, mut commands: Vec<Command>) -> Answer<Snapshot> {
    let command = match commands.len() {
        0 => return Ok(lock(&s).snapshot()),
        1 => commands.remove(0),
        _ => Command::Batch { commands },
    };
    lock(&s).apply(command)
}

#[tauri::command]
pub fn undo(s: State<'_, Shared>) -> Answer<Snapshot> {
    lock(&s).undo()
}

#[tauri::command]
pub fn redo(s: State<'_, Shared>) -> Answer<Snapshot> {
    lock(&s).redo()
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_and_saves_only_subtitle_files() {
        let dir = std::env::temp_dir().join(format!("tl-subs-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let srt = dir.join("a.srt");
        let path = srt.to_string_lossy().to_string();
        let cue = "1\n00:00:00,000 --> 00:00:01,000\nHi\n";
        super::subtitles_save(path.clone(), cue.into()).unwrap();
        std::fs::write(&srt, format!("\u{feff}{cue}")).unwrap();
        assert_eq!(super::subtitles_read(path).unwrap(), cue);
        let txt = dir.join("a.txt").to_string_lossy().to_string();
        assert!(super::subtitles_save(txt.clone(), "x".into()).is_err());
        assert!(super::subtitles_read(txt).is_err());
        let vtt = dir.join("a.vtt").to_string_lossy().to_string();
        assert!(super::subtitles_save(vtt, "x".into()).is_err());
        // UTF-16 by its byte order mark; text in an old code page is refused, not garbled
        let mut le = vec![0xFF, 0xFE];
        le.extend("سڵاو".encode_utf16().flat_map(u16::to_le_bytes));
        assert_eq!(super::subtitles_text(&le).as_deref(), Some("سڵاو"));
        assert_eq!(super::subtitles_text(&[0xC7, 0xE1, 0xD3]), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reports_the_engine() {
        let info = super::app_info();
        assert_eq!(info.project_format, tl_project::FORMAT_VERSION);
        assert!(info.editor_tools > 0);
    }

    #[test]
    fn takes_only_plain_names_and_wav_files_for_made_sounds() {
        assert!(super::sound_name_ok("SFX Clicks & alerts (2).wav"));
        for bad in ["../x.wav", "a/b.wav", "x.exe", ".wav", "c:x.wav"] {
            assert!(!super::sound_name_ok(bad), "{bad}");
        }
        let mut wav = b"RIFF\0\0\0\0WAVE".to_vec();
        wav.resize(100, 0);
        assert!(super::wav_ok(&wav));
        assert!(!super::wav_ok(b"RIFF....WAVE"));
        assert!(!super::wav_ok(&[0; 100]));
    }
}
