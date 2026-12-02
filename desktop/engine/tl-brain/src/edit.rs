//! Lessons from one of the user's own edits: the habits a project shows (its format, how often it cuts and how
//! it opens, its transitions, how its titles and captions look, its colour grade, how its music sits and how it
//! uses speed). Each needs enough of the edit to agree before it is offered, and says what it was counted from;
//! a near-empty project offers nothing. Like a video's lessons, nothing is saved until the user approves.

use crate::lessons::{Lesson, lesson, median, quantile, secs};
use crate::{Domain, Kind};
use tl_project::{Clip, MAIN_TRACK, Project, TrackKind};

/// The most common value and how many have it (ties go to the first seen).
fn most<T: PartialEq + Clone>(values: &[T]) -> Option<(T, usize)> {
    let mut best: Option<(T, usize)> = None;
    for v in values {
        let n = values.iter().filter(|x| *x == v).count();
        if best.as_ref().is_none_or(|(_, m)| n > *m) {
            best = Some((v.clone(), n));
        }
    }
    best
}

fn kind_of(p: &Project, c: &Clip) -> Option<TrackKind> {
    p.track(&c.track).map(|t| t.kind)
}

/// "warm", "#ffcc00" → a word for a colour the user would recognise (or the code itself).
fn colour_name(hex: &str) -> String {
    let h = hex.trim_start_matches('#').to_lowercase();
    let named = [
        ("ffffff", "white"),
        ("000000", "black"),
        ("ffff00", "yellow"),
        ("ffcc00", "yellow"),
        ("ff0000", "red"),
        ("00ff00", "green"),
    ];
    named
        .iter()
        .find(|(c, _)| *c == h)
        .map(|(_, n)| n.to_string())
        .unwrap_or_else(|| format!("#{h}"))
}

