//! Media in and out. Step 4 implements these with FFmpeg (probe, frame decoding on worker threads,
//! encoding of the final video); step 1 fixes the interface the rest of the app is written against.

use serde::{Deserialize, Serialize};
use std::path::Path;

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
}

/// Reading media files. Implemented over FFmpeg in step 4.
pub trait MediaReader {
    fn probe(&self, path: &Path) -> Result<Probe, MediaError>;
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
    fn knows_media_by_extension_in_any_case() {
        assert_eq!(kind_of(Path::new("talk.MP4")), Some("video"));
        assert_eq!(kind_of(Path::new("music.flac")), Some("audio"));
        assert_eq!(kind_of(Path::new("logo.svg")), Some("image"));
        assert_eq!(kind_of(Path::new("notes.txt")), None);
    }
}
