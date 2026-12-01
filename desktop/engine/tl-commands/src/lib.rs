//! The command bus: the only way a project changes.
//!
//! Manual edits (mouse, keyboard), the built-in AI and outside agents (MCP) all send the same
//! [`Command`]s, each with an [`Origin`]. The [`Editor`] applies them to a [`Project`], records the
//! inverse of each for undo, and keeps a history that says who did what. Because hands and AI share one
//! path, they mix freely: undo, redo and reviewing the AI's changes work the same for both.

use serde::{Deserialize, Serialize};
use tl_project::{Clip, Id, Project};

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
}

impl Editor {
    pub fn new(project: Project) -> Self {
        Self {
            project,
            done: Vec::new(),
            undone: Vec::new(),
        }
    }

    /// Applies a command; on success it can be undone, and anything undone before can no longer be redone.
    pub fn apply(&mut self, command: Command, origin: Origin) -> Result<(), CommandError> {
        let undo = run(&mut self.project, &command)?;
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
            let c = p.clip_mut(id).expect("found above");
            let undo = Command::TrimClip {
                id: id.clone(),
                start: c.start,
                dur: c.dur,
                source_in: c.source_in,
            };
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
        }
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
        ed.project.tracks[0].locked = true;
        assert_eq!(
            ed.apply(Command::AddClip { clip: clip("b", 0.0) }, Origin::You),
            Err(CommandError::Locked("v1".into()))
        );
        ed.project.tracks[0].locked = false;
        assert_eq!(ed.project, before);
        assert!(ed.history().is_empty());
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
}
