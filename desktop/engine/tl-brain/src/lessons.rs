//! Lessons from a studied video: what its measurements say about how it is made (its shape and length, its cut
//! rhythm, a faster opening, its colour look, its mix and its pauses), each with the numbers behind it. They are
//! offered for the user to approve; nothing is saved until they do.

use crate::{Domain, Draft, Kind};
use serde::{Deserialize, Serialize};

/// What a video's study measured (tl-media's study, in the brain's own terms).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct VideoFacts {
    pub duration: f64,
    pub studied: f64,
    pub width: u32,
    pub height: u32,
    pub cuts: Vec<f64>,
    pub brightness: f64,
    pub saturation: f64,
    pub warmth: f64,
    pub has_audio: bool,
    pub loudness: Option<f64>,
    pub silences: Vec<(f64, f64)>,
}

/// A lesson to approve: what would be saved, why (the measurements behind it), and the title of what it would
/// replace (learned before from the same source; see [`crate::Brain::known`]).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Lesson {
    pub draft: Draft,
    pub why: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaces: Option<String>,
}

pub(crate) fn lesson(
    domain: Domain,
    kind: Kind,
    title: String,
    body: String,
    tags: &[&str],
    why: String,
) -> Lesson {
    Lesson {
        draft: Draft {
            domain,
            kind,
            title,
            body,
            tags: tags.iter().map(|t| t.to_string()).collect(),
        },
        why,
        replaces: None,
    }
}

/// Seconds, short: 1.8 s, 12 s, 2 min 5 s.
pub(crate) fn secs(s: f64) -> String {
    if s < 10.0 {
        format!("{:.1} s", s).replace(".0 s", " s")
    } else if s < 90.0 {
        format!("{} s", s.round())
    } else {
        let m = (s / 60.0).floor();
        format!("{} min {} s", m, (s - m * 60.0).round())
    }
}

pub(crate) fn median(v: &mut [f64]) -> f64 {
    v.sort_by(|a, b| a.total_cmp(b));
    if v.is_empty() {
        0.0
    } else if v.len() % 2 == 1 {
        v[v.len() / 2]
    } else {
        (v[v.len() / 2 - 1] + v[v.len() / 2]) / 2.0
    }
}

pub(crate) fn quantile(sorted: &[f64], q: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    sorted[((sorted.len() - 1) as f64 * q).round() as usize]
}

