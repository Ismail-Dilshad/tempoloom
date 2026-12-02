//! Captions that light up word by word as they are said (the looks Karaoke, Spotlight, Word by word and Build
//! up), drawn in the export by libass from a small ASS script: libass shapes and orders each line itself (Kurdish,
//! Arabic and Persian included), so the export needs no word positions. Phrase looks stay drawtext text.
//!
//! A caption's words are timed from the clip's start and match its text word for word (line breaks come from
//! the text, times from the words, by index). Words before the clip's start (kept after a trim) count as said.

use std::fmt::Write as _;
use tl_project::Clip;

/// How a look shows its words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// Every word, the one being said in the highlight colour (Karaoke, Spotlight).
    Karaoke,
    /// Only the word being said (or the last one said), popping in.
    Word,
    /// The words said so far, the one being said in the highlight colour.
    Build,
}

fn mode(look: &str) -> Option<Mode> {
    match look {
        "karaoke" | "highlight" => Some(Mode::Karaoke),
        "word" => Some(Mode::Word),
        "build" => Some(Mode::Build),
        _ => None,
    }
}

/// Whether a look is drawn word by word.
pub fn word_timed(look: &str) -> bool {
    mode(look).is_some()
}

/// The highlight colour of a look when the caption sets none (as the web editor's).
fn default_highlight(look: &str) -> &'static str {
    if look == "highlight" { "#78efbc" } else { "#ffd400" }
}

/// libass sizes a font by its whole line height, drawtext by its em: the factor that gives the same letters.
/// Measured against drawtext with the bundled fonts (Inter Bold, Noto Sans Arabic Bold).
fn ass_scale(arabic: bool) -> f64 {
    if arabic { 2.27 } else { 1.432 }
}

/// What the export needs to draw a caption: its family name in the bundled font (libass finds it in the
/// folder FFmpeg runs in) and whether that is the Arabic-script one.
#[derive(Debug, Clone, Copy)]
pub struct Font {
    pub family: &'static str,
    pub arabic: bool,
}

/// The ASS script drawing a word-timed caption on a clear `w` × `h` layer as long as the clip, centred (the
/// layer is then placed, turned and faded like any text layer). `text` is the caption's text as drawn
/// (capitals already applied); `size` is its letter size on the layer and `k` the export's scale. None when
/// the look is a phrase look or the words do not match the text.
pub fn ass(c: &Clip, text: &str, size: f64, k: f64, w: u32, h: u32, font: &Font) -> Option<String> {
    let l = &c.look;
    let cap = l.caption.as_ref()?;
    let mode = mode(&cap.look)?;
    // The words of each line; they must be the caption's words, one for one.
    let lines: Vec<Vec<&str>> = text
        .split('\n')
        .map(|line| line.split_whitespace().collect::<Vec<_>>())
        .filter(|ws| !ws.is_empty())
        .collect();
    let count: usize = lines.iter().map(Vec::len).sum();
    if count == 0 || count != cap.words.len() {
        return None;
    }
    let hl = ass_colour(cap.hl.as_deref().unwrap_or(default_highlight(&cap.look)));
    let base = ass_colour(l.color.as_deref().unwrap_or("#ffffff"));

    // The moments something changes, inside the clip.
    let dur = c.dur;
    let mut cuts = vec![0.0, dur];
    for wd in &cap.words {
        cuts.extend([wd.s, wd.e].into_iter().filter(|t| *t > 0.0 && *t < dur));
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|a, b| (*a - *b).abs() < 0.005);

    // Each stretch between two cuts: the word being said, and the last word said.
    let state = |t: f64| {
        let cur = cap.words.iter().position(|wd| wd.s <= t && t < wd.e);
        let last = cap.words.iter().rposition(|wd| wd.s <= t);
        (cur, last)
    };
    let mut events: Vec<(f64, f64, String)> = Vec::new();
    for pair in cuts.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if b - a < 0.005 {
            continue;
        }
        let (cur, last) = state(a + 0.001);
        let body = match mode {
            Mode::Karaoke => Some(lines_text(&lines, |i| Some(i == cur?), usize::MAX, &hl, &base)),
            Mode::Build => last.map(|last| lines_text(&lines, |i| Some(i == cur?), last, &hl, &base)),
            Mode::Word => {
                let i = cur.or(last).unwrap_or(0);
                let word = lines.iter().flatten().nth(i).copied().unwrap_or_default();
                // It pops in as it is said: a little larger, settling in 0.12 s.
                let pop = if cur == Some(i) && (cap.words[i].s - a).abs() < 0.01 {
                    "{\\fscx118\\fscy118\\t(0,120,\\fscx100\\fscy100)}"
                } else {
                    ""
                };
                Some(format!("{pop}{}", escape(word)))
            }
        };
        let Some(body) = body else { continue };
        // One event for as long as the picture stays the same (a pop starts a new one).
        match events.last_mut() {
            Some(prev) if prev.2 == body && !body.starts_with("{\\fscx") && (prev.1 - a).abs() < 0.005 => {
                prev.1 = b
            }
            _ => events.push((a, b, body)),
        }
    }

    let mut s = String::new();
    let _ = write!(
        s,
        "[Script Info]\nScriptType: v4.00+\nPlayResX: {w}\nPlayResY: {h}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n"
    );
    s.push_str("[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n");
    // The outline, shadow and box as drawtext draws them for phrase looks.
    let (border, outline_colour, outline, shadow) = if l.text_box {
        (
            3,
            ass_colour(l.box_color.as_deref().unwrap_or("#000000")),
            (size * 0.25).round(),
            0.0,
        )
    } else {
        let outline = if l.stroke > 0.0 {
            (l.stroke * k).max(1.0)
        } else {
            0.0
        };
        let shadow = if l.shadow { (size / 24.0).max(1.0) } else { 0.0 };
        (
            1,
            ass_colour(l.stroke_color.as_deref().unwrap_or("#000000")),
            outline,
            shadow,
        )
    };
    let _ = writeln!(
        s,
        "Style: C,{},{},{base},{base},{outline_colour},&H73000000,-1,0,0,0,100,100,0,0,{border},{},{},5,0,0,0,1\n",
        font.family,
        fmt(size * ass_scale(font.arabic)),
        fmt(outline),
        fmt(shadow),
    );
    s.push_str("[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n");
    // One event a line, each placed by the script itself at the player's line pitch (1.2 × the letter size),
    // so the export spaces lines as the player does whatever the font's own line height is.
    for (a, b, body) in events {
        let rows: Vec<&str> = body.split("\\N").collect();
        for (i, row) in rows.iter().enumerate() {
            let y = f64::from(h) / 2.0 + (i as f64 - (rows.len() - 1) as f64 / 2.0) * 1.2 * size;
            let _ = writeln!(
                s,
                "Dialogue: 0,{},{},C,,0,0,0,,{{\\pos({},{})}}{row}",
                stamp(a),
                stamp(b),
                fmt(f64::from(w) / 2.0),
                fmt(y)
            );
        }
    }
    Some(s)
}

