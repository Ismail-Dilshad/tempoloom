//! Transitions for the export, the same table as the player's (apps/desktop/src/features/player/transitions.ts,
//! from the web editor's drawTrans). A transition sits on the cut before a clip (its `trans`), centred on the cut
//! and as long as its `dur` (no longer than either clip). While it runs, the clip before it (A) and the clip after
//! it (B) are drawn with changes: faded, moved, zoomed, turned, blurred or masked, and sometimes a colour over the
//! whole frame. Outside its own time each clip holds its first or last frame.
//!
//! The export turns each change into an FFmpeg expression that looks the value up per frame of the window (so
//! every frame is exactly what the player draws at that moment), and is the plain value outside it.

use std::fmt::Write as _;
use tl_project::{Clip, Project, TrackKind};

/// How one clip is drawn at a moment of a transition (the player's `Mod`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mod {
    pub alpha: f64,
    pub dx: f64,
    pub dy: f64,
    pub k: f64,
    pub rot: f64,
    pub blur: f64,
    /// Shown only left of this x (frame pixels), below this y, or inside a circle of this radius about the centre.
    pub clip_x: Option<f64>,
    pub clip_top: Option<f64>,
    pub clip_r: Option<f64>,
}

impl Mod {
    /// Not changed.
    pub const PLAIN: Mod = Mod {
        alpha: 1.0,
        dx: 0.0,
        dy: 0.0,
        k: 1.0,
        rot: 0.0,
        blur: 0.0,
        clip_x: None,
        clip_top: None,
        clip_r: None,
    };
    /// Not drawn at all.
    pub const HIDDEN: Mod = Mod {
        alpha: 0.0,
        ..Mod::PLAIN
    };
}

/// A colour over the whole frame, after both clips (added to it when `add`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wash {
    pub colour: [u8; 3],
    pub alpha: f64,
    pub add: bool,
}

/// Which side of the cut a clip is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// The clip before the cut.
    A,
    /// The clip after it.
    B,
}

/// What a transition draws at progress `p` (0 to 1) and time `t`: A's and B's main draw, a copy of one added
/// on top (glitch: its draw and its role), and a wash.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    pub a: Mod,
    pub b: Mod,
    pub copy: Option<(Role, Mod)>,
    pub wash: Option<Wash>,
}

/// The web's edEase: smooth in and out.
pub fn ease(u: f64) -> f64 {
    if u < 0.5 {
        4.0 * u * u * u
    } else {
        1.0 - (-2.0 * u + 2.0).powi(3) / 2.0
    }
}

