//! The open project. The shell holds one [`Session`]: the project in an [`Editor`] (undo and redo) and
//! the file it lives in. Like CapCut, there is no Save: every change is written to disk at once
//! (to a temporary file, then renamed over the old one, so a crash never leaves half a project).
//! New projects live in the app's projects folder; a project opened from elsewhere is saved where it is.
//!
//! Nothing here knows about Tauri, so it is tested as plain Rust; `commands.rs` only passes calls on.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tl_commands::{Command, Editor, Origin};
use tl_media::{MediaError, MediaReader, Probe};
use tl_project::{Clip, MAIN_TRACK, Media, MediaKind, Project};

/// How long a picture lasts when it is put on the timeline (seconds).
pub const IMAGE_SECONDS: f64 = 5.0;

/// What the interface needs to draw the editor after any change.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub project: Project,
    pub path: String,
    pub can_undo: bool,
    pub can_redo: bool,
    /// When the project was last written to disk (milliseconds since 1970).
    pub saved_at: Option<u64>,
}

/// A project in the main menu's Recent projects.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recent {
    pub path: String,
    pub name: String,
    /// When its file last changed (milliseconds since 1970).
    pub updated: u64,
}

/// The largest cover kept (bytes).
const COVER_MAX: usize = 4 << 20;

/// Whether bytes are a JPEG picture (they start with its marker).
pub fn is_jpeg(b: &[u8]) -> bool {
    b.starts_with(&[0xFF, 0xD8, 0xFF])
}

/// How many projects Recent projects lists, and how many opened files it remembers.
const RECENT: usize = 8;

/// The projects worked on lately, newest first: those opened from anywhere (remembered in
/// `recent-projects.txt`) and those in the app's projects folder. Files that are gone or unreadable are left out.
pub fn recent(home: &Path) -> Vec<Recent> {
    let mut paths: Vec<PathBuf> = fs::read_to_string(home.join("recent-projects.txt"))
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| PathBuf::from(l.trim()))
        .collect();
    if let Ok(dir) = fs::read_dir(home.join("projects")) {
        paths.extend(
            dir.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x == "json")),
        );
    }
    let mut seen = std::collections::HashSet::new();
    let mut dated: Vec<(u64, PathBuf)> = paths
        .into_iter()
        .filter(|p| seen.insert(p.clone()))
        .filter_map(|p| Some((millis(fs::metadata(&p).and_then(|m| m.modified()).ok()?), p)))
        .collect();
    dated.sort_by_key(|(t, _)| std::cmp::Reverse(*t));
    // Newest first, and only as many files read as the list shows.
    dated
        .into_iter()
        .filter_map(|(updated, p)| {
            let project = Project::from_json(&fs::read_to_string(&p).ok()?).ok()?;
            Some(Recent {
                path: p.display().to_string(),
                name: project.name,
                updated,
            })
        })
        .take(RECENT)
        .collect()
}

/// What an import did: the new state, and the files it could not take, with the reason.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub snapshot: Snapshot,
    pub added: Vec<String>,
    pub skipped: Vec<Skipped>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Skipped {
    pub name: String,
    pub reason: String,
}

#[derive(Debug)]
pub struct Session {
    editor: Editor,
    path: PathBuf,
    saved_at: Option<u64>,
    /// The app's own folder: `projects/` and the note of the last project opened.
    home: PathBuf,
}

impl Session {
    /// Opens the last project used, or starts a new one when there is none (or it can no longer be read).
    pub fn start(home: &Path) -> Self {
        let last = fs::read_to_string(home.join("last-project.txt")).ok();
        if let Some(path) = last.map(|s| PathBuf::from(s.trim()))
            && let Ok(session) = Self::open(home, &path)
        {
            return session;
        }
        Self::create(home).unwrap_or_else(|_| Self {
            // The folder cannot be written: keep working in memory, and say so on the first change.
            editor: Editor::new(Project::new(new_id(), "Untitled project")),
            path: home.join("projects").join("untitled.json"),
            saved_at: None,
            home: home.to_path_buf(),
        })
    }

    /// Starts a new, empty project in the app's projects folder.
    pub fn create(home: &Path) -> Result<Self, String> {
        let id = new_id();
        let mut session = Self {
            editor: Editor::new(Project::new(&id, "Untitled project")),
            path: home.join("projects").join(format!("{id}.json")),
            saved_at: None,
            home: home.to_path_buf(),
        };
        session.save()?;
        Ok(session)
    }

