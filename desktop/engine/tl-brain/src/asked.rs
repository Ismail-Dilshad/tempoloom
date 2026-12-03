//! Lessons for what the user asked to learn: when they teach the brain with a prompt ("learn its transitions
//! and colour"), the AI they chose in Settings → AI Models reads what was measured (the measured lessons and
//! their numbers) with the prompt and writes a few lessons about it. [`request`] is what the AI is told, and
//! [`parse`] keeps only what fits a lesson from its answer: a short list, plain text, each clearly marked as
//! written by the AI. They go to the same review as the measured lessons; nothing is saved until the user
//! chooses it. The AI never sees the video itself, only the numbers.

use crate::lessons::Lesson;
use crate::{Domain, Draft, Kind};
use serde::Deserialize;

/// The most lessons kept from one answer.
pub const MOST: usize = 5;
/// The longest prompt used (in characters).
pub const PROMPT_MOST: usize = 600;
const TITLE_MOST: usize = 80;
const BODY_MOST: usize = 420;

/// What the AI is told (the system prompt), and what it is asked (the message).
pub fn request(prompt: &str, name: &str, measured: &[Lesson]) -> (String, String) {
    let system = "You help a video editor build their editing knowledge. You get measurements of one video \
        (its cuts, length, shape, colour and sound) and what the editor wants to learn from it. Write short, \
        practical lessons an editor can apply in their own edits, based only on the measurements and on \
        well-known editing practice. Never claim to have seen or heard the video; when the measurements can't \
        answer what they asked, say what to look for instead. Answer with JSON only: an array of at most 5 \
        objects with \"title\" (under 10 words), \"body\" (one to three sentences), \"kind\" (one of \
        principle, technique, style, rule, recipe, avoid) and \"domain\" (editing or motion)."
        .to_string();
    let facts = if measured.is_empty() {
        "Nothing clear was measured.".to_string()
    } else {
        measured
            .iter()
            .map(|l| format!("- {}: {} (measured: {})", l.draft.title, l.draft.body, l.why))
            .collect::<Vec<_>>()
            .join("\n")
    };
    let prompt: String = prompt.trim().chars().take(PROMPT_MOST).collect();
    let message =
        format!("The video: {name}\n\nWhat was measured:\n{facts}\n\nWhat I want to learn from it: {prompt}");
    (system, message)
}

#[derive(Deserialize)]
struct Written {
    #[serde(default)]
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    domain: Option<String>,
}

/// The lessons in the AI's answer (`by`: the model, named in each lesson's why). Text around the JSON, a
/// code fence, unknown kinds and over-long text are all handled; anything that is not a lesson is dropped.
pub fn parse(answer: &str, prompt: &str, by: &str) -> Vec<Lesson> {
    let (Some(start), Some(end)) = (answer.find('['), answer.rfind(']')) else {
        return vec![];
    };
    if end <= start {
        return vec![];
    }
    let Ok(written) = serde_json::from_str::<Vec<serde_json::Value>>(&answer[start..=end]) else {
        return vec![];
    };
    let asked = short(prompt.trim(), 60);
    written
        .into_iter()
        .filter_map(|v| serde_json::from_value::<Written>(v).ok())
        .filter_map(|w| {
            let title = short(&clean(&w.title), TITLE_MOST);
            let body = short(&clean(&w.body), BODY_MOST);
            if title.is_empty() || body.is_empty() {
                return None;
            }
            let kind = match w.kind.as_deref().map(str::to_lowercase).as_deref() {
                Some("principle") => Kind::Principle,
                Some("style") => Kind::Style,
                Some("rule") => Kind::Rule,
                Some("recipe") => Kind::Recipe,
                Some("avoid") => Kind::Avoid,
                _ => Kind::Technique,
            };
            let domain = match w.domain.as_deref().map(str::to_lowercase).as_deref() {
                Some("motion") => Domain::Motion,
                _ => Domain::Editing,
            };
            Some(Lesson {
                draft: Draft {
                    domain,
                    kind,
                    title,
                    body,
                    tags: vec!["asked".into()],
                },
                why: format!("written by {by} for “{asked}”"),
                replaces: None,
            })
        })
        .take(MOST)
        .collect()
}

/// One line of plain text (no markdown marks, no line breaks).
fn clean(s: &str) -> String {
    s.replace(['*', '`', '#'], "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn short(s: &str, most: usize) -> String {
    if s.chars().count() <= most {
        return s.to_string();
    }
    let cut: String = s.chars().take(most - 1).collect();
    format!("{}…", cut.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lessons::lesson;

    #[test]
    fn asks_with_the_measurements_and_the_prompt() {
        let measured = [lesson(
            Domain::Editing,
            Kind::Style,
            "Quick cuts".into(),
            "Cuts every 1.2 s.".into(),
            &[],
            "40 cuts".into(),
        )];
        let (system, message) = request("  the transitions ", "Trip.mp4", &measured);
        assert!(system.contains("JSON only"));
        assert!(message.contains("The video: Trip.mp4"));
        assert!(message.contains("- Quick cuts: Cuts every 1.2 s. (measured: 40 cuts)"));
        assert!(message.ends_with("What I want to learn from it: the transitions"));
        let (_, none) = request("x", "a", &[]);
        assert!(none.contains("Nothing clear was measured."));
    }

    #[test]
    fn keeps_only_what_fits_a_lesson() {
        let answer = "Here you go:\n```json\n[\
            {\"title\":\"**Cut on the beat**\",\"body\":\"Cut where\\nthe drum hits.\",\"kind\":\"Recipe\",\"domain\":\"editing\"},\
            {\"title\":\"\",\"body\":\"no title\"},\
            {\"title\":\"Ease the text in\",\"body\":\"Use soft easing.\",\"kind\":\"made-up\",\"domain\":\"motion\"},\
            42]\n```";
        let got = parse(answer, "the rhythm", "llama3");
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].draft.title, "Cut on the beat");
        assert_eq!(got[0].draft.body, "Cut where the drum hits.");
        assert_eq!(got[0].draft.kind, Kind::Recipe);
        assert_eq!(got[0].why, "written by llama3 for “the rhythm”");
        assert_eq!(got[0].draft.tags, ["asked"]);
        assert_eq!(
            (got[1].draft.kind, got[1].draft.domain),
            (Kind::Technique, Domain::Motion)
        );
    }

    #[test]
    fn gives_nothing_for_an_answer_that_is_not_lessons() {
        assert!(parse("I can't help with that.", "x", "m").is_empty());
        assert!(parse("] nope [", "x", "m").is_empty());
        let many = format!("[{}]", [r#"{"title":"t","body":"b"}"#; 9].join(","));
        assert_eq!(parse(&many, "x", "m").len(), MOST);
        let long = format!(r#"[{{"title":"{}","body":"b"}}]"#, "w".repeat(200));
        assert_eq!(parse(&long, "x", "m")[0].draft.title.chars().count(), TITLE_MOST);
    }
}
