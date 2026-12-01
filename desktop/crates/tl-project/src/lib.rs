//! The project model: what a Tempoloom project is, independent of how it is shown or edited.
//!
//! A project has tracks (lanes on the timeline) and clips placed on them. Times are seconds as `f64`.
//! The model is plain data (serde) so the UI, the command bus, the AI and saved files all share it.
//! `project.json` carries a `version`; [`Project::from_json`] upgrades older files.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The `project.json` format this build writes.
pub const FORMAT_VERSION: u32 = 1;

/// A stable identifier (short, random, unique within a project).
pub type Id = String;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Project {
    pub version: u32,
    pub id: Id,
    pub name: String,
    /// Frame size in pixels.
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub tracks: Vec<Track>,
    pub clips: Vec<Clip>,
    #[serde(default)]
    pub media: Vec<Media>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrackKind {
    Video,
    Audio,
    Text,
    Overlay,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: Id,
    pub kind: TrackKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub muted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    pub id: Id,
    pub track: Id,
    /// Where it starts on the timeline, and how long it lasts (seconds).
    pub start: f64,
    pub dur: f64,
    /// Where it starts in its source file (seconds).
    #[serde(default)]
    pub source_in: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media: Option<Id>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Animated properties: name → keyframes in clip time.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub keyframes: BTreeMap<String, Vec<Keyframe>>,
}

impl Clip {
    pub fn end(&self) -> f64 {
        self.start + self.dur
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Keyframe {
    /// Seconds from the clip's start.
    pub t: f64,
    pub v: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Video,
    Audio,
    Image,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Media {
    pub id: Id,
    pub name: String,
    pub kind: MediaKind,
    /// Length in seconds (images: none).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
}

#[derive(Debug, thiserror::Error)]
pub enum ProjectError {
    #[error("this project was made by a newer Tempoloom (format {0}); update the app to open it")]
    TooNew(u32),
    #[error("the project file is not valid: {0}")]
    Invalid(#[from] serde_json::Error),
}

impl Project {
    /// An empty project with one video track and one audio track.
    pub fn new(id: impl Into<Id>, name: impl Into<String>) -> Self {
        Self {
            version: FORMAT_VERSION,
            id: id.into(),
            name: name.into(),
            width: 1920,
            height: 1080,
            fps: 30,
            tracks: vec![
                Track {
                    id: "v1".into(),
                    kind: TrackKind::Video,
                    name: None,
                    locked: false,
                    hidden: false,
                    muted: false,
                },
                Track {
                    id: "a1".into(),
                    kind: TrackKind::Audio,
                    name: None,
                    locked: false,
                    hidden: false,
                    muted: false,
                },
            ],
            clips: Vec::new(),
            media: Vec::new(),
        }
    }

    /// Reads a project.json, upgrading older formats. Newer formats are refused rather than guessed at.
    pub fn from_json(text: &str) -> Result<Self, ProjectError> {
        let raw: serde_json::Value = serde_json::from_str(text)?;
        let version = raw
            .get("version")
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(1) as u32;
        if version > FORMAT_VERSION {
            return Err(ProjectError::TooNew(version));
        }
        // (migrations from older versions go here, one step at a time)
        let mut project: Project = serde_json::from_value(raw)?;
        project.version = FORMAT_VERSION;
        Ok(project)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).expect("a project always serialises")
    }

    /// The end of the last clip (seconds).
    pub fn duration(&self) -> f64 {
        self.clips.iter().map(Clip::end).fold(0.0, f64::max)
    }

    pub fn clip(&self, id: &str) -> Option<&Clip> {
        self.clips.iter().find(|c| c.id == id)
    }

    pub fn clip_mut(&mut self, id: &str) -> Option<&mut Clip> {
        self.clips.iter_mut().find(|c| c.id == id)
    }

    pub fn track(&self, id: &str) -> Option<&Track> {
        self.tracks.iter().find(|t| t.id == id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Project {
        let mut p = Project::new("p1", "Launch video");
        p.clips.push(Clip {
            id: "c1".into(),
            track: "v1".into(),
            start: 0.0,
            dur: 4.0,
            source_in: 0.0,
            media: Some("m1".into()),
            text: None,
            keyframes: BTreeMap::from([(
                "scale".into(),
                vec![Keyframe { t: 0.0, v: 1.0 }, Keyframe { t: 2.0, v: 1.2 }],
            )]),
        });
        p
    }

    #[test]
    fn saves_and_opens_the_same_project() {
        let p = sample();
        assert_eq!(Project::from_json(&p.to_json()).unwrap(), p);
    }

    #[test]
    fn refuses_a_newer_format() {
        let text = sample().to_json().replace("\"version\": 1", "\"version\": 99");
        assert!(matches!(Project::from_json(&text), Err(ProjectError::TooNew(99))));
    }

    #[test]
    fn duration_is_the_end_of_the_last_clip() {
        assert_eq!(sample().duration(), 4.0);
        assert_eq!(Project::new("e", "Empty").duration(), 0.0);
    }
}