/// The lessons an edit gives (`p`: the project as it is now).
pub fn edit_lessons(p: &Project) -> Vec<Lesson> {
    let mut out = vec![];
    let length = p.duration();
    let visual: Vec<&Clip> = p
        .clips
        .iter()
        .filter(|c| matches!(kind_of(p, c), Some(TrackKind::Video | TrackKind::Overlay)) && c.media.is_some())
        .collect();
    if p.clips.len() < 3 || length < 3.0 {
        return out;
    }

    // its format
    let r = p.width as f64 / p.height.max(1) as f64;
    let (shape, ratio) = if r < 0.6 {
        ("vertical", "9:16")
    } else if r < 0.9 {
        ("portrait", "4:5")
    } else if r < 1.2 {
        ("square", "1:1")
    } else {
        ("wide", "16:9")
    };
    out.push(lesson(
        Domain::Editing,
        Kind::Preference,
        format!("You edit {shape} at {} fps", p.fps),
        format!(
            "Your edits are {shape} ({ratio}), {} × {} at {} fps, about {} long.",
            p.width,
            p.height,
            p.fps,
            secs(length)
        ),
        &["format", "key:format"],
        format!("{} × {}, {}", p.width, p.height, secs(length)),
    ));

    // how often it cuts, and how it opens
    let mut main: Vec<&Clip> = p
        .clips
        .iter()
        .filter(|c| c.track == MAIN_TRACK && c.media.is_some())
        .collect();
    main.sort_by(|a, b| a.start.total_cmp(&b.start));
    let shots: Vec<f64> = main.iter().map(|c| c.dur).filter(|d| *d > 0.05).collect();
    if shots.len() >= 4 {
        let mut sorted = shots.clone();
        let mid = median(&mut sorted);
        let (lo, hi) = (quantile(&sorted, 0.15), quantile(&sorted, 0.85));
        out.push(lesson(
            Domain::Editing,
            Kind::Preference,
            format!("You cut about every {}", secs(mid)),
            format!(
                "Your shots last about {} (most between {} and {}).",
                secs(mid),
                secs(lo),
                secs(hi)
            ),
            &["cuts", "rhythm", "pacing", "key:rhythm"],
            format!("{} shots on the main track", shots.len()),
        ));
        if shots.len() >= 8 {
            let mut open = shots[..3].to_vec();
            let mut rest = shots[3..].to_vec();
            let (a, b) = (median(&mut open), median(&mut rest));
            if a <= b * 0.65 {
                out.push(lesson(
                    Domain::Editing,
                    Kind::Preference,
                    "You open with quicker shots".into(),
                    format!(
                        "Your first shots last about {}, then about {}: a fast hook, then room to breathe.",
                        secs(a),
                        secs(b)
                    ),
                    &["hook", "opening", "pacing", "key:hook"],
                    format!("first 3 shots against the other {}", rest.len()),
                ));
            }
        }
    }

    // its transitions
    let trans: Vec<(&str, f64)> = visual
        .iter()
        .filter_map(|c| c.look.trans.as_ref())
        .map(|t| (t.kind.as_str(), t.dur))
        .collect();
    if trans.len() >= 2 {
        let kinds: Vec<&str> = trans.iter().map(|t| t.0).collect();
        if let Some((kind, n)) = most(&kinds) {
            let mut durs: Vec<f64> = trans.iter().filter(|t| t.0 == kind).map(|t| t.1).collect();
            let d = median(&mut durs);
            let name = kind.replace(['-', '_'], " ");
            out.push(lesson(
                Domain::Both,
                Kind::Preference,
                format!("Your transition: {name}"),
                if trans.len() * 2 < shots.len() {
                    format!(
                        "You join some shots with a {name} of about {}; most are straight cuts.",
                        secs(d)
                    )
                } else {
                    format!("You join shots with a {name} of about {}.", secs(d))
                },
                &["transitions", "key:transitions"],
                format!("{n} of {} transitions", trans.len()),
            ));
        }
    } else if trans.is_empty() && shots.len() >= 6 {
        out.push(lesson(
            Domain::Editing,
            Kind::Preference,
            "You use straight cuts".into(),
            "You join shots with plain cuts, no transitions.".into(),
            &["transitions", "cut", "key:transitions"],
            format!("{} shots, no transitions", shots.len()),
        ));
    }

    // how its titles look
    let texts: Vec<&Clip> = p
        .clips
        .iter()
        .filter(|c| kind_of(p, c) == Some(TrackKind::Text) && c.look.caption.is_none() && c.text.is_some())
        .collect();
    if texts.len() >= 2 {
        let share = |n: usize| n * 3 >= texts.len() * 2;
        let mut traits = vec![];
        let colours: Vec<String> = texts
            .iter()
            .filter_map(|c| c.look.color.clone())
            .map(|c| c.to_lowercase())
            .collect();
        if let Some((c, n)) = most(&colours)
            && share(n)
        {
            traits.push(colour_name(&c));
        }
        if share(texts.iter().filter(|c| c.look.upper).count()) {
            traits.push("in capitals".into());
        }
        if share(texts.iter().filter(|c| c.look.text_box).count()) {
            traits.push("on a box".into());
        } else if share(texts.iter().filter(|c| c.look.stroke > 0.0).count()) {
            traits.push("with an outline".into());
        } else if share(texts.iter().filter(|c| c.look.shadow).count()) {
            traits.push("with a shadow".into());
        }
        let mut sizes: Vec<f64> = texts.iter().filter_map(|c| c.look.size).collect();
        if sizes.len() * 3 >= texts.len() * 2 {
            let s = median(&mut sizes);
            traits.push(format!("about {} px", s.round()));
        }
        if traits.len() >= 2 {
            out.push(lesson(
                Domain::Both,
                Kind::Preference,
                "How your titles look".into(),
                format!("Your titles are {}.", traits.join(", ")),
                &["text", "titles", "typography", "key:text"],
                format!("{} text clips", texts.len()),
            ));
        }
    }

    // how its captions look
    let caps: Vec<&Clip> = p.clips.iter().filter(|c| c.look.caption.is_some()).collect();
    if caps.len() >= 3 {
        let looks: Vec<&str> = caps
            .iter()
            .filter_map(|c| c.look.caption.as_ref())
            .map(|c| c.look.as_str())
            .collect();
        let words: Vec<f64> = caps
            .iter()
            .map(|c| c.look.caption.as_ref().map_or(0, |k| k.words.len()) as f64)
            .filter(|n| *n > 0.0)
            .collect();
        if let Some((look, n)) = most(&looks) {
            let per = if words.is_empty() {
                None
            } else {
                Some(words.iter().sum::<f64>() / words.len() as f64)
            };
            let hl = caps
                .iter()
                .filter_map(|c| c.look.caption.as_ref()?.hl.clone())
                .next();
            let mut body = format!("Your captions use the {look} look");
            if let Some(per) = per {
                body.push_str(&format!(", about {} words at a time", per.round()));
            }
            if let Some(hl) = hl {
                body.push_str(&format!(", highlighted in {}", colour_name(&hl)));
            }
            body.push('.');
            out.push(lesson(
                Domain::Editing,
                Kind::Preference,
                format!("Captions: {look}"),
                body,
                &["captions", "key:captions"],
                format!("{n} of {} captions", caps.len()),
            ));
        }
    }

    // its colour grade
    if visual.len() >= 2 {
        let mut words = vec![];
        let mut why = vec![];
        let mut check = |get: fn(&Clip) -> f64, up: &'static str, down: &'static str, name: &str| {
            let vals: Vec<f64> = visual.iter().map(|c| get(c)).filter(|v| *v != 0.0).collect();
            if vals.len() * 2 < visual.len() || vals.len() < 2 {
                return;
            }
            let ups = vals.iter().filter(|v| **v > 0.0).count();
            let mut sorted = vals.clone();
            let m = median(&mut sorted);
            if ups == vals.len() || ups == 0 {
                words.push(if m > 0.0 { up } else { down });
                why.push(format!("{name} {m:+.0}"));
            }
        };
        check(|c| c.look.adj.temperature, "warmer", "cooler", "temperature");
        check(
            |c| c.look.adj.saturation,
            "more saturated",
            "less saturated",
            "saturation",
        );
        check(
            |c| c.look.adj.contrast,
            "with more contrast",
            "softer",
            "contrast",
        );
        check(|c| c.look.adj.brightness, "brighter", "darker", "brightness");
        if !words.is_empty() {
            out.push(lesson(
                Domain::Editing,
                Kind::Preference,
                "Your colour grade".into(),
                format!("You grade your footage {}.", words.join(", ")),
                &["colour", "grade", "key:grade"],
                format!("{} on {} clips", why.join(", "), visual.len()),
            ));
        }
    }

    // how its music sits
    let music: Vec<&Clip> = p
        .clips
        .iter()
        .filter(|c| kind_of(p, c) == Some(TrackKind::Audio) && c.media.is_some() && !c.look.muted)
        .collect();
    if !music.is_empty() {
        let mut vols: Vec<f64> = music.iter().map(|c| c.look.volume).collect();
        let v = median(&mut vols);
        // the voice: footage with sound of its own, kept up
        let voiced = visual.iter().any(|c| {
            !c.look.muted
                && c.look.volume >= 0.8
                && c.media
                    .as_deref()
                    .and_then(|m| p.media(m))
                    .is_some_and(|m| m.has_audio)
        });
        if v <= 0.6 && voiced {
            out.push(lesson(
                Domain::Editing,
                Kind::Preference,
                "You keep music under the voice".into(),
                format!(
                    "Your music sits at about {}% so the voice stays clear.",
                    (v * 100.0).round()
                ),
                &["music", "mix", "key:music"],
                format!("{} music clips", music.len()),
            ));
        }
        let fades = music
            .iter()
            .filter(|c| c.look.fade_in > 0.0 || c.look.fade_out > 0.0)
            .count();
        if fades * 2 >= music.len() && fades >= 1 {
            let mut lens: Vec<f64> = music
                .iter()
                .flat_map(|c| [c.look.fade_in, c.look.fade_out])
                .filter(|f| *f > 0.0)
                .collect();
            out.push(lesson(
                Domain::Editing,
                Kind::Preference,
                "You fade music in and out".into(),
                format!(
                    "Your music fades in and out over about {}, never starting or stopping hard.",
                    secs(median(&mut lens))
                ),
                &["music", "fades", "key:fades"],
                format!("{fades} of {} music clips", music.len()),
            ));
        }
    }

    // how it uses speed
    let speeds: Vec<f64> = visual
        .iter()
        .map(|c| c.look.speed)
        .filter(|s| (*s - 1.0).abs() > 0.01)
        .collect();
    if speeds.len() >= 2 {
        let fast = speeds.iter().filter(|s| **s > 1.0).count();
        let mut sorted = speeds.clone();
        let m = median(&mut sorted);
        let (title, body) = if fast * 2 >= speeds.len() {
            (
                "You speed shots up",
                format!("You often play shots faster (about {m:.1}×) to keep the pace up."),
            )
        } else {
            (
                "You slow moments down",
                format!("You often slow shots down (about {m:.2}×) to let a moment land."),
            )
        };
        out.push(lesson(
            Domain::Editing,
            Kind::Preference,
            title.into(),
            body,
            &["speed", "key:speed"],
            format!("{} clips at another speed", speeds.len()),
        ));
    }

    // every lesson says which edit it came from
    let name = p.name.trim();
    if !name.is_empty() {
        for l in &mut out {
            l.draft.body = format!("{} (in {name})", l.draft.body.trim_end_matches('.'));
            l.draft.body.push('.');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tl_project::{Caption, Look, Track, Transition};

    fn track(id: &str, kind: TrackKind) -> Track {
        Track {
            id: id.into(),
            kind,
            name: None,
            locked: false,
            hidden: false,
            muted: false,
            volume: 1.0,
            color: None,
        }
    }
    fn clip(id: &str, track: &str, start: f64, dur: f64, look: Look) -> Clip {
        Clip {
            id: id.into(),
            track: track.into(),
            start,
            dur,
            source_in: 0.0,
            media: Some("m".into()),
            text: None,
            keyframes: Default::default(),
            look,
        }
    }
    fn look() -> Look {
        serde_json::from_str("{}").unwrap()
    }

    fn project() -> Project {
        let mut p = Project::new("p", "Summer vlog");
        p.width = 1080;
        p.height = 1920;
        // the footage has its own sound (a voice)
        p.media = vec![
            serde_json::from_value(
                serde_json::json!({"id": "m", "name": "talk.mp4", "kind": "video", "has_audio": true}),
            )
            .unwrap(),
        ];
        p.tracks = vec![
            track("t1", TrackKind::Text),
            track(MAIN_TRACK, TrackKind::Video),
            track("a1", TrackKind::Audio),
        ];
        // three quick shots, then about 3 s each, joined by short dissolves; warmer and more saturated
        let durs = [0.8, 1.0, 0.9, 3.0, 3.2, 2.8, 3.0, 3.1];
        let mut at = 0.0;
        for (i, d) in durs.iter().enumerate() {
            let mut l = look();
            l.adj.temperature = 20.0;
            l.adj.saturation = 12.0;
            if i % 3 == 1 {
                l.trans = Some(Transition {
                    kind: "dissolve".into(),
                    dur: 0.4,
                });
            }
            p.clips.push(clip(&format!("v{i}"), MAIN_TRACK, at, *d, l));
            at += d;
        }
        for (i, s) in [0.0, 5.0, 10.0].iter().enumerate() {
            let mut l = look();
            l.color = Some("#FFFFFF".into());
            l.upper = true;
            l.text_box = true;
            l.size = Some(72.0);
            let mut c = clip(&format!("t{i}"), "t1", *s, 2.0, l);
            c.media = None;
            c.text = Some("Hello".into());
            p.clips.push(c);
        }
        let mut l = look();
        l.volume = 0.3;
        l.fade_in = 1.0;
        l.fade_out = 2.0;
        p.clips.push(clip("music", "a1", 0.0, at, l));
        p
    }

    #[test]
    fn learns_your_habits_from_an_edit() {
        let got = edit_lessons(&project());
        let titles: Vec<&str> = got.iter().map(|l| l.draft.title.as_str()).collect();
        assert_eq!(
            titles,
            [
                "You edit vertical at 30 fps",
                "You cut about every 2.9 s",
                "You open with quicker shots",
                "Your transition: dissolve",
                "How your titles look",
                "Your colour grade",
                "You keep music under the voice",
                "You fade music in and out"
            ]
        );
        let by = |t: &str| got.iter().find(|l| l.draft.title == t).unwrap();
        assert_eq!(
            by("How your titles look").draft.body,
            "Your titles are white, in capitals, on a box, about 72 px (in Summer vlog)."
        );
        assert_eq!(
            by("Your colour grade").draft.body,
            "You grade your footage warmer, more saturated (in Summer vlog)."
        );
        assert!(got.iter().all(|l| l.draft.kind == Kind::Preference));
        assert!(
            got.iter()
                .all(|l| l.draft.tags.iter().any(|t| t.starts_with("key:")))
        );
        assert!(got.iter().all(|l| crate::clean(l.draft.clone()).is_ok()));
    }

    #[test]
    fn captions_and_speed_when_there_are_enough() {
        let mut p = project();
        for c in p.clips.iter_mut().filter(|c| c.track == MAIN_TRACK).take(3) {
            c.look.speed = 1.5;
        }
        for i in 0..3 {
            let mut l = look();
            l.caption = Some(Caption {
                look: "karaoke".into(),
                words: vec![],
                lang: None,
                hl: Some("#ffff00".into()),
            });
            let mut c = clip(&format!("cap{i}"), "t1", 20.0 + i as f64, 1.0, l);
            c.media = None;
            c.text = Some("words".into());
            p.clips.push(c);
        }
        let got = edit_lessons(&p);
        let cap = got.iter().find(|l| l.draft.title == "Captions: karaoke").unwrap();
        assert!(
            cap.draft
                .body
                .starts_with("Your captions use the karaoke look, highlighted in yellow")
        );
        assert!(got.iter().any(|l| l.draft.title == "You speed shots up"));
    }

    /// Reads a real saved project: `TL_EDIT_FILE=project.json cargo test -p tl-brain learns_from_a_real_project -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn learns_from_a_real_project() {
        let text = std::fs::read_to_string(std::env::var("TL_EDIT_FILE").expect("TL_EDIT_FILE")).unwrap();
        let p: Project = serde_json::from_str(&text).unwrap();
        println!("{} clips, {:.1} s", p.clips.len(), p.duration());
        for l in edit_lessons(&p) {
            println!("- {} | {} | {}", l.draft.title, l.draft.body, l.why);
        }
    }

    #[test]
    fn a_near_empty_edit_teaches_nothing() {
        let mut p = Project::new("p", "Empty");
        p.clips.push(clip("v", MAIN_TRACK, 0.0, 5.0, look()));
        assert!(edit_lessons(&p).is_empty());
    }
}