/// The lessons a video's facts give (`name`: how the video is called in them).
pub fn lessons(f: &VideoFacts, name: &str) -> Vec<Lesson> {
    let mut out = vec![];
    let length = if f.duration > 0.0 { f.duration } else { f.studied };
    let span = f.studied.max(0.1);

    // its shape and length
    if f.width > 0 && f.height > 0 && length > 0.0 {
        let r = f.width as f64 / f.height as f64;
        let (shape, use_for) = if r < 0.8 {
            ("Vertical", "made for phones (Reels, TikTok, Shorts)")
        } else if r < 1.2 {
            ("Square", "made for feeds")
        } else {
            ("Wide", "made for YouTube and big screens")
        };
        let ratio = if r < 0.6 {
            "9:16"
        } else if r < 0.9 {
            "4:5"
        } else if r < 1.2 {
            "1:1"
        } else if r < 2.0 {
            "16:9"
        } else {
            "cinema wide"
        };
        out.push(lesson(
            Domain::Editing,
            Kind::Style,
            format!("{shape} video, about {}", secs(length)),
            format!("{shape} ({ratio}), {use_for}, and about {} long.", secs(length)),
            &["format", "length", "key:format"],
            format!("{} × {}, {}", f.width, f.height, secs(length)),
        ));
    }

    // its cut rhythm
    let mut bounds = vec![0.0];
    bounds.extend(f.cuts.iter().copied().filter(|&c| c > 0.0 && c < span));
    bounds.push(span);
    let shots: Vec<f64> = bounds
        .windows(2)
        .map(|w| w[1] - w[0])
        .filter(|d| *d > 0.05)
        .collect();
    if f.cuts.len() >= 2 && span >= 5.0 {
        let mut sorted = shots.clone();
        let mid = median(&mut sorted);
        let (lo, hi) = (quantile(&sorted, 0.15), quantile(&sorted, 0.85));
        let feel = if mid < 1.2 {
            "very fast, energetic cutting"
        } else if mid < 2.5 {
            "quick cutting that keeps attention"
        } else if mid < 5.0 {
            "a calm, steady rhythm"
        } else {
            "long shots that let moments play"
        };
        out.push(lesson(
            Domain::Editing,
            Kind::Style,
            format!("Cut about every {}", secs(mid)),
            format!(
                "Shots last about {} (most between {} and {}): {feel}.",
                secs(mid),
                secs(lo),
                secs(hi)
            ),
            &["cuts", "rhythm", "pacing", "key:rhythm"],
            format!("{} cuts in {}", f.cuts.len(), secs(span)),
        ));
        // a faster opening
        let opening = (span * 0.15).clamp(4.0, 10.0);
        if span >= 15.0 && f.cuts.len() >= 4 {
            let early: Vec<f64> = f.cuts.iter().copied().filter(|&c| c <= opening).collect();
            let later = f.cuts.len() - early.len();
            let early_rate = early.len() as f64 / opening;
            let later_rate = later as f64 / (span - opening).max(1.0);
            if early.len() >= 2 && early_rate >= later_rate * 1.6 {
                let (a, b) = (
                    opening / (early.len() as f64 + 1.0),
                    (span - opening) / (later as f64 + 1.0),
                );
                out.push(lesson(
                    Domain::Editing,
                    Kind::Technique,
                    "Hook with faster cuts at the start".into(),
                    format!("The first {} cut about every {}, then it settles to about every {}: grab attention, then let it breathe.", secs(opening), secs(a), secs(b)),
                    &["hook", "opening", "pacing", "key:hook"],
                    format!("{} cuts in the first {}, {} after", early.len(), secs(opening), later),
                ));
            }
        }
    } else if f.cuts.is_empty() && span >= 8.0 && f.width > 0 {
        out.push(lesson(
            Domain::Editing,
            Kind::Style,
            "Long takes, no cuts".into(),
            format!(
                "One continuous shot for {}: let it play rather than chopping it up.",
                secs(span)
            ),
            &["cuts", "long take", "key:rhythm"],
            format!("no cuts in {}", secs(span)),
        ));
    }

    // its colour look
    if f.width > 0 {
        let mut words = vec![];
        let mut advice = vec![];
        if f.brightness > 0.6 {
            words.push("bright");
            advice.push("lift the exposure, keep shadows open");
        } else if f.brightness < 0.32 {
            words.push("dark, moody");
            advice.push("keep it low-key with deep shadows");
        }
        if f.saturation > 0.55 {
            words.push("vivid");
            advice.push("push the colour");
        } else if f.saturation < 0.22 {
            words.push("muted");
            advice.push("pull the colour back");
        }
        if f.warmth > 0.2 {
            words.push("warm");
            advice.push("lean to orange tones");
        } else if f.warmth < -0.2 {
            words.push("cool");
            advice.push("lean to blue tones");
        }
        if !words.is_empty() {
            let look = words.join(", ");
            out.push(lesson(
                Domain::Editing,
                Kind::Style,
                format!("A {look} colour look"),
                format!("The picture is {look}: {}.", advice.join(", ")),
                &["colour", "grade", "look", "key:look"],
                format!(
                    "brightness {:.0}%, saturation {:.0}%, warmth {:+.0}",
                    f.brightness * 100.0,
                    f.saturation * 100.0,
                    f.warmth * 100.0
                ),
            ));
        }
    }

    // its mix
    if let Some(l) = f.loudness {
        let (title, body) = if l > -11.0 {
            (
                "A very loud, dense mix",
                "The sound is pushed hard (louder than most platforms play it): punchy, with little quiet.",
            )
        } else if l >= -17.0 {
            (
                "Mix to streaming loudness",
                "The sound sits at streaming level (about -14 LUFS): clear and full on phones and YouTube.",
            )
        } else if l >= -24.0 {
            (
                "A gentle, quieter mix",
                "The sound is mixed softly, leaving room for quiet moments.",
            )
        } else {
            (
                "A very quiet mix",
                "The sound is mixed very low, like a broadcast or a film with wide dynamics.",
            )
        };
        out.push(lesson(
            Domain::Editing,
            Kind::Style,
            title.into(),
            body.into(),
            &["sound", "mix", "loudness", "key:mix"],
            format!("{l:.1} LUFS"),
        ));
    }

    // its pauses
    if f.has_audio && f.loudness.is_some() && span >= 15.0 {
        let gaps: Vec<f64> = f
            .silences
            .iter()
            .map(|(s, e)| e - s)
            .filter(|d| *d > 0.0 && *d < span * 0.5)
            .collect();
        let longest = gaps.iter().copied().fold(0.0, f64::max);
        let per_minute = gaps.len() as f64 / (span / 60.0);
        // short silences are the gaps of speech; with none at all it is likely music, which says nothing of pauses
        if gaps.len() >= 2 && longest < 0.6 {
            out.push(lesson(
                Domain::Editing,
                Kind::Technique,
                "Cut out the pauses".into(),
                "Pauses are trimmed tight: no silence lasts longer than about half a second, so it never drags.".into(),
                &["pauses", "silence", "pacing", "key:pauses"],
                format!("{} short silences, the longest {}", gaps.len(), secs(longest)),
            ));
        } else if longest >= 1.2 && per_minute >= 2.0 {
            out.push(lesson(
                Domain::Editing,
                Kind::Technique,
                "Let moments breathe".into(),
                format!(
                    "It keeps pauses of up to {}: room for a line to land before the next.",
                    secs(longest)
                ),
                &["pauses", "silence", "pacing", "key:pauses"],
                format!("{} silences, about {:.0} a minute", gaps.len(), per_minute),
            ));
        }
    }

    // every lesson says where it came from
    for l in &mut out {
        if !name.is_empty() {
            l.draft.body = format!("{} (as in {name})", l.draft.body.trim_end_matches('.'));
            l.draft.body.push('.');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts() -> VideoFacts {
        VideoFacts {
            duration: 60.0,
            studied: 60.0,
            width: 1080,
            height: 1920,
            // fast at the start, then about every 3 s
            cuts: vec![
                0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 8.0, 11.0, 14.0, 17.0, 20.0, 23.0, 26.0, 29.0, 32.0, 35.0,
                38.0, 41.0, 44.0, 47.0, 50.0, 53.0, 56.0,
            ],
            brightness: 0.7,
            saturation: 0.6,
            warmth: 0.3,
            has_audio: true,
            loudness: Some(-14.2),
            silences: vec![(10.0, 10.3), (30.0, 30.4)],
        }
    }

    #[test]
    fn learns_shape_rhythm_hook_look_mix_and_pauses() {
        let got = lessons(&facts(), "vlog.mp4");
        let titles: Vec<&str> = got.iter().map(|l| l.draft.title.as_str()).collect();
        assert_eq!(
            titles,
            [
                "Vertical video, about 60 s",
                "Cut about every 3 s",
                "Hook with faster cuts at the start",
                "A bright, vivid, warm colour look",
                "Mix to streaming loudness",
                "Cut out the pauses"
            ]
        );
        assert!(got[1].why.starts_with("23 cuts in 60 s"));
        assert!(got.iter().all(|l| l.draft.body.ends_with("(as in vlog.mp4).")));
        assert!(got.iter().all(|l| crate::clean(l.draft.clone()).is_ok()));
    }

    #[test]
    fn a_single_shot_with_a_quiet_neutral_look() {
        let f = VideoFacts {
            duration: 20.0,
            studied: 20.0,
            width: 1920,
            height: 1080,
            brightness: 0.45,
            saturation: 0.35,
            warmth: 0.0,
            ..VideoFacts::default()
        };
        let got = lessons(&f, "");
        let titles: Vec<&str> = got.iter().map(|l| l.draft.title.as_str()).collect();
        assert_eq!(titles, ["Wide video, about 20 s", "Long takes, no cuts"]);
    }
}
