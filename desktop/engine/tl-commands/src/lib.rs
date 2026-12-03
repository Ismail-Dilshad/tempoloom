//! The command bus: the only way a project changes.
//!
//! Manual edits (mouse, keyboard), the built-in AI and outside agents (MCP) all send the same
//! [`Command`]s, each with an [`Origin`]. The [`Editor`] applies them to a [`Project`], records the
//! inverse of each for undo, and keeps a history that says who did what. Because hands and AI share one
//! path, they mix freely: undo, redo and reviewing the AI's changes work the same for both.

use serde::{Deserialize, Serialize};
use tl_project::{Clip, Id, Marker, Media, MediaKind, Project, Track};

/// Who asked for a change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Origin {
    /// You, by hand.
    You,
    /// The built-in AI, as part of one request (so its changes can be reviewed together).
    Ai { request: Id },
    /// An outside agent over MCP (Claude Code, Codex, Gemini CLI…).
    Agent { name: String },
}

/// One change to a project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Command {
    AddClip {
        clip: Clip,
    },
    RemoveClip {
        id: Id,
    },
    MoveClip {
        id: Id,
        track: Id,
        start: f64,
    },
    TrimClip {
        id: Id,
        start: f64,
        dur: f64,
        source_in: f64,
    },
    SetText {
        id: Id,
        text: String,
    },
    Rename {
        name: String,
    },
    /// Puts a file in the project's media library (at `index`, or at the end).
    AddMedia {
        media: Media,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<usize>,
    },
    /// Takes a file out of the media library. Refused while a clip uses it.
    RemoveMedia {
        id: Id,
    },
    /// Replaces a clip with a changed copy (same id): its place, length, text and settings at once.
    ReplaceClip {
        clip: Clip,
    },
    /// Changes a track's name, lock, visibility or sound (same id). Allowed on a locked track.
    SetTrack {
        track: Track,
    },
    /// Adds an empty track at `index` in the list (0 is the top; the end when absent).
    AddTrack {
        track: Track,
        #[serde(default)]
        index: Option<usize>,
    },
    /// Removes an empty track (not the main track).
    RemoveTrack {
        id: Id,
    },
    /// The in and out points (none clears them).
    SetRange {
        #[serde(default)]
        range: Option<tl_project::Range>,
    },
    /// The colour behind every picture (#rrggbb; none is black).
    SetBackground {
        #[serde(default)]
        color: Option<String>,
    },
    /// The timeline's markers, all at once.
    SetMarkers {
        markers: Vec<Marker>,
    },
    /// The frame size and frame rate.
    SetFormat {
        width: u32,
        height: u32,
        fps: u32,
    },
    /// Several changes as one step (one undo): moving a clip on the main track also moves the clips after
    /// it. All or nothing: if one change is refused, the ones before it are taken back.
    Batch {
        commands: Vec<Command>,
    },
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum CommandError {
    #[error("there is no clip {0}")]
    NoClip(Id),
    #[error("there is no track {0}")]
    NoTrack(Id),
    #[error("track {0} is locked")]
    Locked(Id),
    #[error("a clip must last longer than zero and start at or after zero")]
    BadTime,
    #[error("a clip {0} already exists")]
    Exists(Id),
    #[error("there is no media {0}")]
    NoMedia(Id),
    #[error("media {0} is already in the library")]
    MediaExists(Id),
    #[error("media {0} is used on the timeline; remove its clips first")]
    MediaInUse(Id),
    #[error("clip {0} would run past the end of its file")]
    PastMediaEnd(Id),
    #[error("{0} is out of range")]
    OutOfRange(&'static str),
    #[error("a track {0} already exists")]
    TrackExists(Id),
    #[error("track {0} still has clips; remove them first")]
    TrackInUse(Id),
    #[error("the main track cannot be removed")]
    MainTrack,
}

/// A track's own settings: its volume (0 to 2) and its colour (one of the label colours).
fn check_track(t: &Track) -> Result<(), CommandError> {
    if !(0.0..=2.0).contains(&t.volume) {
        return Err(CommandError::OutOfRange("track volume"));
    }
    if !t.color.as_deref().is_none_or(|c| tl_project::LABELS.contains(&c)) {
        return Err(CommandError::OutOfRange("track colour"));
    }
    Ok(())
}

/// Checks a clip's settings are in range.
fn check_look(c: &Clip) -> Result<(), CommandError> {
    let l = &c.look;
    let ok = |b: bool, what| {
        if b {
            Ok(())
        } else {
            Err(CommandError::OutOfRange(what))
        }
    };
    ok((0.0..=2.0).contains(&l.volume), "volume")?;
    ok((0.0..=1.0).contains(&l.opacity), "opacity")?;
    ok(l.scale > 0.0 && l.scale <= 20.0, "scale")?;
    ok(
        l.x.is_finite() && l.y.is_finite() && l.rotation.is_finite(),
        "position",
    )?;
    ok(
        l.fade_in >= 0.0 && l.fade_out >= 0.0 && l.fade_in + l.fade_out <= c.dur + 1e-6,
        "fade",
    )?;
    ok(l.size.is_none_or(|s| s > 0.0 && s <= 2000.0), "text size")?;
    ok((0.25..=4.0).contains(&l.speed), "speed")?;
    let a = &l.adj;
    let within = |v: f64, lo: f64, hi: f64| (lo..=hi).contains(&v);
    ok(
        within(a.brightness, -100.0, 100.0)
            && within(a.contrast, -100.0, 100.0)
            && within(a.saturation, -100.0, 100.0)
            && within(a.temperature, -100.0, 100.0)
            && within(a.hue, -180.0, 180.0)
            && within(a.vignette, 0.0, 100.0)
            && within(a.blur, 0.0, 30.0),
        "colour",
    )?;
    let cr = &l.crop;
    let edge = |v: f64| (0.0..1.0).contains(&v);
    ok(
        edge(cr.left)
            && edge(cr.top)
            && edge(cr.right)
            && edge(cr.bottom)
            && cr.left + cr.right <= 0.95
            && cr.top + cr.bottom <= 0.95,
        "crop",
    )?;
    ok((0.0..=40.0).contains(&l.stroke), "outline")?;
    ok(
        l.label.as_deref().is_none_or(|n| tl_project::LABELS.contains(&n)),
        "label",
    )?;
    ok(
        l.trans.as_ref().is_none_or(|t| {
            tl_project::TRANSITIONS.contains(&t.kind.as_str()) && (0.2 - 1e-9..=2.0 + 1e-9).contains(&t.dur)
        }),
        "transition",
    )?;
    ok(
        l.group.as_deref().is_none_or(|g| !g.is_empty() && g.len() <= 64),
        "group",
    )?;
    ok(
        l.caption.as_ref().is_none_or(|cap| {
            let hex = |v: &str| {
                v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|ch| ch.is_ascii_hexdigit())
            };
            c.text.is_some()
                && tl_project::CAPTION_LOOKS.contains(&cap.look.as_str())
                && cap.words.len() <= 1000
                && cap
                    .words
                    .iter()
                    .all(|w| w.t.chars().count() <= 200 && w.s.is_finite() && w.e.is_finite() && w.e >= w.s)
                && cap.lang.as_deref().is_none_or(|g| !g.is_empty() && g.len() <= 16)
                && cap.hl.as_deref().is_none_or(hex)
        }),
        "caption",
    )?;
    for (key, list) in &c.keyframes {
        let range = match key.as_str() {
            "scale" => 0.0..=20.0,
            "opacity" => 0.0..=1.0,
            "volume" => 0.0..=2.0,
            "x" | "y" | "rotation" => f64::MIN..=f64::MAX,
            _ => return Err(CommandError::OutOfRange("keyframe property")),
        };
        let good = list.iter().all(|k| {
            k.t.is_finite()
                && k.v.is_finite()
                && range.contains(&k.v)
                && (key != "scale" || k.v > 0.0)
                && match k.e {
                    Some(tl_project::Ease::Curve([x1, y1, x2, y2])) => {
                        (0.0..=1.0).contains(&x1)
                            && (0.0..=1.0).contains(&x2)
                            && y1.is_finite()
                            && y2.is_finite()
                    }
                    _ => true,
                }
        }) && list.windows(2).all(|w| w[0].t <= w[1].t);
        ok(good, "keyframes")?;
    }
    ok(
        [&l.stroke_color, &l.box_color]
            .iter()
            .all(|c| c.as_deref().is_none_or(is_colour)),
        "colour",
    )?;
    Ok(())
}