/// The lines with words up to `upto` (by index across lines), each in the highlight colour when `on` says so.
fn lines_text(
    lines: &[Vec<&str>],
    on: impl Fn(usize) -> Option<bool>,
    upto: usize,
    hl: &str,
    base: &str,
) -> String {
    let mut i = 0;
    let mut out: Vec<String> = Vec::new();
    for line in lines {
        let mut words = Vec::new();
        for word in line {
            if i <= upto {
                let word = escape(word);
                words.push(if on(i) == Some(true) {
                    format!("{{\\c{hl}}}{word}{{\\c{base}}}")
                } else {
                    word
                });
            }
            i += 1;
        }
        if !words.is_empty() {
            out.push(words.join(" "));
        }
    }
    out.join("\\N")
}

/// A `#rrggbb` colour as ASS writes it (`&H00BBGGRR`, opaque).
fn ass_colour(hex: &str) -> String {
    let h = hex.trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("&H00{}{}{}", &h[4..6], &h[2..4], &h[0..2]).to_uppercase()
    } else {
        "&H00FFFFFF".into()
    }
}

/// Text as plain ASS text: braces and backslashes would start tags, so they become look-alikes.
fn escape(t: &str) -> String {
    t.replace('\\', "\u{29F5}")
        .replace('{', "\u{FF5B}")
        .replace('}', "\u{FF5D}")
}

/// A time as ASS writes it: H:MM:SS.cc.
fn stamp(t: f64) -> String {
    let cs = (t.max(0.0) * 100.0).round() as u64;
    format!(
        "{}:{:02}:{:02}.{:02}",
        cs / 360_000,
        cs / 6000 % 60,
        cs / 100 % 60,
        cs % 100
    )
}