    /// Opens a project file; later changes are saved back to it.
    pub fn open(home: &Path, path: &Path) -> Result<Self, String> {
        let text = fs::read_to_string(path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
        let project = Project::from_json(&text).map_err(|e| e.to_string())?;
        let saved_at = fs::metadata(path).and_then(|m| m.modified()).ok().map(millis);
        let session = Self {
            editor: Editor::new(project),
            path: path.to_path_buf(),
            saved_at,
            home: home.to_path_buf(),
        };
        session.remember();
        Ok(session)
    }

    /// A file in the library.
    pub fn media(&self, id: &str) -> Option<Media> {
        self.editor.project.media(id).cloned()
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            project: self.editor.project.clone(),
            path: self.path.display().to_string(),
            can_undo: self.editor.can_undo(),
            can_redo: self.editor.can_redo(),
            saved_at: self.saved_at,
        }
    }

    /// The ids of library files whose file cannot be found (moved or deleted since they were imported).
    pub fn missing_media(&self) -> Vec<String> {
        self.editor
            .project
            .media
            .iter()
            .filter(|m| m.path.as_deref().is_some_and(|p| !Path::new(p).exists()))
            .map(|m| m.id.clone())
            .collect()
    }

    /// The project's cover (a JPEG, as the web editor's), kept beside its file: `name.cover.jpg`.
    fn cover_path(&self) -> PathBuf {
        self.path.with_extension("cover.jpg")
    }

    /// The cover's bytes, if the project has one.
    pub fn cover(&self) -> Option<Vec<u8>> {
        fs::read(self.cover_path()).ok().filter(|b| is_jpeg(b))
    }

    /// Sets the cover (a JPEG of at most 4 MB), or with None takes it away.
    pub fn set_cover(&self, jpeg: Option<&[u8]>) -> Result<(), String> {
        let at = self.cover_path();
        match jpeg {
            None => match fs::remove_file(&at) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    Err(format!("could not remove the cover: {e}"))
                }
                _ => Ok(()),
            },
            Some(b) if !is_jpeg(b) || b.len() > COVER_MAX => {
                Err("a cover is a JPEG picture of at most 4 MB".into())
            }
            Some(b) => {
                let tmp = at.with_extension("jpg.tmp");
                fs::write(&tmp, b)
                    .and_then(|_| fs::rename(&tmp, &at))
                    .map_err(|e| format!("could not save the cover: {e}"))
            }
        }
    }

    /// Writes a copy of the project somewhere else ("Save a copy…"). The session keeps its own file.
    pub fn save_copy(&self, to: &Path) -> Result<(), String> {
        write_atomic(to, &self.editor.project.to_json())
    }

    /// Applies one change by hand and saves.
    pub fn apply(&mut self, command: Command) -> Result<Snapshot, String> {
        self.editor
            .apply(command, Origin::You)
            .map_err(|e| e.to_string())?;
        self.save()?;
        Ok(self.snapshot())
    }

    pub fn undo(&mut self) -> Result<Snapshot, String> {
        if self.editor.undo() {
            self.save()?;
        }
        Ok(self.snapshot())
    }

    pub fn redo(&mut self) -> Result<Snapshot, String> {
        if self.editor.redo() {
            self.save()?;
        }
        Ok(self.snapshot())
    }

    /// Adds files to the media library. `probes` holds what the media reader found for each path (read
    /// before taking the session's lock, since reading can take a while). Files already in the library
    /// and files of unknown kinds are skipped; each addition is its own step, so undo takes back one file.
    pub fn import(&mut self, probes: Vec<(PathBuf, Result<Probe, MediaError>)>) -> Result<Imported, String> {
        let mut added = Vec::new();
        let mut skipped = Vec::new();
        for (path, probe) in probes {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.display().to_string());
            let skip = |reason: &str| Skipped {
                name: name.clone(),
                reason: reason.into(),
            };
            let Some(kind) = media_kind(&path) else {
                skipped.push(skip("this kind of file is not supported"));
                continue;
            };
            let at = path.display().to_string();
            if self
                .editor
                .project
                .media
                .iter()
                .any(|m| m.path.as_deref() == Some(&at))
            {
                skipped.push(skip("already in the library"));
                continue;
            }
            let probe = match probe {
                Ok(p) => p,
                // Without FFmpeg a picture still works; video and sound need their length.
                Err(MediaError::NoFfmpeg) if kind == MediaKind::Image => Probe {
                    duration: None,
                    width: None,
                    height: None,
                    fps: None,
                    has_audio: false,
                },
                Err(e) => {
                    skipped.push(skip(&e.to_string()));
                    continue;
                }
            };
            let media = Media {
                id: new_id(),
                name: name.clone(),
                kind,
                duration: if kind == MediaKind::Image {
                    None
                } else {
                    probe.duration
                },
                path: Some(at),
                width: probe.width,
                height: probe.height,
                has_audio: kind == MediaKind::Audio || probe.has_audio,
            };
            self.editor
                .apply(Command::AddMedia { media, index: None }, Origin::You)
                .map_err(|e| e.to_string())?;
            added.push(name);
        }
        if !added.is_empty() {
            self.save()?;
        }
        Ok(Imported {
            snapshot: self.snapshot(),
            added,
            skipped,
        })
    }

    /// Puts a library item at the end of its track: pictures and video on the main track, sound on the
    /// audio track. Returns the new clip's id with the new state.
    pub fn add_clip(&mut self, media_id: &str) -> Result<(String, Snapshot), String> {
        let p = &self.editor.project;
        let media = p
            .media(media_id)
            .ok_or_else(|| format!("there is no media {media_id}"))?;
        let track = match media.kind {
            MediaKind::Audio => p
                .tracks
                .iter()
                .find(|t| t.kind == tl_project::TrackKind::Audio)
                .map(|t| t.id.clone())
                .ok_or("this project has no audio track")?,
            _ => MAIN_TRACK.to_string(),
        };
        let dur = media.duration.filter(|d| *d > 0.0).unwrap_or(IMAGE_SECONDS);
        let clip = Clip {
            id: new_id(),
            start: p.track_end(&track),
            track,
            dur,
            source_in: 0.0,
            media: Some(media.id.clone()),
            text: None,
            keyframes: Default::default(),
            look: Default::default(),
        };
        let id = clip.id.clone();
        let snapshot = self.apply(Command::AddClip { clip })?;
        Ok((id, snapshot))
    }

    fn save(&mut self) -> Result<(), String> {
        write_atomic(&self.path, &self.editor.project.to_json())?;
        self.saved_at = Some(millis(SystemTime::now()));
        self.remember();
        Ok(())
    }

    /// Notes which project to reopen next time, and puts it first in the recent list (best effort: a
    /// failure only means starting fresh).
    fn remember(&self) {
        let _ = fs::create_dir_all(&self.home);
        let me = self.path.display().to_string();
        let _ = fs::write(self.home.join("last-project.txt"), &me);
        let file = self.home.join("recent-projects.txt");
        let old = fs::read_to_string(&file).unwrap_or_default();
        if old.lines().next() == Some(me.as_str()) {
            return; // already first: every save comes here
        }
        let mut list = vec![me.as_str()];
        list.extend(old.lines().filter(|l| *l != me && !l.trim().is_empty()));
        list.truncate(RECENT);
        let _ = fs::write(file, list.join("\n"));
    }
}

