//! Studying a video for the brain: where it cuts, how its picture looks and how its sound is mixed, measured
//! with FFmpeg on this computer. Two quick passes over at most the first [`MAX_STUDY`] seconds: the picture
//! (scene changes on a small copy, and brightness, colour and warmth twice a second), then the sound
//! (loudness and its silences). Either pass stops when `cancel` is set.

use crate::MediaError;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// The longest stretch studied (seconds); a longer video is studied from its start.
pub const MAX_STUDY: f64 = 900.0;
/// How different two frames must be (0 to 1) to count as a cut.
const CUT_SCORE: f64 = 0.2;
/// A silence: quieter than this, for at least this long.
const SILENCE_DB: i32 = -35;
const SILENCE_MIN: f64 = 0.3;

/// What a video's study measured.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Study {
    /// How long the video is, and how much of it was studied (seconds).
    pub duration: f64,
    pub studied: f64,
    pub width: u32,
    pub height: u32,
    /// The moments it cuts (seconds).
    pub cuts: Vec<f64>,
    /// 0 (black) to 1 (white).
    pub brightness: f64,
    /// 0 (grey) to 1 (very vivid).
    pub saturation: f64,
    /// Below 0 cool (blue), above 0 warm (orange), about -1 to 1.
    pub warmth: f64,
    pub has_audio: bool,
    /// Integrated loudness (LUFS), when it has sound.
    pub loudness: Option<f64>,
    /// Its silences: start and end (seconds).
    pub silences: Vec<(f64, f64)>,
}

/// The parts of a study, for progress.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pass {
    Picture,
    Sound,
}

/// Studies `file` (its probe gives the size and length). `ffmpeg` is the program to run; `on_pass` hears each
/// pass as it starts.
pub fn study(
    ffmpeg: &str,
    file: &Path,
    probe: &crate::Probe,
    cancel: &AtomicBool,
    mut on_pass: impl FnMut(Pass),
) -> Result<Study, MediaError> {
    let duration = probe.duration.unwrap_or(0.0);
    let studied = if duration > 0.0 {
        duration.min(MAX_STUDY)
    } else {
        MAX_STUDY
    };
    let limit = format!("{studied:.3}");
    let mut s = Study {
        duration,
        studied,
        width: probe.width.unwrap_or(0),
        height: probe.height.unwrap_or(0),
        has_audio: probe.has_audio,
        ..Study::default()
    };
    // A long video takes a while; a minute of picture reads in a few seconds.
    let timeout = Duration::from_secs(60 + (studied * 0.6) as u64);

    if probe.width.is_some() {
        on_pass(Pass::Picture);
        let vf = format!(
            "scale=320:-2,signalstats,select='gt(scene\\,{CUT_SCORE})+not(mod(n\\,15))',metadata=mode=print:file=-"
        );
        let out = run(
            ffmpeg,
            &["-hide_banner", "-nostats", "-t", &limit, "-i"],
            file,
            &["-vf", &vf, "-an", "-f", "null", "-"],
            timeout,
            cancel,
            false,
        )?;
        let picture = parse_picture(&String::from_utf8_lossy(&out));
        s.cuts = picture.cuts;
        s.brightness = picture.brightness;
        s.saturation = picture.saturation;
        s.warmth = picture.warmth;
    }
    if probe.has_audio {
        on_pass(Pass::Sound);
        let af = format!("silencedetect=noise={SILENCE_DB}dB:d={SILENCE_MIN},ebur128=framelog=quiet");
        let log = run(
            ffmpeg,
            &["-hide_banner", "-nostats", "-t", &limit, "-i"],
            file,
            &["-vn", "-af", &af, "-f", "null", "-"],
            timeout,
            cancel,
            true,
        )?;
        let (loudness, silences) = parse_sound(&String::from_utf8_lossy(&log), studied);
        s.loudness = loudness;
        s.silences = silences;
    }
    Ok(s)
}

struct Picture {
    cuts: Vec<f64>,
    brightness: f64,
    saturation: f64,
    warmth: f64,
}

/// Reads the picture pass: each printed frame has its time, its scene score (a cut when high enough) and its
/// levels. Frames are printed at cuts and every 15th frame, so the levels are a fair sample.
fn parse_picture(text: &str) -> Picture {
    let (mut cuts, mut y, mut sat, mut u, mut v, mut n) = (vec![], 0.0, 0.0, 0.0, 0.0, 0.0);
    let mut at = 0.0;
    let value = |line: &str, key: &str| {
        line.split_once(key)
            .and_then(|(_, r)| r.split_whitespace().next())
            .and_then(|x| x.parse::<f64>().ok())
    };
    let mut frame_y = None;
    for line in text.lines() {
        if let Some(t) = value(line, "pts_time:") {
            at = t;
            continue;
        }
        if let Some(score) = value(line, "lavfi.scene_score=") {
            if score > CUT_SCORE && at > 0.15 && cuts.last().is_none_or(|&c: &f64| at - c > 0.15) {
                cuts.push(at);
            }
        } else if let Some(x) = value(line, "lavfi.signalstats.YAVG=") {
            frame_y = Some(x);
        } else if let Some(x) = value(line, "lavfi.signalstats.SATAVG=") {
            sat += x;
        } else if let Some(x) = value(line, "lavfi.signalstats.UAVG=") {
            u += x;
        } else if let Some(x) = value(line, "lavfi.signalstats.VAVG=") {
            v += x;
            if let Some(fy) = frame_y.take() {
                y += fy;
                n += 1.0;
            }
        }
    }
    if n == 0.0 {
        return Picture {
            cuts,
            brightness: 0.0,
            saturation: 0.0,
            warmth: 0.0,
        };
    }
    let clamp = |x: f64, lo: f64, hi: f64| x.max(lo).min(hi);
    Picture {
        cuts,
        // limited range: 16 is black, 235 white
        brightness: clamp((y / n - 16.0) / 219.0, 0.0, 1.0),
        saturation: clamp(sat / n / 110.0, 0.0, 1.0),
        // red-ish (V up) and less blue (U down) is warm
        warmth: clamp(((v / n - 128.0) - (u / n - 128.0)) / 24.0, -1.0, 1.0),
    }
}

