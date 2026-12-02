//! Export: renders the open project to an MP4 file with FFmpeg, one export at a time. The plan comes from
//! tl-render; this runs it in a work folder (the text files and the font beside it), tells the window how
//! far it is (`export-progress`, 0..1) and when it ends (`export-done`), and can stop it.

use crate::commands::Shared;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tl_render::export::{ExportSettings, Format, plan};

/// The fonts text clips are drawn with: the interface's own, bold as the preview draws text (static cuts of
/// the variable fonts, since FFmpeg cannot pick a weight). Arabic-script text uses the second one.
const FONTS: [(&str, &[u8]); 2] = [
    (tl_render::export::FONT, include_bytes!("../fonts/Inter-Bold.ttf")),
    (
        tl_render::export::FONT_ARABIC,
        include_bytes!("../fonts/NotoSansArabic-Bold.ttf"),
    ),
];

/// The export that is running, if any.
#[derive(Debug, Default)]
pub struct Exporting {
    child: Mutex<Option<Child>>,
}

#[derive(Debug, Deserialize)]
pub struct Settings {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub crf: u32,
    /// Where to write it (the extension says the format).
    pub path: String,
    /// Only this part of the timeline (seconds from, to): "In to out".
    #[serde(default)]
    pub range: Option<(f64, f64)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Done {
    pub path: String,
    /// Null when it worked.
    pub error: Option<String>,
    pub cancelled: bool,
}

type Answer<T> = Result<T, String>;

/// Checks the settings the window sends (FFmpeg gets them as numbers, so they only need to be sane).
fn check(s: &Settings) -> Answer<()> {
    let even = |v: u32| (16..=8192).contains(&v) && v.is_multiple_of(2);
    if !even(s.width) || !even(s.height) {
        return Err("the size must be even and between 16 and 8192".into());
    }
    if !(1..=120).contains(&s.fps) || !(0..=51).contains(&s.crf) {
        return Err("bad frame rate or quality".into());
    }
    Format::from_path(&s.path).ok_or("the file must end in .mp4, .webm, .gif, .mp3 or .wav")?;
    Ok(())
}

#[tauri::command]
pub fn export_start(
    app: tauri::AppHandle,
    s: State<'_, Shared>,
    running: State<'_, Exporting>,
    settings: Settings,
) -> Answer<f64> {
    check(&settings)?;
    let mut slot = running.child.lock().unwrap_or_else(|e| e.into_inner());
    if slot.is_some() {
        return Err("an export is already running".into());
    }
    let project = s.lock().unwrap_or_else(|e| e.into_inner()).snapshot().project;
    if let Some((from, to)) = settings.range
        && !(from >= 0.0 && to > from && to.is_finite())
    {
        return Err("bad range".into());
    }
    let wanted = ExportSettings {
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
        crf: settings.crf,
        format: Format::from_path(&settings.path).unwrap_or(Format::Mp4),
    };
    // A range renders its part of the film with a margin (transitions there stay as in the film), then keeps the range.
    let plan = match settings.range {
        Some((from, to)) => tl_render::export::plan_range(&project, from, to, &settings.path, &wanted),
        None => plan(&project, &settings.path, &wanted),
    }
    .map_err(|e| e.to_string())?;
    // The work folder: the text files and the font, named as the plan's filter graph names them.
    let work = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("export");
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    for (name, bytes) in FONTS {
        std::fs::write(work.join(name), bytes).map_err(|e| e.to_string())?;
    }
    for (name, text) in &plan.files {
        std::fs::write(work.join(name), text).map_err(|e| e.to_string())?;
    }
    let mut child = tl_media::quiet("ffmpeg")
        .args(&plan.args)
        .current_dir(&work)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => {
                "FFmpeg is needed to export. Install it and make sure `ffmpeg` runs in a terminal."
                    .to_string()
            }
            _ => format!("FFmpeg could not start: {e}"),
        })?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    *slot = Some(child);
    drop(slot);

    let total = plan.duration;
    let path = settings.path.clone();
    std::thread::spawn(move || {
        // What went wrong, if anything (FFmpeg runs with `-v error`, so this is short).
        let errors = std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut e) = stderr {
                let _ = e.read_to_string(&mut text);
            }
            text
        });
        if let Some(out) = stdout {
            // `-progress pipe:1` writes key=value lines; out_time_us is how far it has got.
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(us) = line
                    .strip_prefix("out_time_us=")
                    .and_then(|v| v.trim().parse::<f64>().ok())
                {
                    let _ = app.emit("export-progress", (us / 1e6 / total).clamp(0.0, 1.0));
                }
            }
        }
        let errors = errors.join().unwrap_or_default();
        let running = app.state::<Exporting>();
        let child = running.child.lock().unwrap_or_else(|e| e.into_inner()).take();
        // Cancelling takes the child away first, so a missing child here means it was cancelled.
        let done = match child {
            None => Done {
                path: path.clone(),
                error: None,
                cancelled: true,
            },
            Some(mut c) => match c.wait() {
                Ok(st) if st.success() => Done {
                    path: path.clone(),
                    error: None,
                    cancelled: false,
                },
                _ => Done {
                    path: path.clone(),
                    error: Some(
                        errors
                            .lines()
                            .last()
                            .unwrap_or("FFmpeg stopped")
                            .trim()
                            .to_string(),
                    ),
                    cancelled: false,
                },
            },
        };
        if done.error.is_some() || done.cancelled {
            let _ = std::fs::remove_file(&path);
        }
        let _ = app.emit("export-done", done);
    });
    Ok(total)
}

#[tauri::command]
pub fn export_cancel(running: State<'_, Exporting>) {
    if let Some(mut child) = running.child.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_the_settings() {
        let ok = Settings {
            width: 1920,
            height: 1080,
            fps: 30,
            crf: 23,
            path: "C:/out/My video.MP4".into(),
            range: None,
        };
        assert!(check(&ok).is_ok());
        assert!(
            check(&Settings {
                width: 1921,
                ..ok_like(&ok)
            })
            .is_err()
        );
        assert!(
            check(&Settings {
                fps: 0,
                ..ok_like(&ok)
            })
            .is_err()
        );
        assert!(
            check(&Settings {
                path: "C:/out/x.exe".into(),
                ..ok_like(&ok)
            })
            .is_err()
        );
    }

    fn ok_like(s: &Settings) -> Settings {
        Settings {
            width: s.width,
            height: s.height,
            fps: s.fps,
            crf: s.crf,
            path: s.path.clone(),
            range: None,
        }
    }
}