fn fmt(v: f64) -> String {
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use tl_project::{Caption, Word};

    fn caption(look: &str, text: &str, words: &[(&str, f64, f64)]) -> Clip {
        let mut c = Clip {
            id: "c".into(),
            track: "t1".into(),
            start: 0.0,
            dur: 3.0,
            source_in: 0.0,
            media: None,
            text: Some(text.into()),
            keyframes: BTreeMap::new(),
            look: Default::default(),
        };
        c.look.stroke = 3.0;
        c.look.caption = Some(Caption {
            look: look.into(),
            words: words
                .iter()
                .map(|(t, s, e)| Word {
                    t: (*t).into(),
                    s: *s,
                    e: *e,
                })
                .collect(),
            lang: None,
            hl: None,
        });
        c
    }
    const INTER: Font = Font {
        family: "Inter",
        arabic: false,
    };
    const WORDS: [(&str, f64, f64); 3] = [("one", 0.0, 1.0), ("two", 1.0, 2.0), ("three", 2.0, 3.0)];

    fn events(s: &str) -> Vec<&str> {
        s.lines().filter(|l| l.starts_with("Dialogue:")).collect()
    }

    #[test]
    fn karaoke_lights_the_word_being_said_and_keeps_line_breaks() {
        let c = caption("karaoke", "one two\nthree", &WORDS);
        let s = ass(&c, "one two\nthree", 44.0, 1.0, 1280, 720, &INTER).unwrap();
        assert!(s.contains("PlayResX: 1280\nPlayResY: 720"));
        assert!(s.contains("Style: C,Inter,63.01,&H00FFFFFF,&H00FFFFFF,&H00000000,&H73000000,-1,0,0,0,100,100,0,0,1,3,1.83,5,"));
        let e = events(&s);
        // one event a line, 1.2 × the size apart around the middle
        assert_eq!(e.len(), 6);
        assert!(e[0].starts_with("Dialogue: 0,0:00:00.00,0:00:01.00,C,,0,0,0,,{\\pos(640,333.6)}{\\c&H0000D4FF}one{\\c&H00FFFFFF} two"));
        assert!(e[1].ends_with("{\\pos(640,386.4)}three"));
        assert!(e[5].ends_with("{\\pos(640,386.4)}{\\c&H0000D4FF}three{\\c&H00FFFFFF}"));
        // Spotlight is karaoke in its own green
        let c = caption("highlight", "one two three", &WORDS);
        assert!(
            ass(&c, "one two three", 44.0, 1.0, 1280, 720, &INTER)
                .unwrap()
                .contains("{\\c&H00BCEF78}one")
        );
    }

    #[test]
    fn word_by_word_shows_one_word_popping_in_and_build_up_grows() {
        let c = caption("word", "one two three", &WORDS);
        let s = ass(&c, "ONE TWO THREE", 56.0, 1.0, 1280, 720, &INTER).unwrap();
        let e = events(&s);
        assert_eq!(e.len(), 3);
        assert!(
            e[1].contains("0:00:01.00,0:00:02.00")
                && e[1].ends_with("{\\fscx118\\fscy118\\t(0,120,\\fscx100\\fscy100)}TWO")
        );
        // a gap between words keeps the last word said
        let c = caption("word", "one two", &[("one", 0.0, 0.5), ("two", 2.0, 3.0)]);
        let e = ass(&c, "one two", 56.0, 1.0, 1280, 720, &INTER).unwrap();
        let e = events(&e);
        assert_eq!(e.len(), 3);
        assert!(e[1].contains("0:00:00.50,0:00:02.00") && e[1].ends_with("}one"));
        let c = caption("build", "one two three", &WORDS);
        let s = ass(&c, "one two three", 44.0, 1.0, 1280, 720, &INTER).unwrap();
        let e = events(&s);
        assert!(e[0].ends_with("{\\c&H0000D4FF}one{\\c&H00FFFFFF}"));
        assert!(e[1].ends_with("one {\\c&H0000D4FF}two{\\c&H00FFFFFF}"));
    }

    #[test]
    fn counts_words_said_before_a_trim_and_refuses_text_that_does_not_match() {
        // trimmed: the first word was said before the clip starts
        let c = caption(
            "build",
            "one two three",
            &[("one", -1.0, 0.0), ("two", 0.0, 1.5), ("three", 1.5, 3.0)],
        );
        let s = ass(&c, "one two three", 44.0, 1.0, 1280, 720, &INTER).unwrap();
        assert!(events(&s)[0].ends_with("one {\\c&H0000D4FF}two{\\c&H00FFFFFF}"));
        assert!(ass(&c, "one two", 44.0, 1.0, 1280, 720, &INTER).is_none());
        assert!(
            ass(
                &caption("clean", "one two three", &WORDS),
                "one two three",
                44.0,
                1.0,
                1280,
                720,
                &INTER
            )
            .is_none()
        );
        // tag characters stay text
        let c = caption("word", "{a}", &[("{a}", 0.0, 3.0)]);
        assert!(
            ass(&c, "{a}", 44.0, 1.0, 1280, 720, &INTER)
                .unwrap()
                .contains("\u{FF5B}a\u{FF5D}")
        );
        assert_eq!(stamp(3725.456), "1:02:05.46");
    }
}