/// A colour as #rrggbb.
pub fn is_colour(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

/// One step in the history: what was done, by whom, and how to take it back.
#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub command: Command,
    pub origin: Origin,
    undo: Command,
}

/// A project with its undo and redo stacks.
#[derive(Debug, Clone)]
pub struct Editor {
    pub project: Project,
    done: Vec<Step>,
    undone: Vec<Step>,
    /// How many steps were done when the project was last saved; `None` once that state can no
    /// longer be reached by undo or redo.
    saved: Option<usize>,
}

impl Editor {
    pub fn new(project: Project) -> Self {
        Self {
            project,
            done: Vec::new(),
            undone: Vec::new(),
            saved: Some(0),
        }
    }

    /// Whether there is something to undo, and something to redo.
    pub fn can_undo(&self) -> bool {
        !self.done.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.undone.is_empty()
    }

    /// Records that the project as it is now has been saved.
    pub fn mark_saved(&mut self) {
        self.saved = Some(self.done.len());
    }

    /// Whether the project differs from what was last saved.
    pub fn is_dirty(&self) -> bool {
        self.saved != Some(self.done.len())
    }

    /// Applies a command; on success it can be undone, and anything undone before can no longer be redone.
    pub fn apply(&mut self, command: Command, origin: Origin) -> Result<(), CommandError> {
        let undo = run(&mut self.project, &command)?;
        if self.saved.is_some_and(|s| s > self.done.len()) {
            self.saved = None; // the saved state was in the redo stack, which this change drops
        }
        self.done.push(Step {
            command,
            origin,
            undo,
        });
        self.undone.clear();
        Ok(())
    }

