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

/// The id of the main video track, which every project has.
pub const MAIN_TRACK: &str = "v1";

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
    /// Points marked on the timeline (M), in time order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub markers: Vec<Marker>,
    /// The marked in and out points (I and O), if any: what "In to out" exports.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range: Option<Range>,
    /// A solid #rrggbb or a two-stop sRGB gradient; none is black.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
}

#[derive(Debug)]
pub enum GradientType {
    Horizontal,
    Vertical,
    Radial,
}

pub fn gradient_stops(background: &str) -> Option<(GradientType, &str, &str)> {
    let (kind, inner) = [
        (GradientType::Horizontal, "linear-gradient(90deg in srgb, "),
        (GradientType::Vertical, "linear-gradient(180deg in srgb, "),
        (GradientType::Radial, "radial-gradient(circle closest-side in srgb, "),
    ].into_iter().find_map(|(kind, prefix)| Some((kind, background.strip_prefix(prefix)?.strip_suffix(')')?)))?;
    let (start, end) = inner.split_once(", ")?;
    let hex = |s: &str| s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit());
    (hex(start) && hex(end)).then_some((kind, start, end))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Range {
    /// Seconds; either may be unset while only one side is marked.
    #[serde(default, rename = "in", skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    #[serde(default, rename = "out", skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Marker {
    /// Seconds from the start of the timeline.
    pub t: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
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
    /// Sound level of every clip on the track (the mixer): 1 as recorded, up to 2.
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub volume: f64,
    /// The track's colour on the timeline (one of the label colours); none: its kind's own colour.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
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
    /// How it looks and sounds (saved only where it differs from the default).
    #[serde(flatten)]
    pub look: Look,
}

/// A clip's picture and sound settings. Each is saved only when it differs from the default, so older
/// projects open unchanged and new files stay small.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Look {
    /// Sound level: 1 is as recorded, 0 silent, up to 2 (twice as loud).
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub volume: f64,
    #[serde(default, skip_serializing_if = "is_false")]
    pub muted: bool,
    /// Fade in and out (seconds, sound and picture).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub fade_in: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub fade_out: f64,
    /// 0 to 1.
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub opacity: f64,
    /// 1 fits the picture in the frame.
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub scale: f64,
    /// Offset from the centre, in pixels of the project's frame.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub x: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub y: f64,
    /// Degrees, clockwise.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub rotation: f64,
    /// Text: letter size in pixels of the frame, and colour (#rrggbb).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// How fast the source plays: 0.25 to 4. A clip at 2× lasts half as long as the part of the file it shows.
    #[serde(default = "one", skip_serializing_if = "is_one")]
    pub speed: f64,
    /// Colour adjustments (the web editor's `adj`).
    #[serde(default, skip_serializing_if = "Adjust::is_none")]
    pub adj: Adjust,
    /// Held in place in the player: a drag on the picture selects it but does not move it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub position_locked: bool,
    /// Mirrored left to right, and upside down.
    #[serde(default, skip_serializing_if = "is_false")]
    pub flip_h: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub flip_v: bool,
    /// The part of the picture cut away at each edge (0 to 1 of its width or height); the rest stays where it was.
    #[serde(default, skip_serializing_if = "Crop::is_none")]
    pub crop: Crop,
    /// Text: how the lines line up with each other.
    #[serde(default, skip_serializing_if = "TextAlign::is_center")]
    pub align: TextAlign,
    /// Text: an outline this wide (pixels of the frame, 0 none) in this colour (#rrggbb, black when none).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub stroke: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_color: Option<String>,
    /// Text: the soft shadow under the letters (on unless turned off).
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub shadow: bool,
    /// Text: a box behind the lines, in this colour (#rrggbb, black when none).
    #[serde(default, skip_serializing_if = "is_false")]
    pub text_box: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub box_color: Option<String>,
    /// Text: shown in capitals.
    #[serde(default, skip_serializing_if = "is_false")]
    pub upper: bool,
    /// The clip's label colour on the timeline: red, orange, yellow, green, teal, blue, purple or pink.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Clips with the same group id are selected and moved together.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// The transition on the cut before this clip (when a clip ends where this one starts).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trans: Option<Transition>,
    /// A caption: a text clip made from speech or a subtitle file, with its look and its words' times.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<Caption>,
}

/// A caption's look (one of CAPTION_LOOKS), its words with their times in the clip (seconds from its start;
/// the word-timed looks light them up as they are said), the language it is in, and the highlight colour.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Caption {
    pub look: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<Word>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hl: Option<String>,
}

/// A word of a caption: its text and when it is said (seconds from the clip's start).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Word {
    pub t: String,
    pub s: f64,
    pub e: f64,
}