/// The table (the player's transitionFrame), for a frame `w` by `h` pixels.
pub fn frame(kind: &str, p: f64, t: f64, w: f64, h: f64) -> Frame {
    let e = ease(p);
    let m = |f: &dyn Fn(&mut Mod)| {
        let mut x = Mod::PLAIN;
        f(&mut x);
        x
    };
    let plain = Frame {
        a: Mod::PLAIN,
        b: Mod::PLAIN,
        copy: None,
        wash: None,
    };
    // Only one of the two is drawn: A in the first half, B in the second.
    let one = |a: Mod, b: Mod| {
        if p < 0.5 {
            Frame {
                a,
                b: Mod::HIDDEN,
                ..plain
            }
        } else {
            Frame {
                a: Mod::HIDDEN,
                b,
                ..plain
            }
        }
    };
    match kind {
        "fade" => one(m(&|x| x.alpha = 1.0 - 2.0 * p), m(&|x| x.alpha = 2.0 * p - 1.0)),
        "slide" => Frame {
            a: m(&|x| x.dx = -e * w),
            b: m(&|x| x.dx = (1.0 - e) * w),
            ..plain
        },
        "push" => Frame {
            a: m(&|x| x.dy = -e * h),
            b: m(&|x| x.dy = (1.0 - e) * h),
            ..plain
        },
        "pushright" => Frame {
            a: m(&|x| x.dx = e * w),
            b: m(&|x| x.dx = (e - 1.0) * w),
            ..plain
        },
        "zoom" => Frame {
            a: m(&|x| {
                x.k = 1.0 + p * 0.5;
                x.alpha = 1.0 - p;
            }),
            b: m(&|x| {
                x.k = 0.85 + 0.15 * p;
                x.alpha = p;
            }),
            ..plain
        },
        "wipe" => Frame {
            b: m(&|x| x.clip_x = Some(e * w)),
            ..plain
        },
        "wipeup" => Frame {
            b: m(&|x| x.clip_top = Some(h - e * h)),
            ..plain
        },
        "blur" => Frame {
            a: m(&|x| x.blur = p * 30.0),
            b: m(&|x| {
                x.blur = (1.0 - p) * 30.0;
                x.alpha = e;
            }),
            ..plain
        },
        "white" | "dipwarm" => Frame {
            wash: Some(Wash {
                colour: if kind == "white" {
                    [255, 255, 255]
                } else {
                    [0xff, 0xbc, 0x84]
                },
                alpha: 1.0 - (p * 2.0 - 1.0).abs(),
                add: false,
            }),
            ..one(Mod::PLAIN, Mod::PLAIN)
        },
        "zoomblur" => one(
            m(&|x| {
                x.k = 1.0 + p * 1.2;
                x.blur = p * 40.0;
            }),
            m(&|x| {
                x.k = 1.6 - (p - 0.5) * 1.2;
                x.blur = (1.0 - p) * 40.0;
            }),
        ),
        "iris" => Frame {
            b: m(&|x| x.clip_r = Some(e * w.hypot(h) / 2.0)),
            ..plain
        },
        "whip" => {
            let b = (p * std::f64::consts::PI).sin() * 40.0;
            Frame {
                a: m(&|x| {
                    x.dx = -e * w;
                    x.blur = b;
                }),
                b: m(&|x| {
                    x.dx = (1.0 - e) * w;
                    x.blur = b;
                }),
                ..plain
            }
        }
        "spin" => one(
            m(&|x| {
                x.rot = p * 360.0;
                x.k = 1.0 - p * 0.8;
                x.alpha = 1.0 - p;
            }),
            m(&|x| {
                x.rot = (p - 1.0) * 360.0;
                x.k = 0.2 + (p - 0.5) * 1.6;
                x.alpha = p;
            }),
        ),
        "flash" => Frame {
            wash: Some(Wash {
                colour: [255, 255, 255],
                alpha: (1.0 - (p - 0.5).abs() * 4.0).max(0.0),
                add: true,
            }),
            ..one(Mod::PLAIN, Mod::PLAIN)
        },
        "glitch" => {
            let s = (t * 97.0).sin() * w * 0.04 * (1.0 - (p * 2.0 - 1.0).abs());
            let main = m(&|x| x.dx = s);
            let copy = m(&|x| {
                x.dx = -s * 1.5;
                x.alpha = 0.35;
            });
            Frame {
                copy: Some((if p < 0.5 { Role::A } else { Role::B }, copy)),
                ..one(main, main)
            }
        }
        "shake" => {
            let s = (1.0 - (p * 2.0 - 1.0).abs()) * w * 0.03;
            Frame {
                a: m(&|x| {
                    x.dx = (t * 71.0).sin() * s;
                    x.dy = (t * 53.0).cos() * s;
                }),
                b: m(&|x| {
                    x.dx = (t * 67.0).sin() * s;
                    x.dy = (t * 59.0).cos() * s;
                    x.alpha = p;
                }),
                ..plain
            }
        }
        // dissolve, and any other name
        _ => Frame {
            b: m(&|x| x.alpha = p),
            ..plain
        },
    }
}

/// A transition a clip takes part in: its kind, when it starts, how long it is, and the clip's side of it.
#[derive(Debug, Clone, PartialEq)]
pub struct Window {
    pub kind: String,
    pub t0: f64,
    pub d: f64,
    pub role: Role,
    /// The film's time at 0 here (a range export renders a part of the film): glitch and shake move with the
    /// film's own clock, as in the player.
    pub clock: f64,
}

impl Window {
    pub fn end(&self) -> f64 {
        self.t0 + self.d
    }
    /// The clip's draw at time `t` (inside the window), in a frame `w` by `h`.
    pub fn draw(&self, t: f64, w: f64, h: f64) -> Mod {
        let f = frame(
            &self.kind,
            ((t - self.t0) / self.d).clamp(0.0, 1.0),
            t + self.clock,
            w,
            h,
        );
        match self.role {
            Role::A => f.a,
            Role::B => f.b,
        }
    }
}

/// The transitions a picture clip takes part in: at its start (it is B) and at its end (it is A). Only on picture
/// tracks, between clips that touch (within 0.05 s).
pub fn windows(p: &Project, c: &Clip) -> Vec<Window> {
    let Some(track) = p.tracks.iter().find(|t| t.id == c.track) else {
        return vec![];
    };
    if !matches!(track.kind, TrackKind::Video | TrackKind::Overlay) {
        return vec![];
    }
    let on = |f: &dyn Fn(&Clip) -> bool| {
        p.clips
            .iter()
            .find(|o| o.track == c.track && o.id != c.id && f(o))
    };
    let mut out = vec![];
    if let (Some(tr), Some(a)) = (&c.look.trans, on(&|o| (o.end() - c.start).abs() < 0.05)) {
        let d = tr.dur.min(a.dur).min(c.dur);
        out.push(Window {
            kind: tr.kind.clone(),
            t0: c.start - d / 2.0,
            d,
            role: Role::B,
            clock: 0.0,
        });
    }
    if let Some(b) = on(&|o| (o.start - c.end()).abs() < 0.05)
        && let Some(tr) = &b.look.trans
    {
        let d = tr.dur.min(c.dur).min(b.dur);
        out.push(Window {
            kind: tr.kind.clone(),
            t0: b.start - d / 2.0,
            d,
            role: Role::A,
            clock: 0.0,
        });
    }
    out
}

