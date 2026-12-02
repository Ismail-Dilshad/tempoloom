//! Media in and out with FFmpeg. Probing runs `ffprobe` (step 2); frame decoding on worker threads and
//! encoding of the final video arrive in step 4.

pub mod preview;
pub mod study;

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// What a media file holds.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Probe {
    pub duration: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub has_audio: bool,
}

/// An export preset: what the encoder makes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExportSettings {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub codec: Codec,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Codec {
    H264,
    Hevc,
    Av1,
    ProRes,
}

#[derive(Debug, thiserror::Error)]
pub enum MediaError {
    #[error("FFmpeg is not installed or not found")]
    NoFfmpeg,
    #[error("could not read {0}")]
    Unreadable(String),
    #[error("reading {0} took too long")]
    TimedOut(String),
    #[error("cancelled")]
    Cancelled,
}

/// Reading media files. Implemented over FFmpeg in step 4.
pub trait MediaReader {
    fn probe(&self, path: &Path) -> Result<Probe, MediaError>;
}

/// Reads media with the `ffprobe` program from FFmpeg (found on the PATH, or at `program`).
#[derive(Debug, Clone)]
pub struct Ffprobe {
    pub program: String,
    pub timeout: Duration,
}

impl Default for Ffprobe {
    fn default() -> Self {
        Self {
            program: "ffprobe".into(),
            timeout: Duration::from_secs(20),
        }
    }
}

/// A command that opens no console window on Windows (the app has none, so one would flash up).
pub fn quiet(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

impl MediaReader for Ffprobe {
    fn probe(&self, path: &Path) -> Result<Probe, MediaError> {
        let name = path.display().to_string();
        // A fixed argument list: the path is one argument, never parsed by a shell.
        let mut child = quiet(&self.program)
            .args([
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
            ])
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| MediaError::NoFfmpeg)?;
        let started = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) if started.elapsed() > self.timeout => {
                    let _ = child.kill();
                    return Err(MediaError::TimedOut(name));
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(20)),
                Err(_) => return Err(MediaError::Unreadable(name)),
            }
        }
        let out = child
            .wait_with_output()
            .map_err(|_| MediaError::Unreadable(name.clone()))?;
        if !out.status.success() {
            return Err(MediaError::Unreadable(name));
        }
        parse_ffprobe(&out.stdout).ok_or(MediaError::Unreadable(name))
    }
}

/// Reads ffprobe's JSON (`-show_format -show_streams`) into a [`Probe`].
pub fn parse_ffprobe(json: &[u8]) -> Option<Probe> {
    let v: serde_json::Value = serde_json::from_slice(json).ok()?;
    let streams = v.get("streams")?.as_array()?;
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"].as_i64().unwrap_or(0) == 0);
    let num = |x: &serde_json::Value| x.as_str().and_then(|s| s.parse::<f64>().ok()).or(x.as_f64());
    let rate = |x: &serde_json::Value| {
        let (a, b) = x.as_str()?.split_once('/')?;
        let (a, b) = (a.parse::<f64>().ok()?, b.parse::<f64>().ok()?);
        (a > 0.0 && b > 0.0).then_some(a / b)
    };
    let duration = num(&v["format"]["duration"]).filter(|d| d.is_finite() && *d > 0.0);
    Some(Probe {
        duration,
        width: video.and_then(|s| s["width"].as_u64()).map(|w| w as u32),
        height: video.and_then(|s| s["height"].as_u64()).map(|h| h as u32),
        fps: video.and_then(|s| rate(&s["avg_frame_rate"]).or_else(|| rate(&s["r_frame_rate"]))),
        has_audio: streams.iter().any(|s| s["codec_type"] == "audio"),
    })
}

/// The file extensions the importer accepts, by kind.
pub fn kind_of(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "mov" | "mkv" | "webm" | "m4v" | "avi" => Some("video"),
        "wav" | "mp3" | "m4a" | "aac" | "flac" | "ogg" => Some("audio"),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" => Some("image"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ffprobe_output() {
        let json = br#"{"streams":[
            {"codec_type":"video","width":1920,"height":1080,"avg_frame_rate":"30000/1001","disposition":{"attached_pic":0}},
            {"codec_type":"audio"}],"format":{"duration":"12.500000"}}"#;
        let p = parse_ffprobe(json).unwrap();
        assert_eq!((p.width, p.height, p.has_audio), (Some(1920), Some(1080), true));
        assert_eq!(p.duration, Some(12.5));
        assert!((p.fps.unwrap() - 29.97).abs() < 0.01);
        // a song with cover art: the picture is not a video stream
        let song = br#"{"streams":[{"codec_type":"audio"},{"codec_type":"video","width":500,"height":500,
            "disposition":{"attached_pic":1}}],"format":{"duration":"180"}}"#;
        let p = parse_ffprobe(song).unwrap();
        assert_eq!((p.width, p.has_audio, p.duration), (None, true, Some(180.0)));
        assert!(parse_ffprobe(b"not json").is_none());
    }

    #[test]
    fn probes_a_real_file_when_ffmpeg_is_installed() {
        let dir = std::env::temp_dir().join(format!("tl-media-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("tone.mp4");
        let made = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x240:rate=25:duration=1",
            ])
            .args(["-f", "lavfi", "-i", "sine=duration=1", "-shortest"])
            .arg(&file)
            .status();
        if !made.is_ok_and(|s| s.success()) {
            eprintln!("skipped: ffmpeg is not installed");
            return;
        }
        let p = Ffprobe::default().probe(&file).unwrap();
        assert_eq!((p.width, p.height, p.has_audio), (Some(320), Some(240), true));
        assert!((p.duration.unwrap() - 1.0).abs() < 0.1);
        assert!(matches!(
            Ffprobe::default().probe(&dir.join("missing.mp4")),
            Err(MediaError::Unreadable(_))
        ));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn knows_media_by_extension_in_any_case() {
        assert_eq!(kind_of(Path::new("talk.MP4")), Some("video"));
        assert_eq!(kind_of(Path::new("music.flac")), Some("audio"));
        assert_eq!(kind_of(Path::new("logo.svg")), Some("image"));
        assert_eq!(kind_of(Path::new("notes.txt")), None);
    }
}