/// Reads each file with the media reader (outside any lock: this runs FFmpeg).
pub fn probe_all(reader: &dyn MediaReader, paths: &[String]) -> Vec<(PathBuf, Result<Probe, MediaError>)> {
    paths
        .iter()
        .map(PathBuf::from)
        .map(|p| {
            let probe = if media_kind(&p).is_some() {
                reader.probe(&p)
            } else {
                Err(MediaError::Unreadable(p.display().to_string()))
            };
            (p, probe)
        })
        .collect()
}

fn media_kind(path: &Path) -> Option<MediaKind> {
    match tl_media::kind_of(path)? {
        "video" => Some(MediaKind::Video),
        "audio" => Some(MediaKind::Audio),
        _ => Some(MediaKind::Image),
    }
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("could not save {}: {e}", path.display());
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(fail)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(fail)?;
    fs::rename(&tmp, path).map_err(fail)
}

fn millis(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// A short id, unique within this computer: the time in microseconds and a counter, in base 36.
pub fn new_id() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let n = millis(SystemTime::now()) * 1000 + COUNTER.fetch_add(1, Ordering::Relaxed) % 1000;
    let mut n = n;
    let mut s = Vec::new();
    while n > 0 {
        s.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
    }
    s.reverse();
    String::from_utf8(s).expect("ascii")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cutcat-session-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn video(seconds: f64) -> Result<Probe, MediaError> {
        Ok(Probe {
            duration: Some(seconds),
            width: Some(1920),
            height: Some(1080),
            fps: Some(30.0),
            has_audio: true,
        })
    }

    #[test]
    fn a_new_project_is_saved_at_once_and_reopened_next_time() {
        let home = home("reopen");
        let first = Session::start(&home);
        assert!(Path::new(&first.snapshot().path).exists());
        assert!(first.snapshot().saved_at.is_some());
        let again = Session::start(&home);
        assert_eq!(again.snapshot().project.id, first.snapshot().project.id);
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn imports_media_puts_it_on_the_timeline_and_undoes() {
        let home = home("import");
        let mut s = Session::create(&home).unwrap();
        let got = s
            .import(vec![
                (PathBuf::from("C:/clips/talk.mp4"), video(4.0)),
                (PathBuf::from("C:/clips/song.mp3"), video(30.0)),
                (PathBuf::from("C:/clips/logo.png"), Err(MediaError::NoFfmpeg)),
                (
                    PathBuf::from("C:/clips/notes.txt"),
                    Err(MediaError::Unreadable("notes.txt".into())),
                ),
                (PathBuf::from("C:/clips/broken.mov"), Err(MediaError::NoFfmpeg)),
            ])
            .unwrap();
        assert_eq!(got.added, ["talk.mp4", "song.mp3", "logo.png"]);
        assert_eq!(got.skipped.len(), 2);
        // the same file again is skipped
        let again = s
            .import(vec![(PathBuf::from("C:/clips/talk.mp4"), video(4.0))])
            .unwrap();
        assert!(again.added.is_empty());

        let media = got.snapshot.project.media.clone();
        let (_, snap) = s.add_clip(&media[0].id).unwrap();
        let (_, snap2) = s.add_clip(&media[2].id).unwrap();
        let main: Vec<_> = snap2
            .project
            .clips
            .iter()
            .filter(|c| c.track == MAIN_TRACK)
            .collect();
        assert_eq!((main[0].start, main[0].dur), (0.0, 4.0));
        assert_eq!((main[1].start, main[1].dur), (4.0, IMAGE_SECONDS));
        assert!(snap.can_undo);
        let (_, snap3) = s.add_clip(&media[1].id).unwrap();
        assert!(
            snap3
                .project
                .clips
                .iter()
                .any(|c| c.track == "a1" && c.start == 0.0)
        );

        // what is on disk matches, and undo is saved too
        let undone = s.undo().unwrap();
        assert_eq!(undone.project.clips.len(), 2);
        assert!(undone.can_redo);
        let on_disk = Project::from_json(&fs::read_to_string(&undone.path).unwrap()).unwrap();
        assert_eq!(on_disk, undone.project);
        assert_eq!(s.redo().unwrap().project.clips.len(), 3);
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn opens_a_project_file_and_saves_a_copy() {
        let home = home("open");
        let s = Session::create(&home).unwrap();
        let copy = home.join("elsewhere").join("copy.json");
        s.save_copy(&copy).unwrap();
        let opened = Session::open(&home, &copy).unwrap();
        assert_eq!(opened.snapshot().project, s.snapshot().project);
        assert_eq!(opened.snapshot().path, copy.display().to_string());
        assert!(Session::open(&home, &home.join("missing.json")).is_err());
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn lists_recent_projects_newest_first_and_leaves_out_gone_ones() {
        let home = home("recent");
        let mut a = Session::create(&home).unwrap();
        a.apply(Command::Rename { name: "First".into() }).unwrap();
        let other = home.join("elsewhere").join("film.json");
        a.save_copy(&other).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        let mut b = Session::open(&home, &other).unwrap();
        b.apply(Command::Rename {
            name: "Opened".into(),
        })
        .unwrap();
        let names: Vec<_> = recent(&home).into_iter().map(|r| r.name).collect();
        assert_eq!(names, ["Opened", "First"]);
        fs::remove_file(&other).unwrap();
        let left = recent(&home);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].path, a.snapshot().path);
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn keeps_a_cover_beside_the_project_and_takes_it_away() {
        let home = home("cover");
        let s = Session::create(&home).unwrap();
        assert_eq!(s.cover(), None);
        assert!(s.set_cover(Some(b"not a picture")).is_err());
        let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];
        s.set_cover(Some(&jpeg)).unwrap();
        assert_eq!(s.cover().as_deref(), Some(&jpeg[..]));
        assert!(s.path.with_extension("cover.jpg").exists());
        s.set_cover(None).unwrap();
        assert_eq!(s.cover(), None);
        s.set_cover(None).unwrap(); // none to take away: fine
        assert!(s.missing_media().is_empty());
    }

    #[test]
    fn ids_do_not_repeat() {
        let ids: std::collections::HashSet<_> = (0..500).map(|_| new_id()).collect();
        assert_eq!(ids.len(), 500);
    }
}
