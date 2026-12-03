//! Teaching the brain from a video (Settings → Teach): a file on this computer, or a pasted link that the
//! Python helper (`link.download`, yt-dlp) fetches as a small copy, signed in with the user's browser when
//! they turned that on (the helper reads the sign-in for that fetch only; the app never sees it). The video
//! is studied with FFmpeg (its cuts, colour and sound) and the study becomes lessons for the user to review;
//! nothing is saved until they choose which to keep (`brain_learn`). A fetched copy is deleted once it is
//! studied. The window hears how far it is (`teach-progress`: the stage, and the download's percent) and can
//! stop it. Looking a link up can be stopped too, and gives up after [`LOOKUP_LIMIT`].
//!
//! Teaching it from the user's own edit (`teach_edit`) reads the project as it is in the session and gives
//! the habits it shows, reviewed the same way.
//!
//! Either can come with a prompt, what the user wants to learn ("its transitions and colour"): the AI chosen
//! in Settings → AI Models then reads the measured lessons with the prompt and writes a few more about it
//! (`tl_brain::asked`, the `writing` stage). If the AI can't, the measured lessons still come back, with a
//! note.

use crate::ai::{self, Ai};
use crate::brain;
use crate::commands::Shared as Session;
use crate::speech::{answer, send, start, stop};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::BufRead;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager, State};
use tl_brain::Source;
use tl_brain::edit::edit_lessons;
use tl_brain::lessons::{Lesson, VideoFacts, lessons};
use tl_media::study::{Pass, Study, study};
use tl_media::{Ffprobe, MediaError, MediaReader};

type Answer<T> = Result<T, String>;

/// How long looking a link up may take.
const LOOKUP_LIMIT: Duration = Duration::from_secs(45);

/// The teaching that is running, if any.
#[derive(Debug, Default)]
pub struct Teaching {
    busy: AtomicBool,
    cancel: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    /// The helper looking a link up, if one is.
    looking: Arc<Mutex<Option<Child>>>,
}

/// Clears `busy` however the teaching ends.
struct Busy<'a>(&'a AtomicBool);

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// What to learn from.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Material {
    File {
        path: String,
    },
    /// `browser`: whose sign-in to use for a video that needs one (only when the user turned it on).
    Link {
        url: String,
        #[serde(default)]
        browser: Option<String>,
    },
}

/// A studied video or edit: how it is called, where it came from, and the lessons to review (the AI's for the
/// prompt first). `note` says why the AI wrote none when it was asked to.
#[derive(Debug, Serialize)]
pub struct Taught {
    pub name: String,
    pub source: Source,
    pub lessons: Vec<Lesson>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// The prompt, if there is one worth asking about.
fn asked(prompt: Option<String>) -> Option<String> {
    prompt
        .map(|p| {
            p.trim()
                .chars()
                .take(tl_brain::asked::PROMPT_MOST)
                .collect::<String>()
        })
        .filter(|p| !p.is_empty())
}

/// The measured lessons with the AI's for the prompt in front of them, and a note when it wrote none. Stops
/// early (as "cancelled") when the teaching is cancelled.
async fn with_asked(
    ai: &Ai,
    prompt: &Option<String>,
    name: &str,
    measured: Vec<Lesson>,
    cancel: &AtomicBool,
) -> Answer<(Vec<Lesson>, Option<String>)> {
    let Some(prompt) = prompt else {
        return Ok((measured, None));
    };
    let (system, message) = tl_brain::asked::request(prompt, name, &measured);
    let work = std::pin::pin!(ai::write(ai, &system, &message));
    let watch = std::pin::pin!(async {
        while !cancel.load(Ordering::SeqCst) {
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    });
    let got = match futures_util::future::select(work, watch).await {
        futures_util::future::Either::Left((got, _)) => got,
        futures_util::future::Either::Right(_) => return Err("cancelled".into()),
    };
    let (mut lessons, note) = match got {
        Ok((answer, model)) => {
            let lessons = tl_brain::asked::parse(&answer, prompt, &model);
            let note = lessons
                .is_empty()
                .then(|| format!("{model} didn't write lessons for your prompt. Try asking in other words."));
            (lessons, note)
        }
        Err(why) => (
            vec![],
            Some(format!("The AI couldn't write lessons for your prompt: {why}")),
        ),
    };
    lessons.extend(measured);
    Ok((lessons, note))
}

fn facts(s: Study) -> VideoFacts {
    VideoFacts {
        duration: s.duration,
        studied: s.studied,
        width: s.width,
        height: s.height,
        cuts: s.cuts,
        brightness: s.brightness,
        saturation: s.saturation,
        warmth: s.warmth,
        has_audio: s.has_audio,
        loudness: s.loudness,
        silences: s.silences,
    }
}

/// Asks the helper one thing and waits for its answer (progress notices go to `progress`). The running helper
/// is kept in `slot` so Cancel can stop it; a missing child afterwards means it was cancelled.
fn ask(
    slot: &Mutex<Option<Child>>,
    method: &str,
    params: Value,
    progress: impl FnMut(&Value),
) -> Answer<Value> {
    let (out, err) = {
        let mut held = slot.lock().unwrap_or_else(|e| e.into_inner());
        let mut child = start()?;
        send(&mut child, method, params)?;
        let out = child.stdout.take();
        let err = child.stderr.take();
        *held = Some(child);
        (out, err)
    };
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut e) = err {
            let _ = std::io::Read::read_to_string(&mut e, &mut text);
        }
        text
    });
    let got = out.and_then(|o| answer(std::io::BufReader::new(o).lines().map_while(Result::ok), progress));
    let errors = errors.join().unwrap_or_default();
    let Some(mut child) = slot.lock().unwrap_or_else(|e| e.into_inner()).take() else {
        return Err("cancelled".into());
    };
    let _ = child.wait();
    got.unwrap_or_else(|| {
        let why = errors.lines().last().unwrap_or("").trim().to_string();
        Err(if why.is_empty() {
            "the helper stopped".into()
        } else {
            why
        })
    })
}