/// The caption looks (the web editor's ED_CAPS).
pub const CAPTION_LOOKS: [&str; 8] = [
    "clean",
    "karaoke",
    "word",
    "build",
    "boxed",
    "documentary",
    "interview",
    "highlight",
];

/// A transition on a cut: its kind and length (seconds), centred on the cut.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Transition {
    #[serde(rename = "type")]
    pub kind: String,
    pub dur: f64,
}

/// The transitions a cut can have: the web editor's pictures' (ED_TRANS) and sound's (ED_ATRANS).
pub const TRANSITIONS: [&str; 19] = [
    "dissolve",
    "fade",
    "white",
    "slide",
    "push",
    "zoom",
    "zoomblur",
    "wipe",
    "iris",
    "blur",
    "whip",
    "spin",
    "flash",
    "glitch",
    "shake",
    "wipeup",
    "pushright",
    "dipwarm",
    "crossfade",
];

/// The label colours a clip (or a whole track) can have on the timeline.
pub const LABELS: [&str; 8] = [
    "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink",
];

/// How much of a picture is cut away at each edge, 0 to 1 of its width or height.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Crop {
    #[serde(default, skip_serializing_if = "is_zero")]
    pub left: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub top: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub right: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub bottom: f64,
}

impl Crop {
    pub fn is_none(&self) -> bool {
        self.left == 0.0 && self.top == 0.0 && self.right == 0.0 && self.bottom == 0.0
    }
}

/// How the lines of a text line up.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    Left,
    #[default]
    Center,
    Right,
}

impl TextAlign {
    pub fn is_center(&self) -> bool {
        *self == TextAlign::Center
    }
}

/// Colour adjustments, each 0 when unchanged: brightness, contrast, saturation and temperature -100 to 100,
/// hue -180 to 180 degrees, vignette 0 to 100, blur 0 to 30 pixels.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Adjust {
    #[serde(default, skip_serializing_if = "is_zero")]
    pub brightness: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub contrast: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub saturation: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub hue: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub temperature: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub vignette: f64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub blur: f64,
}

impl Adjust {
    pub fn is_none(&self) -> bool {
        *self == Adjust::default()
    }
}

impl Default for Look {
    fn default() -> Self {
        Self {
            volume: 1.0,
            muted: false,
            fade_in: 0.0,
            fade_out: 0.0,
            opacity: 1.0,
            scale: 1.0,
            x: 0.0,
            y: 0.0,
            rotation: 0.0,
            size: None,
            color: None,
            speed: 1.0,
            adj: Adjust::default(),
            position_locked: false,
            flip_h: false,
            flip_v: false,
            crop: Crop::default(),
            align: TextAlign::Center,
            stroke: 0.0,
            stroke_color: None,
            shadow: true,
            text_box: false,
            box_color: None,
            upper: false,
            label: None,
            group: None,
            trans: None,
            caption: None,
        }
    }
}

fn one() -> f64 {
    1.0
}
fn is_one(v: &f64) -> bool {
    *v == 1.0
}
fn is_zero(v: &f64) -> bool {
    *v == 0.0
}
fn yes() -> bool {
    true
}
fn is_true(v: &bool) -> bool {
    *v
}
fn is_false(v: &bool) -> bool {
    !*v
}

impl Clip {
    pub fn end(&self) -> f64 {
        self.start + self.dur
    }
}

/// A property's value at a moment of a clip, and how it moves on to the next keyframe.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Keyframe {
    /// Seconds from the clip's start.
    pub t: f64,
    pub v: f64,
    /// The move to the next keyframe (none: smooth).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub e: Option<Ease>,
}

/// How a keyframe moves to the next: a named easing, or a curve [x1, y1, x2, y2] (a CSS cubic Bézier).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Ease {
    Named(EaseName),
    Curve([f64; 4]),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EaseName {
    Smooth,
    Linear,
    In,
    Out,
    Hold,
}

/// The properties keyframes can animate, as the web editor's (x and y in frame pixels from the centre,
/// rotation in degrees).
pub const KEYFRAMED: [&str; 6] = ["x", "y", "scale", "rotation", "opacity", "volume"];

impl Ease {
    /// Where the move is (0 to 1) a share `u` of the way through the time between two keyframes.
    pub fn at(self, u: f64) -> f64 {
        let u = u.clamp(0.0, 1.0);
        match self {
            Ease::Named(EaseName::Smooth) => {
                if u < 0.5 {
                    4.0 * u * u * u
                } else {
                    1.0 - (-2.0 * u + 2.0).powi(3) / 2.0
                }
            }
            Ease::Named(EaseName::Linear) => u,
            Ease::Named(EaseName::In) => u * u * u,
            Ease::Named(EaseName::Out) => 1.0 - (1.0 - u).powi(3),
            Ease::Named(EaseName::Hold) => 0.0,
            Ease::Curve([x1, y1, x2, y2]) => bezier(x1, y1, x2, y2, u),
        }
    }
}