    pub fn undo(&mut self) -> bool {
        let Some(step) = self.done.pop() else { return false };
        let redo = run(&mut self.project, &step.undo).expect("an inverse always applies");
        self.undone.push(Step {
            command: step.command,
            origin: step.origin,
            undo: redo,
        });
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(step) = self.undone.pop() else {
            return false;
        };
        let undo = run(&mut self.project, &step.command).expect("a redone command applies as before");
        self.done.push(Step {
            command: step.command,
            origin: step.origin,
            undo,
        });
        true
    }

    /// Everything done so far, oldest first.
    pub fn history(&self) -> &[Step] {
        &self.done
    }
}

/// Whether a clip's part of its file exists: video and sound end where the file ends (pictures and text
/// last as long as you like). A little slack absorbs rounding to frames.
fn within_media(p: &Project, clip: &Clip, source_in: f64, dur: f64) -> Result<(), CommandError> {
    let length = clip
        .media
        .as_deref()
        .and_then(|id| p.media(id))
        .filter(|m| m.kind != MediaKind::Image)
        .and_then(|m| m.duration);
    match length {
        Some(len) if source_in + dur * clip.look.speed > len + 1e-3 => {
            Err(CommandError::PastMediaEnd(clip.id.clone()))
        }
        _ => Ok(()),
    }
}