/// Where fetched copies go (in the app's data folder; each is deleted once studied).
fn downloads(app: &tauri::AppHandle) -> Answer<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("brain")
        .join("downloads"))
}

/// What a pasted link is (its title, creator, length, size, licence and picture), without fetching it.
#[tauri::command]
pub async fn teach_link_info(t: State<'_, Teaching>, url: String, browser: Option<String>) -> Answer<Value> {
    let slot = t.looking.clone();
    tauri::async_runtime::spawn_blocking(move || {
        // a watchdog stops a lookup that takes too long (a hung site or network)
        let done = Arc::new(AtomicBool::new(false));
        let late = Arc::new(AtomicBool::new(false));
        let watch = {
            let (slot, done, late) = (slot.clone(), done.clone(), late.clone());
            std::thread::spawn(move || {
                let started = Instant::now();
                while !done.load(Ordering::SeqCst) {
                    if started.elapsed() > LOOKUP_LIMIT {
                        if let Some(mut child) = slot.lock().unwrap_or_else(|e| e.into_inner()).take() {
                            late.store(true, Ordering::SeqCst);
                            stop(&mut child);
                        }
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(200));
                }
            })
        };
        let got = ask(
            &slot,
            "link.info",
            json!({ "url": url, "browser": browser }),
            |_| {},
        );
        done.store(true, Ordering::SeqCst);
        let _ = watch.join();
        if late.load(Ordering::SeqCst) {
            return Err("That site took too long to answer. Try again, or check the link.".into());
        }
        got
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The lessons the open project gives: the user's own habits, for them to review.
#[tauri::command]
pub async fn teach_edit(
    b: State<'_, brain::Shared>,
    s: State<'_, Session>,
    ai: State<'_, Ai>,
    t: State<'_, Teaching>,
    prompt: Option<String>,
) -> Answer<Taught> {
    if b.paused()? {
        return Err("Learning is paused. Turn it on to teach the brain.".into());
    }
    let project = s.lock().unwrap_or_else(|e| e.into_inner()).snapshot().project;
    let source = Source::Edit {
        project: project.name.clone(),
    };
    let mut lessons = edit_lessons(&project);
    b.mark_known(&mut lessons, &source)?;
    let prompt = asked(prompt);
    t.cancel.store(false, Ordering::SeqCst);
    // with nothing measured yet there is nothing for the AI to read
    let (lessons, note) = if lessons.is_empty() {
        (lessons, None)
    } else {
        with_asked(&ai, &prompt, &project.name, lessons, &t.cancel).await?
    };
    Ok(Taught {
        name: project.name,
        source,
        lessons,
        prompt,
        note,
    })
}

/// Studies a video and returns the lessons it gives, for the user to review.
#[tauri::command]
pub async fn teach_study(
    app: tauri::AppHandle,
    b: State<'_, brain::Shared>,
    t: State<'_, Teaching>,
    ai: State<'_, Ai>,
    material: Material,
    prompt: Option<String>,
) -> Answer<Taught> {
    if b.paused()? {
        return Err("Learning is paused. Turn it on to teach the brain.".into());
    }
    if t.busy.swap(true, Ordering::SeqCst) {
        return Err("The brain is already learning from a video.".into());
    }
    let _busy = Busy(&t.busy);
    t.cancel.store(false, Ordering::SeqCst);
    let emit = |stage: &str, percent: Option<f64>| {
        let _ = app.emit("teach-progress", json!({ "stage": stage, "percent": percent }));
    };

    // the file to study, and whether it is a copy to delete afterwards
    let (file, name, source, copy) = match material {
        Material::File { path } => {
            let file = PathBuf::from(&path);
            if !file.is_file() {
                return Err("That video is not on this computer any more.".into());
            }
            let name = file
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or(path);
            (file, name.clone(), Source::Video { name }, false)
        }
        Material::Link { url, browser } => {
            emit("download", Some(0.0));
            let dir = downloads(&app)?;
            // what a cancelled or failed fetch left behind (only one teaching runs at a time)
            let _ = std::fs::remove_dir_all(&dir);
            let progress = app.clone();
            let slot = t.child.clone();
            let got = tauri::async_runtime::spawn_blocking({
                let dir = dir.to_string_lossy().to_string();
                let url = url.clone();
                move || {
                    ask(
                        &slot,
                        "link.download",
                        json!({ "url": url, "dir": dir, "browser": browser }),
                        |p| {
                            let _ = progress.emit("teach-progress", p.clone());
                        },
                    )
                }
            })
            .await
            .map_err(|e| e.to_string())??;
            let path = got["path"]
                .as_str()
                .ok_or("the helper did not say where the video is")?;
            let title = got["title"].as_str().map(str::to_string);
            (
                PathBuf::from(path),
                title.clone().unwrap_or_else(|| url.clone()),
                Source::Link { url, title },
                true,
            )
        }
    };

    let cancel = t.cancel.clone();
    let studied_file = file.clone();
    let progress = app.clone();
    let studied = tauri::async_runtime::spawn_blocking(move || -> Answer<Study> {
        let probe = Ffprobe::default()
            .probe(&studied_file)
            .map_err(|e| e.to_string())?;
        if probe.width.is_none() && !probe.has_audio {
            return Err("That file has no picture or sound to learn from.".into());
        }
        study("ffmpeg", &studied_file, &probe, &cancel, |pass| {
            let stage = match pass {
                Pass::Picture => "picture",
                Pass::Sound => "sound",
            };
            let _ = progress.emit("teach-progress", json!({ "stage": stage, "percent": null }));
        })
        .map_err(|e| match e {
            MediaError::Cancelled => "cancelled".to_string(),
            e => e.to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string());
    if copy {
        forget(&file);
    }
    let mut lessons = lessons(&facts(studied??), &name);
    b.mark_known(&mut lessons, &source)?;
    let prompt = asked(prompt);
    if prompt.is_some() && !lessons.is_empty() {
        emit("writing", None);
    }
    let (lessons, note) = if lessons.is_empty() {
        (lessons, None)
    } else {
        with_asked(&ai, &prompt, &name, lessons, &t.cancel).await?
    };
    Ok(Taught {
        name,
        source,
        lessons,
        prompt,
        note,
    })
}

/// Deletes a fetched copy (and anything yt-dlp left beside it with the same name).
fn forget(file: &Path) {
    let _ = std::fs::remove_file(file);
    if let (Some(dir), Some(stem)) = (file.parent(), file.file_stem()) {
        let stem = stem.to_string_lossy().to_string();
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if e.file_name().to_string_lossy().starts_with(&stem) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

/// Stops the teaching that is running (looking a link up, the download or the study).
#[tauri::command]
pub fn teach_cancel(t: State<'_, Teaching>) {
    t.cancel.store(true, Ordering::SeqCst);
    for slot in [&t.child, &t.looking] {
        if let Some(mut child) = slot.lock().unwrap_or_else(|e| e.into_inner()).take() {
            stop(&mut child);
        }
    }
}