/// A cubic Bézier from (0,0) to (1,1): y where x is `u` (x found by halving, as the web editor does).
fn bezier(x1: f64, y1: f64, x2: f64, y2: f64, u: f64) -> f64 {
    let b = |a: f64, c: f64, t: f64| {
        3.0 * a * (1.0 - t) * (1.0 - t) * t + 3.0 * c * (1.0 - t) * t * t + t * t * t
    };
    if u <= 0.0 {
        return 0.0;
    }
    if u >= 1.0 {
        return 1.0;
    }
    let (mut lo, mut hi, mut t) = (0.0, 1.0, u);
    for _ in 0..32 {
        t = (lo + hi) / 2.0;
        if b(x1, x2, t) < u {
            lo = t;
        } else {
            hi = t;
        }
    }
    b(y1, y2, t)
}

impl Clip {
    /// A property's keyframes, when it has some.
    pub fn animated(&self, key: &str) -> Option<&[Keyframe]> {
        self.keyframes
            .get(key)
            .map(Vec::as_slice)
            .filter(|f| !f.is_empty())
    }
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
    /// Where the file is on this computer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Picture size in pixels (video and images).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    /// Whether a video file also carries sound.
    #[serde(default)]
    pub has_audio: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum ProjectError {
    #[error("this project was made by a newer Tempoloom (format {0}); update the app to open it")]
    TooNew(u32),
    #[error("the project file is not valid: {0}")]
    Invalid(#[from] serde_json::Error),
}

impl Project {
    /// An empty project as the editor starts one: 1280 × 720 at 60 fps, with a text track, the main video
    /// track and an audio track, top to bottom (the first track is drawn on top). The timeline shows a
    /// track once it has clips, the main one always.
    pub fn new(id: impl Into<Id>, name: impl Into<String>) -> Self {
        let track = |id: &str, kind: TrackKind| Track {
            id: id.into(),
            kind,
            name: None,
            locked: false,
            hidden: false,
            muted: false,
            volume: 1.0,
            color: None,
        };
        Self {
            version: FORMAT_VERSION,
            id: id.into(),
            name: name.into(),
            width: 1280,
            height: 720,
            fps: 60,
            tracks: vec![
                track("t1", TrackKind::Text),
                track(MAIN_TRACK, TrackKind::Video),
                track("a1", TrackKind::Audio),
            ],
            clips: Vec::new(),
            media: Vec::new(),
            markers: Vec::new(),
            range: None,
            background: None,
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

    pub fn media(&self, id: &str) -> Option<&Media> {
        self.media.iter().find(|m| m.id == id)
    }

    /// Where a new clip goes at the end of a track: after its last clip.
    pub fn track_end(&self, track: &str) -> f64 {
        self.clips
            .iter()
            .filter(|c| c.track == track)
            .map(Clip::end)
            .fold(0.0, f64::max)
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
                vec![
                    Keyframe {
                        t: 0.0,
                        v: 1.0,
                        e: None,
                    },
                    Keyframe {
                        t: 2.0,
                        v: 1.2,
                        e: Some(Ease::Curve([0.1, 0.0, 0.3, 1.0])),
                    },
                ],
            )]),
            look: Look {
                volume: 0.5,
                x: 40.0,
                ..Look::default()
            },
        });
        p.markers.push(Marker {
            t: 1.5,
            name: Some("Beat".into()),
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
        assert_eq!(sample().track_end(MAIN_TRACK), 4.0);
        assert_eq!(sample().track_end("a1"), 0.0);
    }

    #[test]
    fn opens_media_saved_before_media_had_a_path() {
        let text = r#"{"version":1,"id":"p","name":"Old","width":1280,"height":720,"fps":30,"tracks":[],"clips":[],
            "media":[{"id":"m1","name":"talk.mp4","kind":"video","duration":3.5}]}"#;
        let p = Project::from_json(text).unwrap();
        assert_eq!(
            p.media("m1").map(|m| (m.path.clone(), m.has_audio)),
            Some((None, false))
        );
        assert!(p.markers.is_empty());
        // a clip saved before clips had settings gets the defaults, and saves without them again
        let old = r#"{"version":1,"id":"p","name":"Old","width":1280,"height":720,"fps":30,"tracks":[],
            "clips":[{"id":"c","track":"v1","start":0,"dur":2}]}"#;
        let p = Project::from_json(old).unwrap();
        assert_eq!(p.clips[0].look, Look::default());
        assert!(!p.to_json().contains("volume"));
    }
}