/// Applies one command and returns its inverse.
fn run(p: &mut Project, command: &Command) -> Result<Command, CommandError> {
    let unlocked = |p: &Project, track: &str| match p.track(track) {
        None => Err(CommandError::NoTrack(track.into())),
        Some(t) if t.locked => Err(CommandError::Locked(track.into())),
        Some(_) => Ok(()),
    };
    Ok(match command {
        Command::AddClip { clip } => {
            if p.clip(&clip.id).is_some() {
                return Err(CommandError::Exists(clip.id.clone()));
            }
            if clip.dur <= 0.0 || clip.start < 0.0 {
                return Err(CommandError::BadTime);
            }
            unlocked(p, &clip.track)?;
            within_media(p, clip, clip.source_in, clip.dur)?;
            check_look(clip)?;
            p.clips.push(clip.clone());
            Command::RemoveClip { id: clip.id.clone() }
        }
        Command::RemoveClip { id } => {
            let i = p
                .clips
                .iter()
                .position(|c| &c.id == id)
                .ok_or_else(|| CommandError::NoClip(id.clone()))?;
            unlocked(p, &p.clips[i].track.clone())?;
            Command::AddClip {
                clip: p.clips.remove(i),
            }
        }
        Command::MoveClip { id, track, start } => {
            if *start < 0.0 {
                return Err(CommandError::BadTime);
            }
            unlocked(p, track)?;
            let c = p.clip(id).ok_or_else(|| CommandError::NoClip(id.clone()))?;
            unlocked(p, &c.track.clone())?;
            let c = p.clip_mut(id).expect("found above");
            let undo = Command::MoveClip {
                id: id.clone(),
                track: c.track.clone(),
                start: c.start,
            };
            c.track = track.clone();
            c.start = *start;
            undo
        }
        Command::TrimClip {
            id,
            start,
            dur,
            source_in,
        } => {
            if *dur <= 0.0 || *start < 0.0 || *source_in < 0.0 {
                return Err(CommandError::BadTime);
            }
            let c = p.clip(id).ok_or_else(|| CommandError::NoClip(id.clone()))?;
            unlocked(p, &c.track.clone())?;
            within_media(p, &c.clone(), *source_in, *dur)?;
            let c = p.clip_mut(id).expect("found above");
            let undo = Command::TrimClip {
                id: id.clone(),
                start: c.start,
                dur: c.dur,
                source_in: c.source_in,
            };
            // Keyframes stay on the same moment: a new start moves the clip's own clock.
            let shift = *start - c.start;
            if shift != 0.0 {
                for list in c.keyframes.values_mut() {
                    for k in list {
                        k.t -= shift;
                    }
                }
                // So do a caption's words (the ones now outside it are kept, so undo brings them back).
                if let Some(cap) = c.look.caption.as_mut() {
                    for w in &mut cap.words {
                        w.s -= shift;
                        w.e -= shift;
                    }
                }
            }
            (c.start, c.dur, c.source_in) = (*start, *dur, *source_in);
            undo
        }
        Command::SetText { id, text } => {
            let c = p.clip_mut(id).ok_or_else(|| CommandError::NoClip(id.clone()))?;
            let before = c.text.replace(text.clone()).unwrap_or_default();
            Command::SetText {
                id: id.clone(),
                text: before,
            }
        }
        Command::Rename { name } => Command::Rename {
            name: std::mem::replace(&mut p.name, name.clone()),
        },
        Command::AddMedia { media, index } => {
            if p.media(&media.id).is_some() {
                return Err(CommandError::MediaExists(media.id.clone()));
            }
            let at = index.unwrap_or(p.media.len()).min(p.media.len());
            p.media.insert(at, media.clone());
            Command::RemoveMedia { id: media.id.clone() }
        }
        Command::RemoveMedia { id } => {
            let at = p
                .media
                .iter()
                .position(|m| &m.id == id)
                .ok_or_else(|| CommandError::NoMedia(id.clone()))?;
            if p.clips.iter().any(|c| c.media.as_deref() == Some(id.as_str())) {
                return Err(CommandError::MediaInUse(id.clone()));
            }
            Command::AddMedia {
                media: p.media.remove(at),
                index: Some(at),
            }
        }
        Command::AddTrack { track, index } => {
            if p.track(&track.id).is_some() {
                return Err(CommandError::TrackExists(track.id.clone()));
            }
            check_track(track)?;
            let at = index.unwrap_or(p.tracks.len()).min(p.tracks.len());
            p.tracks.insert(at, track.clone());
            Command::RemoveTrack { id: track.id.clone() }
        }
        Command::RemoveTrack { id } => {
            if id == tl_project::MAIN_TRACK {
                return Err(CommandError::MainTrack);
            }
            let at = p
                .tracks
                .iter()
                .position(|t| &t.id == id)
                .ok_or_else(|| CommandError::NoTrack(id.clone()))?;
            if p.clips.iter().any(|c| &c.track == id) {
                return Err(CommandError::TrackInUse(id.clone()));
            }
            Command::AddTrack {
                track: p.tracks.remove(at),
                index: Some(at),
            }
        }
        Command::ReplaceClip { clip } => {
            let i = p
                .clips
                .iter()
                .position(|c| c.id == clip.id)
                .ok_or_else(|| CommandError::NoClip(clip.id.clone()))?;
            if clip.dur <= 0.0 || clip.start < 0.0 || clip.source_in < 0.0 {
                return Err(CommandError::BadTime);
            }
            unlocked(p, &p.clips[i].track.clone())?;
            unlocked(p, &clip.track)?;
            within_media(p, clip, clip.source_in, clip.dur)?;
            check_look(clip)?;
            Command::ReplaceClip {
                clip: std::mem::replace(&mut p.clips[i], clip.clone()),
            }
        }
        Command::SetTrack { track } => {
            let t = p
                .tracks
                .iter_mut()
                .find(|t| t.id == track.id)
                .ok_or_else(|| CommandError::NoTrack(track.id.clone()))?;
            if t.kind != track.kind {
                return Err(CommandError::OutOfRange("track kind"));
            }
            check_track(track)?;
            Command::SetTrack {
                track: std::mem::replace(t, track.clone()),
            }
        }
        Command::SetRange { range } => {
            if let Some(r) = range {
                let ok = |t: Option<f64>| t.is_none_or(|t| t >= 0.0 && t.is_finite());
                if !ok(r.start) || !ok(r.end) || matches!((r.start, r.end), (Some(a), Some(b)) if b <= a) {
                    return Err(CommandError::BadTime);
                }
            }
            Command::SetRange {
                range: std::mem::replace(&mut p.range, range.clone()),
            }
        }
        Command::SetBackground { color } => {
            if color.as_deref().is_some_and(|c| !is_colour(c) && tl_project::gradient_stops(c).is_none()) {
                return Err(CommandError::OutOfRange("background colour"));
            }
            Command::SetBackground {
                color: std::mem::replace(&mut p.background, color.clone()),
            }
        }
        Command::SetMarkers { markers } => {
            if markers.iter().any(|m| !(m.t >= 0.0 && m.t.is_finite())) {
                return Err(CommandError::BadTime);
            }
            let mut sorted = markers.clone();
            sorted.sort_by(|a, b| a.t.total_cmp(&b.t));
            Command::SetMarkers {
                markers: std::mem::replace(&mut p.markers, sorted),
            }
        }
        Command::SetFormat { width, height, fps } => {
            let even = |v: u32| (16..=8192).contains(&v) && v.is_multiple_of(2);
            if !even(*width) || !even(*height) {
                return Err(CommandError::OutOfRange("frame size"));
            }
            if !(1..=240).contains(fps) {
                return Err(CommandError::OutOfRange("frame rate"));
            }
            let undo = Command::SetFormat {
                width: p.width,
                height: p.height,
                fps: p.fps,
            };
            (p.width, p.height, p.fps) = (*width, *height, *fps);
            undo
        }
        Command::Batch { commands } => {
            let mut undo = Vec::with_capacity(commands.len());
            for c in commands {
                match run(p, c) {
                    Ok(u) => undo.push(u),
                    Err(e) => {
                        for u in undo.iter().rev() {
                            run(p, u).expect("an inverse always applies");
                        }
                        return Err(e);
                    }
                }
            }
            undo.reverse();
            Command::Batch { commands: undo }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn clip(id: &str, start: f64) -> Clip {
        Clip {
            id: id.into(),
            track: "v1".into(),
            start,
            dur: 3.0,
            source_in: 0.0,
            media: None,
            text: None,
            keyframes: BTreeMap::new(),
            look: Default::default(),
        }
    }

    #[test]
    fn keyframes_stay_on_their_moment_when_the_start_is_trimmed_and_are_checked() {
        use tl_project::Keyframe;
        let mut ed = Editor::new(Project::new("p", "Test"));
        let mut c = clip("a", 0.0);
        c.keyframes.insert(
            "x".into(),
            vec![
                Keyframe {
                    t: 1.0,
                    v: 10.0,
                    e: None,
                },
                Keyframe {
                    t: 2.0,
                    v: 20.0,
                    e: None,
                },
            ],
        );
        ed.apply(Command::AddClip { clip: c.clone() }, Origin::You)
            .unwrap();
        let trim = |start: f64, dur: f64| Command::TrimClip {
            id: "a".into(),
            start,
            dur,
            source_in: 0.0,
        };
        ed.apply(trim(0.5, 2.5), Origin::You).unwrap();
        let times = |ed: &Editor| {
            ed.project.clip("a").unwrap().keyframes["x"]
                .iter()
                .map(|k| k.t)
                .collect::<Vec<_>>()
        };
        assert_eq!(times(&ed), [0.5, 1.5]);
        assert!(ed.undo());
        assert_eq!(times(&ed), [1.0, 2.0]);
        // an unknown property, a value out of range, and keyframes out of order are refused
        let replace = |c: &Clip| Command::ReplaceClip { clip: c.clone() };
        let mut bad = c.clone();
        bad.keyframes.insert(
            "wobble".into(),
            vec![Keyframe {
                t: 0.0,
                v: 1.0,
                e: None,
            }],
        );
        assert!(ed.apply(replace(&bad), Origin::You).is_err());
        let mut bad = c.clone();
        bad.keyframes.insert(
            "opacity".into(),
            vec![Keyframe {
                t: 0.0,
                v: 1.5,
                e: None,
            }],
        );
        assert!(ed.apply(replace(&bad), Origin::You).is_err());
        let mut bad = c.clone();
        bad.keyframes.get_mut("x").unwrap().reverse();
        assert!(ed.apply(replace(&bad), Origin::You).is_err());
    }

    #[test]
    fn caption_words_stay_on_their_moment_when_the_start_is_trimmed() {
        use tl_project::{Caption, Word};
        let mut ed = Editor::new(Project::new("p", "Test"));
        let mut c = clip("a", 0.0);
        c.track = "t1".into();
        c.text = Some("hello there".into());
        let word = |t: &str, s: f64, e: f64| Word { t: t.into(), s, e };
        c.look.caption = Some(Caption {
            look: "clean".into(),
            words: vec![word("hello", 0.0, 1.0), word("there", 1.0, 2.0)],
            lang: None,
            hl: None,
        });
        ed.apply(Command::AddClip { clip: c }, Origin::You).unwrap();
        ed.apply(
            Command::TrimClip {
                id: "a".into(),
                start: 0.5,
                dur: 2.5,
                source_in: 0.0,
            },
            Origin::You,
        )
        .unwrap();
        let starts = |ed: &Editor| {
            let c = ed.project.clip("a").unwrap();
            let cap = c.look.caption.as_ref().unwrap();
            cap.words.iter().map(|w| w.s).collect::<Vec<_>>()
        };
        assert_eq!(starts(&ed), [-0.5, 0.5]);
        assert!(ed.undo());
        assert_eq!(starts(&ed), [0.0, 1.0]);
    }

    #[test]
    fn checks_crop_outline_and_background_with_undo() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        ed.apply(Command::AddClip { clip: clip("a", 0.0) }, Origin::You)
            .unwrap();
        let mut c = clip("a", 0.0);
        c.look.crop.left = 0.6;
        c.look.crop.right = 0.4;
        let replace = |c: &Clip| Command::ReplaceClip { clip: c.clone() };
        assert!(ed.apply(replace(&c), Origin::You).is_err()); // nothing would be left
        c.look.crop.right = 0.3;
        c.look.stroke_color = Some("red".into());
        assert!(ed.apply(replace(&c), Origin::You).is_err());
        c.look.stroke_color = Some("#ff0000".into());
        ed.apply(replace(&c), Origin::You).unwrap();
        assert_eq!(ed.project.clip("a").unwrap().look.crop.left, 0.6);
        c.look.label = Some("magenta".into());
        assert!(ed.apply(replace(&c), Origin::You).is_err()); // not one of the labels
        c.look.label = Some("teal".into());
        c.look.group = Some("g1".into());
        ed.apply(replace(&c), Origin::You).unwrap();
        c.look.trans = Some(tl_project::Transition {
            kind: "swirl".into(),
            dur: 0.6,
        });
        assert!(ed.apply(replace(&c), Origin::You).is_err()); // not a transition the editor has
        c.look.trans = Some(tl_project::Transition {
            kind: "iris".into(),
            dur: 3.0,
        });
        assert!(ed.apply(replace(&c), Origin::You).is_err()); // longer than 2 s
        c.look.trans = Some(tl_project::Transition {
            kind: "iris".into(),
            dur: 0.6,
        });
        ed.apply(replace(&c), Origin::You).unwrap();
        // a caption is a text clip's, with a known look and words in order
        let cap = tl_project::Caption {
            look: "karaoke".into(),
            words: vec![tl_project::Word {
                t: "hi".into(),
                s: 0.0,
                e: 0.4,
            }],
            lang: Some("en".into()),
            hl: Some("#ffd400".into()),
        };
        c.look.caption = Some(cap.clone());
        assert!(ed.apply(replace(&c), Origin::You).is_err()); // "a" is a video clip
        let mut t = c.clone();
        t.text = Some("hi".into());
        t.media = None;
        t.look.caption = Some(tl_project::Caption {
            look: "neon".into(),
            ..cap.clone()
        });
        assert!(ed.apply(replace(&t), Origin::You).is_err()); // not a look the editor has
        t.look.caption = Some(tl_project::Caption {
            words: vec![tl_project::Word {
                t: "hi".into(),
                s: 0.5,
                e: 0.2,
            }],
            ..cap.clone()
        });
        assert!(ed.apply(replace(&t), Origin::You).is_err()); // ends before it starts
        c.look.caption = None;
        let kept = &ed.project.clip("a").unwrap().look;
        assert_eq!(
            (kept.label.as_deref(), kept.group.as_deref()),
            (Some("teal"), Some("g1"))
        );
        let bg = |c: &str| Command::SetBackground {
            color: Some(c.into()),
        };
        assert!(ed.apply(bg("navy"), Origin::You).is_err());
        ed.apply(bg("#112233"), Origin::You).unwrap();
        assert_eq!(ed.project.background.as_deref(), Some("#112233"));
        assert!(ed.undo());
        assert_eq!(ed.project.background, None);
    }

    #[test]
    fn hands_and_ai_share_one_history_and_undo() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        ed.apply(Command::AddClip { clip: clip("a", 0.0) }, Origin::You)
            .unwrap();
        ed.apply(
            Command::TrimClip {
                id: "a".into(),
                start: 0.0,
                dur: 1.5,
                source_in: 0.5,
            },
            Origin::Ai { request: "r1".into() },
        )
        .unwrap();
        ed.apply(
            Command::MoveClip {
                id: "a".into(),
                track: "v1".into(),
                start: 2.0,
            },
            Origin::You,
        )
        .unwrap();
        assert_eq!(ed.history().len(), 3);
        assert_eq!(ed.history()[1].origin, Origin::Ai { request: "r1".into() });

        assert!(ed.undo());
        assert!(ed.undo());
        assert_eq!(ed.project.clip("a").unwrap().dur, 3.0);
        assert!(ed.redo());
        assert_eq!(ed.project.clip("a").unwrap().dur, 1.5);
    }

    #[test]
    fn refuses_bad_changes_and_leaves_the_project_as_it_was() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        let before = ed.project.clone();
        assert_eq!(
            ed.apply(Command::RemoveClip { id: "nope".into() }, Origin::You),
            Err(CommandError::NoClip("nope".into()))
        );
        assert_eq!(
            ed.apply(
                Command::AddClip {
                    clip: Clip {
                        dur: 0.0,
                        ..clip("z", 0.0)
                    }
                },
                Origin::You
            ),
            Err(CommandError::BadTime)
        );
        let main = ed.project.tracks.iter().position(|t| t.id == "v1").unwrap();
        ed.project.tracks[main].locked = true;
        assert_eq!(
            ed.apply(Command::AddClip { clip: clip("b", 0.0) }, Origin::You),
            Err(CommandError::Locked("v1".into()))
        );
        ed.project.tracks[main].locked = false;
        assert_eq!(ed.project, before);
        assert!(ed.history().is_empty());
    }

    fn media(id: &str) -> Media {
        Media {
            id: id.into(),
            name: format!("{id}.mp4"),
            kind: tl_project::MediaKind::Video,
            duration: Some(4.0),
            path: Some(format!("C:/media/{id}.mp4")),
            width: Some(1920),
            height: Some(1080),
            has_audio: true,
        }
    }

    #[test]
    fn media_comes_and_goes_with_undo_but_not_while_a_clip_uses_it() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        for id in ["m1", "m2"] {
            ed.apply(
                Command::AddMedia {
                    media: media(id),
                    index: None,
                },
                Origin::You,
            )
            .unwrap();
        }
        assert_eq!(
            ed.apply(
                Command::AddMedia {
                    media: media("m1"),
                    index: None
                },
                Origin::You
            ),
            Err(CommandError::MediaExists("m1".into()))
        );
        ed.apply(
            Command::AddClip {
                clip: Clip {
                    media: Some("m1".into()),
                    ..clip("c", 0.0)
                },
            },
            Origin::You,
        )
        .unwrap();
        assert_eq!(
            ed.apply(Command::RemoveMedia { id: "m1".into() }, Origin::You),
            Err(CommandError::MediaInUse("m1".into()))
        );
        ed.apply(Command::RemoveMedia { id: "m1".into() }, Origin::You)
            .unwrap_err();
        ed.undo(); // the clip
        ed.apply(Command::RemoveMedia { id: "m1".into() }, Origin::You)
            .unwrap();
        assert_eq!(ed.project.media.len(), 1);
        ed.undo(); // m1 comes back where it was, before m2
        assert_eq!(
            ed.project.media.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["m1", "m2"]
        );
        assert_eq!(
            ed.apply(Command::RemoveMedia { id: "nope".into() }, Origin::You),
            Err(CommandError::NoMedia("nope".into()))
        );
    }

    #[test]
    fn knows_when_the_project_differs_from_what_was_saved() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        assert!(!ed.is_dirty() && !ed.can_undo() && !ed.can_redo());
        ed.apply(Command::Rename { name: "A".into() }, Origin::You)
            .unwrap();
        assert!(ed.is_dirty() && ed.can_undo());
        ed.mark_saved();
        assert!(!ed.is_dirty());
        ed.undo();
        assert!(ed.is_dirty() && ed.can_redo());
        ed.redo();
        assert!(!ed.is_dirty());
        ed.undo();
        ed.apply(Command::Rename { name: "B".into() }, Origin::You)
            .unwrap();
        ed.undo();
        assert!(
            ed.is_dirty(),
            "the saved state was dropped from redo, so nothing matches it now"
        );
    }

    #[test]
    fn a_new_change_clears_redo() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        ed.apply(Command::Rename { name: "One".into() }, Origin::You)
            .unwrap();
        ed.undo();
        ed.apply(Command::Rename { name: "Two".into() }, Origin::You)
            .unwrap();
        assert!(!ed.redo());
        assert_eq!(ed.project.name, "Two");
    }

    #[test]
    fn a_batch_is_one_step_and_all_or_nothing() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        for c in [clip("a", 0.0), clip("b", 3.0)] {
            ed.apply(Command::AddClip { clip: c }, Origin::You).unwrap();
        }
        let before = ed.project.clone();
        let swap = Command::Batch {
            commands: vec![
                Command::MoveClip {
                    id: "b".into(),
                    track: "v1".into(),
                    start: 0.0,
                },
                Command::MoveClip {
                    id: "a".into(),
                    track: "v1".into(),
                    start: 3.0,
                },
            ],
        };
        ed.apply(swap, Origin::You).unwrap();
        assert_eq!(
            (
                ed.project.clip("a").unwrap().start,
                ed.project.clip("b").unwrap().start
            ),
            (3.0, 0.0)
        );
        assert!(ed.undo());
        assert_eq!(ed.project, before);
        assert!(ed.redo());
        assert_eq!(ed.project.clip("a").unwrap().start, 3.0);

        // the second change is refused: the first is taken back, and nothing is recorded
        let steps = ed.history().len();
        let after = ed.project.clone();
        let bad = Command::Batch {
            commands: vec![
                Command::MoveClip {
                    id: "a".into(),
                    track: "v1".into(),
                    start: 9.0,
                },
                Command::MoveClip {
                    id: "nope".into(),
                    track: "v1".into(),
                    start: 0.0,
                },
            ],
        };
        assert_eq!(
            ed.apply(bad, Origin::You),
            Err(CommandError::NoClip("nope".into()))
        );
        assert_eq!(ed.project, after);
        assert_eq!(ed.history().len(), steps);
    }

    #[test]
    fn a_clip_cannot_run_past_the_end_of_its_file() {
        let mut p = Project::new("p", "Test");
        for (id, kind, duration) in [
            ("m1", MediaKind::Video, Some(5.0)),
            ("pic", MediaKind::Image, None),
        ] {
            p.media.push(Media {
                id: id.into(),
                name: id.into(),
                kind,
                duration,
                path: None,
                width: None,
                height: None,
                has_audio: false,
            });
        }
        let mut ed = Editor::new(p);
        let long = Clip {
            dur: 6.0,
            media: Some("m1".into()),
            ..clip("a", 0.0)
        };
        assert_eq!(
            ed.apply(Command::AddClip { clip: long }, Origin::You),
            Err(CommandError::PastMediaEnd("a".into()))
        );
        let ok = Clip {
            dur: 4.0,
            media: Some("m1".into()),
            ..clip("a", 0.0)
        };
        ed.apply(Command::AddClip { clip: ok }, Origin::You).unwrap();
        let trim = |source_in: f64, dur: f64| Command::TrimClip {
            id: "a".into(),
            start: 0.0,
            dur,
            source_in,
        };
        assert_eq!(
            ed.apply(trim(2.0, 4.0), Origin::You),
            Err(CommandError::PastMediaEnd("a".into()))
        );
        ed.apply(trim(1.0, 4.0), Origin::You).unwrap();
        // a picture lasts as long as you like
        let pic = Clip {
            dur: 60.0,
            media: Some("pic".into()),
            ..clip("p", 4.0)
        };
        ed.apply(Command::AddClip { clip: pic }, Origin::You).unwrap();
    }

    #[test]
    fn replaces_clips_tracks_markers_and_format_with_undo() {
        let mut ed = Editor::new(Project::new("p", "Test"));
        ed.apply(Command::AddClip { clip: clip("a", 0.0) }, Origin::You)
            .unwrap();
        let before = ed.project.clone();
        let mut louder = ed.project.clip("a").unwrap().clone();
        louder.look.volume = 1.5;
        louder.start = 2.0;
        ed.apply(Command::ReplaceClip { clip: louder }, Origin::You)
            .unwrap();
        let mut too_loud = ed.project.clip("a").unwrap().clone();
        too_loud.look.volume = 3.0;
        assert_eq!(
            ed.apply(Command::ReplaceClip { clip: too_loud }, Origin::You),
            Err(CommandError::OutOfRange("volume"))
        );
        let mut locked = ed.project.track("v1").unwrap().clone();
        locked.locked = true;
        ed.apply(Command::SetTrack { track: locked }, Origin::You)
            .unwrap();
        let mut moved = ed.project.clip("a").unwrap().clone();
        moved.start = 5.0;
        assert_eq!(
            ed.apply(Command::ReplaceClip { clip: moved }, Origin::You),
            Err(CommandError::Locked("v1".into()))
        );
        let markers = vec![
            Marker { t: 3.0, name: None },
            Marker {
                t: 1.0,
                name: Some("Beat".into()),
            },
        ];
        ed.apply(Command::SetMarkers { markers }, Origin::You).unwrap();
        assert_eq!(ed.project.markers[0].t, 1.0); // kept in time order
        assert_eq!(
            ed.apply(
                Command::SetFormat {
                    width: 1081,
                    height: 1920,
                    fps: 30
                },
                Origin::You
            ),
            Err(CommandError::OutOfRange("frame size"))
        );
        ed.apply(
            Command::SetFormat {
                width: 1080,
                height: 1920,
                fps: 60,
            },
            Origin::You,
        )
        .unwrap();
        assert_eq!(
            (ed.project.width, ed.project.height, ed.project.fps),
            (1080, 1920, 60)
        );
        while ed.undo() {}
        assert_eq!(ed.project.clips.len(), 0);
        ed.redo();
        assert_eq!(ed.project, before);
    }

    #[test]
    fn colours_a_track_with_a_label_colour_and_undo() {
        let mut ed = Editor::new(Project::new("p", "P"));
        let mut t = ed.project.tracks[1].clone();
        t.color = Some("magenta".into());
        assert!(ed.apply(Command::SetTrack { track: t.clone() }, Origin::You).is_err());
        t.color = Some("teal".into());
        ed.apply(Command::SetTrack { track: t }, Origin::You).unwrap();
        assert_eq!(ed.project.tracks[1].color.as_deref(), Some("teal"));
        assert!(ed.undo());
        assert_eq!(ed.project.tracks[1].color, None);
    }

    #[test]
    fn adds_and_removes_tracks_with_undo() {
        let mut ed = Editor::new(Project::new("p", "P"));
        let track = Track {
            id: "o1".into(),
            kind: tl_project::TrackKind::Overlay,
            name: None,
            locked: false,
            hidden: false,
            muted: false,
            volume: 1.0,
            color: None,
        };
        ed.apply(
            Command::AddTrack {
                track: track.clone(),
                index: Some(1),
            },
            Origin::You,
        )
        .unwrap();
        assert_eq!(ed.project.tracks[1].id, "o1");
        assert_eq!(
            ed.apply(
                Command::AddTrack {
                    track: track.clone(),
                    index: None
                },
                Origin::You
            ),
            Err(CommandError::TrackExists("o1".into()))
        );
        assert_eq!(
            ed.apply(Command::RemoveTrack { id: "v1".into() }, Origin::You),
            Err(CommandError::MainTrack)
        );
        ed.apply(Command::RemoveTrack { id: "o1".into() }, Origin::You)
            .unwrap();
        assert!(ed.project.track("o1").is_none());
        assert!(ed.undo());
        assert_eq!(ed.project.tracks[1].id, "o1"); // back in its place
    }
}