/// Reads the sound pass's log: the integrated loudness, and each silence (one still running at the end closes
/// there).
fn parse_sound(text: &str, end: f64) -> (Option<f64>, Vec<(f64, f64)>) {
    let mut loudness = None;
    let mut silences = vec![];
    let mut open: Option<f64> = None;
    let num = |s: &str| s.split_whitespace().next().and_then(|x| x.parse::<f64>().ok());
    for line in text.lines() {
        if let Some((_, r)) = line.split_once("silence_start:") {
            open = num(r);
        } else if let Some((_, r)) = line.split_once("silence_end:") {
            if let (Some(s), Some(e)) = (open.take(), num(r)) {
                silences.push((s.max(0.0), e));
            }
        } else if let Some(r) = line.trim_start().strip_prefix("I:")
            && r.contains("LUFS")
        {
            loudness = num(r).filter(|x| x.is_finite() && *x > -70.0);
        }
    }
    if let Some(s) = open
        && end > s
    {
        silences.push((s, end));
    }
    (loudness, silences)
}

/// Runs FFmpeg on one file (its path one argument, never parsed by a shell) and returns what it printed (its log
/// when `log`), stopping it when `cancel` is set or it runs past `timeout`.
fn run(
    program: &str,
    before: &[&str],
    file: &Path,
    after: &[&str],
    timeout: Duration,
    cancel: &AtomicBool,
    log: bool,
) -> Result<Vec<u8>, MediaError> {
    let mut cmd = crate::quiet(program);
    cmd.args(before).arg(file).args(after).stdin(Stdio::null());
    if log {
        cmd.stdout(Stdio::null()).stderr(Stdio::piped());
    } else {
        cmd.stdout(Stdio::piped()).stderr(Stdio::null());
    }
    let mut child = cmd.spawn().map_err(|_| MediaError::NoFfmpeg)?;
    let mut pipe: Box<dyn Read + Send> = if log {
        Box::new(child.stderr.take().expect("piped"))
    } else {
        Box::new(child.stdout.take().expect("piped"))
    };
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = pipe.read_to_end(&mut buf);
        buf
    });
    let started = std::time::Instant::now();
    let status = loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(MediaError::Cancelled);
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(MediaError::TimedOut(file.display().to_string()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(30)),
            Err(_) => return Err(MediaError::Unreadable(file.display().to_string())),
        }
    };
    let buf = reader.join().unwrap_or_default();
    if status.success() {
        Ok(buf)
    } else {
        Err(MediaError::Unreadable(file.display().to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_cuts_and_levels_from_the_picture_pass() {
        let text = "frame:0 pts:0 pts_time:0\nlavfi.scene_score=0.0\nlavfi.signalstats.YAVG=125.5\nlavfi.signalstats.UAVG=120\nlavfi.signalstats.SATAVG=55\nlavfi.signalstats.VAVG=140\n\
                    frame:1 pts:60 pts_time:2.0\nlavfi.scene_score=0.62\nlavfi.signalstats.YAVG=125.5\nlavfi.signalstats.UAVG=120\nlavfi.signalstats.SATAVG=55\nlavfi.signalstats.VAVG=140\n\
                    frame:2 pts:65 pts_time:2.1\nlavfi.scene_score=0.7\nlavfi.signalstats.YAVG=125.5\nlavfi.signalstats.UAVG=120\nlavfi.signalstats.SATAVG=55\nlavfi.signalstats.VAVG=140\n\
                    frame:3 pts:120 pts_time:4.0\nlavfi.scene_score=0.1\nlavfi.signalstats.YAVG=125.5\nlavfi.signalstats.UAVG=120\nlavfi.signalstats.SATAVG=55\nlavfi.signalstats.VAVG=140\n";
        let p = parse_picture(text);
        assert_eq!(p.cuts, vec![2.0]); // the second score right after is the same cut
        assert!((p.brightness - 0.5).abs() < 0.01);
        assert!((p.saturation - 0.5).abs() < 0.01);
        assert!(p.warmth > 0.5);
    }

    /// Studies a real file with FFmpeg: `TL_STUDY_FILE=clip.mp4 cargo test -p tl-media studies_a_real_file -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn studies_a_real_file() {
        use crate::MediaReader;
        let file = std::path::PathBuf::from(std::env::var("TL_STUDY_FILE").expect("TL_STUDY_FILE"));
        let probe = crate::Ffprobe::default().probe(&file).unwrap();
        let s = study("ffmpeg", &file, &probe, &AtomicBool::new(false), |_| {}).unwrap();
        println!("{s:#?}");
        assert!(s.studied > 0.0);
    }

    #[test]
    fn reads_loudness_and_silences_from_the_sound_log() {
        let log = "[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 2.25 | silence_duration: 0.75\n\
                   [silencedetect @ 0x1] silence_start: 9.1\n[Parsed_ebur128_1 @ 0x2] Summary:\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.5 LUFS\n";
        let (l, s) = parse_sound(log, 10.0);
        assert_eq!(l, Some(-14.2));
        assert_eq!(s, vec![(1.5, 2.25), (9.1, 10.0)]);
    }
}