/// How far before its start (head) and after its end (tail) a clip is drawn.
pub fn reach(windows: &[Window], c: &Clip) -> (f64, f64) {
    let head = windows
        .iter()
        .filter(|w| w.role == Role::B)
        .map(|w| c.start - w.t0)
        .fold(0.0, f64::max);
    let tail = windows
        .iter()
        .filter(|w| w.role == Role::A)
        .map(|w| w.end() - c.end())
        .fold(0.0, f64::max);
    (head, tail)
}

fn num(v: f64) -> String {
    let r = (v * 1e6).round() / 1e6;
    if r == r.trunc() {
        format!("{}", r as i64)
    } else {
        format!("{r}")
    }
}

/// A value that changes during windows, as an FFmpeg expression of the time `var` (seconds, `offset` added to get
/// the film's time): `plain` outside every window; inside, the value at each frame (frames at whole multiples of
/// 1/fps of the film's time), looked up per frame. Several windows' values are combined with `join`.
pub fn lookup(
    windows: &[Window],
    fps: u32,
    var: &str,
    offset: f64,
    plain: f64,
    value: &dyn Fn(&Window, f64) -> f64,
    multiply: bool,
) -> Option<String> {
    let step = 1.0 / fps as f64;
    let mut terms = String::new();
    for w in windows {
        let first = (w.t0 * fps as f64 - 1e-6).ceil() as i64;
        let last = (w.end() * fps as f64 - 1e-6).ceil() as i64; // the frames t0 <= n/fps < end
        for n in first..last {
            let t = n as f64 * step;
            let v = value(w, t);
            let change = if multiply { v - 1.0 } else { v - plain };
            if change.abs() < 1e-9 {
                continue;
            }
            // half a frame either side of the frame's time, in the filter's own time
            let (lo, hi) = (t - step / 2.0 - offset, t + step / 2.0 - offset);
            let _ = write!(
                terms,
                "+({})*gte({var},{})*lt({var},{})",
                num(change),
                num(lo),
                num(hi)
            );
        }
    }
    if terms.is_empty() {
        return None;
    }
    // Multiplied windows: each frame belongs to one window, so the changes add up the same way.
    Some(format!("({}{terms})", num(if multiply { 1.0 } else { plain })))
}

/// The blur steps of a layer: for each frame of its windows with a blur, the blur (frame pixels, before the
/// layer is zoomed) and the time span in the layer's own time.
pub fn blur_steps(windows: &[Window], fps: u32, offset: f64, w: f64, h: f64) -> Vec<(f64, f64, f64)> {
    let step = 1.0 / fps as f64;
    let mut out = vec![];
    for win in windows {
        let first = (win.t0 * fps as f64 - 1e-6).ceil() as i64;
        let last = (win.end() * fps as f64 - 1e-6).ceil() as i64;
        for n in first..last {
            let t = n as f64 * step;
            let m = win.draw(t, w, h);
            if m.blur > 0.05 && m.alpha > 0.0 {
                out.push((
                    m.blur / m.k.max(0.05),
                    t - step / 2.0 - offset,
                    t + step / 2.0 - offset,
                ));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eases_and_draws_as_the_player() {
        assert_eq!(ease(0.0), 0.0);
        assert_eq!(ease(0.5), 0.5);
        assert_eq!(ease(1.0), 1.0);
        let f = frame("slide", 0.25, 0.0, 1280.0, 720.0);
        assert!((f.a.dx + ease(0.25) * 1280.0).abs() < 1e-9);
        assert!((f.b.dx - (1.0 - ease(0.25)) * 1280.0).abs() < 1e-9);
        let f = frame("fade", 0.75, 0.0, 1280.0, 720.0);
        assert_eq!((f.a.alpha, f.b.alpha), (0.0, 0.5));
        let f = frame("flash", 0.5, 0.0, 1280.0, 720.0);
        assert_eq!(f.wash.unwrap().alpha, 1.0);
        assert!(f.wash.unwrap().add);
        let f = frame("glitch", 0.75, 1.0, 1280.0, 720.0);
        assert_eq!(f.copy.unwrap().0, Role::B);
        assert_eq!(frame("dissolve", 0.3, 0.0, 1.0, 1.0).b.alpha, 0.3);
        assert_eq!(frame("anything", 0.3, 0.0, 1.0, 1.0).b.alpha, 0.3);
    }

    #[test]
    fn looks_up_a_value_per_frame_of_the_window() {
        let w = Window {
            kind: "dissolve".into(),
            t0: 1.0,
            d: 0.1,
            role: Role::B,
            clock: 0.0,
        };
        // frames at 1.0, 1.033…, 1.066…: alpha 0, 1/3, 2/3
        let e = lookup(&[w], 30, "T", 0.5, 1.0, &|w, t| w.draw(t, 1.0, 1.0).alpha, true).unwrap();
        assert!(e.starts_with("(1+(-1)*gte(T,0.483333)*lt(T,0.516667)"), "{e}");
        assert_eq!(e.matches("gte(").count(), 3);
    }
}
