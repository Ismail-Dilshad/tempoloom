//! What the timeline draws inside clips: picture thumbnails and sound peaks, made with FFmpeg.

use crate::MediaError;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

/// Runs a program with a fixed argument list and returns what it wrote, or an error after `timeout`.
/// Its output is read on its own thread, so a large output never stalls it.
pub fn run(program: &str, args: &[&std::ffi::OsStr], timeout: Duration) -> Result<Vec<u8>, MediaError> {
    let mut child = crate::quiet(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| MediaError::NoFfmpeg)?;
    let mut out = child.stdout.take().expect("piped");
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = out.read_to_end(&mut buf);
        buf
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(MediaError::TimedOut(program.into()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(_) => return Err(MediaError::Unreadable(program.into())),
        }
    };
    let buf = reader.join().unwrap_or_default();
    if status.success() {
        Ok(buf)
    } else {
        Err(MediaError::Unreadable(program.into()))
    }
}

/// How many seconds apart the thumbnails of a file `duration` long are: one a second, at most 120.
pub fn thumb_every(duration: f64) -> f64 {
    (duration / 120.0).ceil().max(1.0)
}

/// Pictures of a video, one every `every` seconds, 90 px high, as JPEG files in `dir` (made once;
/// later calls find them). Only key frames are decoded, so a long file is quick.
pub fn thumbnails(file: &Path, dir: &Path, every: f64) -> Result<Vec<PathBuf>, MediaError> {
    let list = |dir: &Path| -> Vec<PathBuf> {
        let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
            .map(|r| {
                r.filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.extension().is_some_and(|x| x == "jpg"))
                    .collect()
            })
            .unwrap_or_default();
        v.sort();
        v
    };
    let have = list(dir);
    if !have.is_empty() {
        return Ok(have);
    }
    std::fs::create_dir_all(dir).map_err(|_| MediaError::Unreadable(dir.display().to_string()))?;
    // JPEG needs 8-bit 4:2:0 full range, so other footage (4:4:4, 10-bit, HDR) is converted first.
    let filter = format!("fps=1/{every},scale=-2:90:out_range=full,format=yuvj420p");
    let pattern = dir.join("%04d.jpg");
    // Keyframes only is fast; footage with few keyframes (screen recordings, short clips) can give
    // nothing that way, so then every frame is decoded.
    for keyframes_only in [true, false] {
        let mut args: Vec<&std::ffi::OsStr> = vec!["-v".as_ref(), "error".as_ref()];
        if keyframes_only {
            args.extend::<[&std::ffi::OsStr; 2]>(["-skip_frame".as_ref(), "nokey".as_ref()]);
        }
        args.extend([
            "-i".as_ref(),
            file.as_os_str(),
            "-vf".as_ref(),
            filter.as_ref(),
            "-fps_mode".as_ref(),
            "vfr".as_ref(),
            "-q:v".as_ref(),
            "5".as_ref(),
            pattern.as_os_str(),
        ]);
        run("ffmpeg", &args, Duration::from_secs(120))?;
        if !list(dir).is_empty() {
            break;
        }
    }
    Ok(list(dir))
}

/// The sound's loudest point in each slice of a file, `per_second` slices a second, 0 to 1.
pub fn peaks(file: &Path, per_second: u32) -> Result<Vec<f32>, MediaError> {
    const RATE: u32 = 4000;
    let rate = RATE.to_string();
    let args: Vec<&std::ffi::OsStr> = vec![
        "-v".as_ref(),
        "error".as_ref(),
        "-i".as_ref(),
        file.as_os_str(),
        "-vn".as_ref(),
        "-ac".as_ref(),
        "1".as_ref(),
        "-ar".as_ref(),
        rate.as_ref(),
        "-f".as_ref(),
        "s16le".as_ref(),
        "-".as_ref(),
    ];
    let pcm = run("ffmpeg", &args, Duration::from_secs(120))?;
    Ok(peaks_of(&pcm, (RATE / per_second.max(1)) as usize))
}

/// Peaks of 16-bit little-endian samples, one per `slice` samples.
pub fn peaks_of(pcm: &[u8], slice: usize) -> Vec<f32> {
    let samples: Vec<i16> = pcm
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b))
        .collect();
    samples
        .chunks(slice.max(1))
        .map(|s| s.iter().map(|v| v.unsigned_abs()).max().unwrap_or(0) as f32 / 32768.0)
        .collect()
}

/// Saves the frame `at` seconds into a video as a PNG picture (freeze frame), exactly at that time.
pub fn frame_at(file: &Path, at: f64, out: &Path) -> Result<(), MediaError> {
    let at = format!("{:.3}", at.max(0.0));
    let args: Vec<&std::ffi::OsStr> = vec![
        "-v".as_ref(),
        "error".as_ref(),
        "-y".as_ref(),
        "-ss".as_ref(),
        at.as_ref(),
        "-i".as_ref(),
        file.as_os_str(),
        "-frames:v".as_ref(),
        "1".as_ref(),
        out.as_os_str(),
    ];
    run("ffmpeg", &args, Duration::from_secs(60))?;
    if out.is_file() {
        Ok(())
    } else {
        Err(MediaError::Unreadable(file.display().to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_loudest_point_of_each_slice() {
        let pcm: Vec<u8> = [0i16, 100, -16384, 5, 32767, 0]
            .iter()
            .flat_map(|v| v.to_le_bytes())
            .collect();
        let p = peaks_of(&pcm, 2);
        assert_eq!(p.len(), 3);
        assert!(p[0] < 0.01 && (p[1] - 0.5).abs() < 0.01 && p[2] > 0.99);
        assert_eq!(thumb_every(30.0), 1.0);
        assert_eq!(thumb_every(600.0), 5.0);
    }

    #[test]
    fn makes_thumbnails_and_peaks_when_ffmpeg_is_installed() {
        let dir = std::env::temp_dir().join(format!("tl-media-preview-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("clip.mp4");
        let made = std::process::Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x240:rate=25:duration=3",
            ])
            .args(["-f", "lavfi", "-i", "sine=duration=3", "-shortest", "-g", "25"])
            .arg(&file)
            .status();
        if !made.is_ok_and(|s| s.success()) {
            eprintln!("skipped: ffmpeg is not installed");
            return;
        }
        let thumbs = thumbnails(&file, &dir.join("thumbs"), 1.0).unwrap();
        assert!((2..=4).contains(&thumbs.len()), "{} thumbnails", thumbs.len());
        assert_eq!(thumbnails(&file, &dir.join("thumbs"), 1.0).unwrap(), thumbs); // made once
        let p = peaks(&file, 20).unwrap();
        assert!((58..=62).contains(&p.len()), "{} peaks", p.len());
        assert!(p.iter().any(|v| *v > 0.1));

        // 4:4:4 footage with one keyframe (JPEG cannot take 4:4:4, and keyframes alone give nothing)
        let odd = dir.join("odd.mp4");
        let made = std::process::Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=size=320x240:rate=25:duration=3",
            ])
            .args(["-pix_fmt", "yuv444p", "-g", "1000"])
            .arg(&odd)
            .status()
            .unwrap();
        assert!(made.success());
        let thumbs = thumbnails(&odd, &dir.join("odd"), 1.0).unwrap();
        assert!((2..=4).contains(&thumbs.len()), "{} thumbnails", thumbs.len());
        let still = dir.join("still.png");
        frame_at(&odd, 1.5, &still).unwrap();
        assert!(
            std::fs::read(&still)
                .unwrap()
                .starts_with(&[0x89, b'P', b'N', b'G'])
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
