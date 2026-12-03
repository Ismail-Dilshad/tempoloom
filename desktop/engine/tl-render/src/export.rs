//! Export: the FFmpeg command that renders a project to an MP4 file (H.264 and AAC).
//!
//! Until the GPU compositor exists, FFmpeg does the compositing: a black frame the project's length, and
//! each visible clip on top of it at its time, bottom track first, fitted to the frame and then scaled,
//! moved, turned and faded as the clip says; text clips are drawn with the app's font. Sound is every
//! audible clip at its time, at its volume and with its fades, mixed. The plan is pure data, so it is
//! tested without FFmpeg; the shell runs it.

use crate::transition;
use std::fmt::Write as _;
use tl_project::{Clip, Ease, EaseName, Keyframe, MediaKind, Project, TextAlign, TrackKind};

/// What to make.
#[derive(Debug, Clone, PartialEq)]
pub struct ExportSettings {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    /// x264's constant quality: lower is better and bigger (18 high, 23 normal, 28 small).
    pub crf: u32,
    pub format: Format,
}

/// What kind of file: video with sound, a looping picture, or sound alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// H.264 and AAC.
    Mp4,
    /// VP9 and Opus.
    Webm,
    /// Loops, no sound.
    Gif,
    /// Sound only.
    Mp3,
    Wav,
}

impl Format {
    /// The format a file name asks for, by its extension.
    pub fn from_path(path: &str) -> Option<Format> {
        let ext = path.rsplit('.').next()?.to_ascii_lowercase();
        Some(match ext.as_str() {
            "mp4" => Format::Mp4,
            "webm" => Format::Webm,
            "gif" => Format::Gif,
            "mp3" => Format::Mp3,
            "wav" => Format::Wav,
            _ => return None,
        })
    }
    fn picture(self) -> bool {
        !matches!(self, Format::Mp3 | Format::Wav)
    }
    fn sound(self) -> bool {
        self != Format::Gif
    }
}

/// The command and the files it needs beside it (text for each text clip). FFmpeg runs in a folder
/// holding those files and the font as `font.ttf`, so the filter graph names them without paths.
#[derive(Debug, Clone, PartialEq)]
pub struct ExportPlan {
    pub args: Vec<String>,
    /// (file name, contents) to write in the folder FFmpeg runs in.
    pub files: Vec<(String, String)>,
    /// The video's length, seconds (to show progress).
    pub duration: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ExportError {
    #[error("there is nothing on the timeline to export")]
    Empty,
    #[error("{0} has no file on this computer")]
    NoFile(String),
}

fn num(v: f64) -> String {
    let s = format!("{v:.4}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s.is_empty() || s == "-0" {
        "0".into()
    } else {
        s.into()
    }
}

/// A colour for FFmpeg (0xRRGGBB), from #rrggbb; white otherwise.
fn colour(c: Option<&str>) -> String {
    match c.and_then(|c| c.strip_prefix('#')) {
        Some(hex) if hex.len() == 6 && hex.chars().all(|ch| ch.is_ascii_hexdigit()) => format!("0x{hex}"),
        _ => "0xFFFFFF".into(),
    }
}

/// The part of the project between `from` and `to` seconds as a project of its own, starting at 0: clips
/// cut at the edges (in file time, so a fast clip loses more of its file), fades kept within what is left.
/// "In to out" exports this.
pub fn cut(p: &Project, from: f64, to: f64) -> Project {
    let mut out = p.clone();
    out.range = None;
    out.clips = p
        .clips
        .iter()
        .filter(|c| c.start < to && c.start + c.dur > from)
        .map(|c| {
            let mut c = c.clone();
            let head = (from - c.start).max(0.0);
            let end = (c.start + c.dur).min(to);
            if head > 0.0 {
                c.source_in += head * c.look.speed;
                c.look.fade_in = (c.look.fade_in - head).max(0.0);
                for list in c.keyframes.values_mut() {
                    for k in list {
                        k.t -= head;
                    }
                }
                // A caption's words are timed from the clip's start too. All are kept (the ones cut away
                // before the start count as said), so they still match the caption's text word for word.
                if let Some(cap) = c.look.caption.as_mut() {
                    for w in &mut cap.words {
                        w.s -= head;
                        w.e -= head;
                    }
                }
            }
            if end < c.start + c.dur {
                c.look.fade_out = (c.look.fade_out - (c.start + c.dur - end)).max(0.0);
            }
            c.start = (c.start + head) - from;
            c.dur = end - (c.start + from);
            c
        })
        .collect();
    out.markers = p
        .markers
        .iter()
        .filter(|m| m.t >= from && m.t <= to)
        .map(|m| tl_project::Marker {
            t: m.t - from,
            name: m.name.clone(),
        })
        .collect();
    out
}

/// The colour adjustments as FFmpeg filters, close to the preview's CSS filters: brightness multiplies,
/// contrast and saturation scale around the middle, hue turns, temperature warms or cools, blur softens.
fn colour_filters(a: &tl_project::Adjust, k: f64) -> String {
    let mut f = String::new();
    if a.brightness != 0.0 {
        let m = num((1.0 + a.brightness / 100.0).max(0.0));
        let _ = write!(f, ",colorchannelmixer=rr={m}:gg={m}:bb={m}");
    }
    if a.contrast != 0.0 || a.saturation != 0.0 {
        let _ = write!(
            f,
            ",eq=contrast={}:saturation={}",
            num((1.0 + a.contrast / 100.0).max(0.0)),
            num((1.0 + a.saturation / 100.0).max(0.0))
        );
    }
    if a.hue != 0.0 {
        let _ = write!(f, ",hue=h={}", num(a.hue));
    }
    if a.temperature != 0.0 {
        let t = num(a.temperature / 100.0 * 0.3);
        let cool = num(-a.temperature / 100.0 * 0.3);
        let _ = write!(f, ",colorbalance=rm={t}:rh={t}:bm={cool}:bh={cool}");
    }
    if a.blur > 0.0 {
        // six steps: as close to a true Gaussian as the player's blur (one step is visibly sharper)
        let _ = write!(f, ",gblur=sigma={}:steps=6", num(a.blur * k));
    }
    f
}

/// Darker corners (after the picture is fitted, so they are the picture's corners).
fn vignette(a: &tl_project::Adjust) -> String {
    if a.vignette > 0.0 {
        format!(
            ",vignette=angle={}",
            num(a.vignette / 100.0 * std::f64::consts::FRAC_PI_2 * 0.8)
        )
    } else {
        String::new()
    }
}

/// The font for a text: the Arabic-script one (it has Latin too) when the text has Arabic, Persian or
/// Kurdish letters, Inter otherwise. Both are bold, as the preview draws text.
fn font_for(text: &str) -> &'static str {
    let arabic = text
        .chars()
        .any(|c| matches!(c as u32, 0x0600..=0x06FF | 0x0750..=0x077F | 0x08A0..=0x08FF | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF));
    if arabic { FONT_ARABIC } else { FONT }
}

/// The font files FFmpeg finds in the folder it runs in (the shell puts them there).
pub const FONT: &str = "font.ttf";
pub const FONT_ARABIC: &str = "arabic.ttf";
const GRAPH: &str = "graph.txt";

/// Finishes a layer's chain (turn, opacity, fades, its time on the timeline) and puts it over what is below,
/// at the clip's position.
/// A keyframed property as an FFmpeg expression of the clip's time `var` (in seconds from its start), times
/// `mul`: the first value before the first keyframe, the last after the last, and between two the eased move
/// (the same maths as the player's).
fn kf_expr(list: &[Keyframe], var: &str, mul: f64) -> String {
    let v = |x: f64| format!("({})", num(x * mul));
    let last = list.len() - 1;
    let mut e = v(list[last].v);
    for i in (0..last).rev() {
        let (a, b) = (list[i], list[i + 1]);
        let span = b.t - a.t;
        let seg = if span <= 1e-6 {
            v(b.v)
        } else {
            let u = format!("clip(({var}-{})/{},0,1)", num(a.t), num(span));
            let ease = ease_expr(a.e.unwrap_or(Ease::Named(EaseName::Smooth)), &u);
            format!("{}+({})*({ease})", v(a.v), num((b.v - a.v) * mul))
        };
        e = format!("if(lt({var},{}),{seg},{e})", num(b.t));
    }
    format!("if(lt({var},{}),{},{e})", num(list[0].t), v(list[0].v))
}

/// An easing of `u` (0 to 1) as an expression; a drawn curve goes as 8 straight pieces through its points.
fn ease_expr(e: Ease, u: &str) -> String {
    match e {
        Ease::Named(EaseName::Smooth) => format!("if(lt({u},0.5),4*pow({u},3),1-pow(2-2*{u},3)/2)"),
        Ease::Named(EaseName::Linear) => u.to_string(),
        Ease::Named(EaseName::In) => format!("pow({u},3)"),
        Ease::Named(EaseName::Out) => format!("1-pow(1-{u},3)"),
        Ease::Named(EaseName::Hold) => "0".into(),
        Ease::Curve(_) => {
            const N: usize = 8;
            let y: Vec<f64> = (0..=N).map(|i| e.at(i as f64 / N as f64)).collect();
            let mut out = num(y[N]);
            for i in (0..N).rev() {
                let x0 = i as f64 / N as f64;
                let piece = format!("({})+({})*({u}-{})*{N}", num(y[i]), num(y[i + 1] - y[i]), num(x0));
                out = format!("if(lt({u},{}),{piece},{out})", num(x0 + 1.0 / N as f64));
            }
            out
        }
    }
}

/// The largest scale a clip reaches (its keyframes', or its own): the size its picture is made at, so turning
/// and shrinking it later never cuts it.
fn top_scale(c: &Clip) -> f64 {
    match c.animated("scale") {
        Some(f) => f.iter().map(|k| k.v).fold(f64::MIN, f64::max).max(0.01),
        None => c.look.scale,
    }
}

/// Holding a clip's first and last frames over its transitions' reach (a picture simply lasts longer).
fn hold(tx: &Trans, image: bool) -> String {
    if image || (tx.head <= 0.0 && tx.tail <= 0.0) {
        return String::new();
    }
    format!(
        ",tpad=start_duration={}:start_mode=clone:stop_duration={}:stop_mode=clone",
        num(tx.head),
        num(tx.tail)
    )
}

/// Whether a clip is sound only (a sound file, or a clip on a sound track).
fn is_sound(p: &Project, c: &Clip, m: &tl_project::Media) -> bool {
    m.kind == MediaKind::Audio
        || p.tracks
            .iter()
            .any(|t| t.id == c.track && t.kind == TrackKind::Audio)
}

/// How far before its start and after its end a sound clip plays for its crossfades, as the web's sndSpan: as far
/// as half the crossfade, within its file, and only at normal speed.
fn sound_reach(p: &Project, c: &Clip, m: &tl_project::Media) -> (f64, f64) {
    if !is_sound(p, c, m) || c.look.speed != 1.0 {
        return (0.0, 0.0);
    }
    let head = c
        .look
        .trans
        .as_ref()
        .map_or(0.0, |t| (t.dur / 2.0).min(c.source_in).max(0.0));
    let next = p
        .clips
        .iter()
        .find(|o| o.track == c.track && o.id != c.id && (c.end() - o.start).abs() < 0.05);
    let tail = match (next.and_then(|n| n.look.trans.as_ref()), m.duration) {
        (Some(t), Some(len)) => (t.dur / 2.0).min(len - c.source_in - c.dur).max(0.0),
        _ => 0.0,
    };
    (head, tail)
}

/// A sound clip's crossfade gains as an expression of its own time (0 at `zero` in the film), as the web's fade:
/// rising over the cut before it (a quarter sine) and falling over the cut after it (a quarter cosine).
fn crossfade(p: &Project, c: &Clip, zero: f64) -> Option<String> {
    let media = c.media.as_deref().and_then(|id| p.media(id))?;
    if !is_sound(p, c, media) {
        return None;
    }
    let g = format!("(t+{})", num(zero));
    let mut parts = vec![];
    if let Some(t) = &c.look.trans {
        parts.push(format!(
            "sin(PI/2*clip(({g}-{})/{},0,1))",
            num(c.start - t.dur / 2.0),
            num(t.dur)
        ));
    }
    let next = p
        .clips
        .iter()
        .find(|o| o.track == c.track && o.id != c.id && (c.end() - o.start).abs() < 0.05);
    if let Some(t) = next.and_then(|n| n.look.trans.as_ref()) {
        parts.push(format!(
            "cos(PI/2*clip(({g}-{})/{},0,1))",
            num(c.end() - t.dur / 2.0),
            num(t.dur)
        ));
    }
    (!parts.is_empty()).then(|| parts.join("*"))
}

/// The colour behind every picture: the project's background, or black.
fn background(p: &Project) -> String {
    match p.background.as_deref() {
        Some(c) => colour(Some(c)),
        None => "black".into(),
    }
}

/// The edges cut away, with the rest left where it was (padded back with clear pixels, so the picture keeps
/// its place and turns about the same centre), then mirrored.
fn crop_and_flip(chain: &mut String, l: &tl_project::Look) {
    let c = &l.crop;
    if !c.is_none() {
        let (fw, fh) = (1.0 - c.left - c.right, 1.0 - c.top - c.bottom);
        let _ = write!(
            chain,
            ",crop=w=iw*{fw}:h=ih*{fh}:x=iw*{}:y=ih*{},pad=w=iw/{fw}:h=ih/{fh}:x=iw*{}/{fw}:y=ih*{}/{fh}:color=black@0",
            num(c.left),
            num(c.top),
            num(c.left),
            num(c.top),
            fw = num(fw),
            fh = num(fh),
        );
    }
    if l.flip_h {
        chain.push_str(",hflip");
    }
    if l.flip_v {
        chain.push_str(",vflip");
    }
}

/// A text's own look: line alignment (said whenever lines could differ, as FFmpeg's own is left), an outline,
/// and a box behind it. `k` turns frame pixels into the export's at the clip's scale.
fn text_style(chain: &mut String, l: &tl_project::Look, text: &str, size: f64, k: f64) {
    match l.align {
        TextAlign::Left => chain.push_str(":text_align=L"),
        TextAlign::Right => chain.push_str(":text_align=R"),
        TextAlign::Center if text.contains('\n') => chain.push_str(":text_align=C"),
        TextAlign::Center => {}
    }
    if l.stroke > 0.0 {
        let _ = write!(
            chain,
            ":borderw={}:bordercolor={}",
            num((l.stroke * k).max(1.0)),
            colour(Some(l.stroke_color.as_deref().unwrap_or("#000000")))
        );
    }
    if l.text_box {
        let _ = write!(
            chain,
            ":box=1:boxcolor={}:boxborderw={}",
            colour(Some(l.box_color.as_deref().unwrap_or("#000000"))),
            num((size * 0.25).round())
        );
    }
}

/// A clip's transitions, as the export draws them: the windows it takes part in, how far before its start and
/// after its end it is drawn (holding its edge frames), the largest zoom they give it, and the frame they
/// happen in.
struct Trans {
    wins: Vec<transition::Window>,
    head: f64,
    tail: f64,
    kmax: f64,
    /// The export's frame (pixels), its rate, and the project's pixels to the export's.
    w: f64,
    h: f64,
    fps: u32,
    kx: f64,
}

impl Trans {
    fn none(w: f64, h: f64, fps: u32, kx: f64) -> Self {
        Trans {
            wins: vec![],
            head: 0.0,
            tail: 0.0,
            kmax: 1.0,
            w,
            h,
            fps,
            kx,
        }
    }

    fn of(p: &Project, c: &Clip, w: f64, h: f64, fps: u32, kx: f64, clock: f64) -> Self {
        let mut wins = transition::windows(p, c);
        for win in &mut wins {
            win.clock = clock;
        }
        let (head, tail) = transition::reach(&wins, c);
        // The largest zoom, sampled finely (the picture is made that big, so zooming in never blurs it).
        let kmax = wins
            .iter()
            .flat_map(|win| (0..=100).map(move |i| win.draw(win.t0 + win.d * i as f64 / 100.0, w, h).k))
            .fold(1.0, f64::max);
        Trans {
            wins,
            head,
            tail,
            kmax,
            w,
            h,
            fps,
            kx,
        }
    }

    /// A drawn value as a lookup in the filter's time `var`, whose 0 is `offset` in the film.
    fn look(
        &self,
        var: &str,
        offset: f64,
        plain: f64,
        multiply: bool,
        f: &dyn Fn(&transition::Mod) -> f64,
    ) -> Option<String> {
        let (w, h) = (self.w, self.h);
        transition::lookup(
            &self.wins,
            self.fps,
            var,
            offset,
            plain,
            &|win, t| f(&win.draw(t, w, h)),
            multiply,
        )
    }

    /// The layer's own time 0 in the film.
    fn zero(&self, c: &Clip) -> f64 {
        c.start - self.head
    }

    /// The windows as an `enable` expression in the layer's own time.
    fn enable(&self, c: &Clip) -> String {
        self.wins
            .iter()
            .map(|w| {
                format!(
                    "between(t,{},{})",
                    num(w.t0 - self.zero(c)),
                    num(w.end() - self.zero(c))
                )
            })
            .collect::<Vec<_>>()
            .join("+")
    }
}

/// Turns, scales (when keyframed), fades and lays a clip's picture over what is below, where it says, with its
/// transitions. The picture comes in made at `top_scale` (times the largest transition zoom); keyframes and
/// transitions move it frame by frame. Its own time starts `head` before the clip (held first frame).
fn place(
    graph: &mut String,
    mut chain: String,
    c: &Clip,
    below: &mut String,
    layer: &mut usize,
    k: f64,
    tx: &Trans,
) {
    let l = &c.look;
    let zero = tx.zero(c);
    // The clip's own time (keyframes and fades count from its start), in each filter's time variable.
    let own = |var: &str| {
        if tx.head > 0.0 {
            format!("({var}-{})", num(tx.head))
        } else {
            var.to_string()
        }
    };
    // Opacity first, while every frame is the same size (FFmpeg's geq does not take frames that change size).
    if let Some(f) = c.animated("opacity") {
        let _ = write!(
            chain,
            ",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({})'",
            kf_expr(f, &own("T"), 1.0)
        );
    } else if l.opacity < 1.0 {
        let _ = write!(chain, ",colorchannelmixer=aa={}", num(l.opacity));
    }
    // Transitions: fading and masks (in the frame's pixels, from where the layer sits), only in their windows.
    if !tx.wins.is_empty() {
        let mut a = tx
            .look("T", zero, 1.0, true, &|m| m.alpha)
            .unwrap_or_else(|| "1".into());
        let (fx, fy) = (
            format!("(X+({}-W)/2+{})", num(tx.w), num(l.x * k)),
            format!("(Y+({}-H)/2+{})", num(tx.h), num(l.y * k)),
        );
        if let Some(cx) = tx.look("T", zero, 1e9, false, &|m| m.clip_x.unwrap_or(1e9)) {
            a = format!("{a}*lt({fx},{cx})");
        }
        if let Some(ct) = tx.look("T", zero, -1e9, false, &|m| m.clip_top.unwrap_or(-1e9)) {
            a = format!("{a}*gte({fy},{ct})");
        }
        if let Some(cr) = tx.look("T", zero, 1e9, false, &|m| m.clip_r.unwrap_or(1e9)) {
            a = format!(
                "{a}*lt(hypot({fx}-{},{fy}-{}),{cr})",
                num(tx.w / 2.0),
                num(tx.h / 2.0)
            );
        }
        if a != "1" {
            let _ = write!(
                chain,
                ",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip({a},0,1)':enable='{}'",
                tx.enable(c)
            );
        }
        // Blur, a step per frame (FFmpeg's blur cannot change by itself), before the zoom that enlarges it. The
        // picture gets clear room around it first, so its edges blur out as the player's do (FFmpeg's blur stops
        // at the frame's edge); the room is even on all sides, so the picture stays where it was.
        let steps = transition::blur_steps(&tx.wins, tx.fps, zero, tx.w, tx.h);
        let most = steps.iter().map(|s| s.0).fold(0.0, f64::max) * tx.kx * tx.kmax;
        if most > 0.0 {
            let room = (most * 3.0).ceil() as u32 * 2;
            let _ = write!(
                chain,
                ",pad=w=iw+{}:h=ih+{}:x={room}/2:y={room}/2:color=black@0",
                room, room
            );
        }
        for (b, lo, hi) in steps {
            let sigma = b * tx.kx * tx.kmax;
            let _ = write!(
                chain,
                ",gblur=sigma={}:steps=6:enable='between(t,{},{})'",
                num(sigma),
                num(lo),
                num(hi)
            );
        }
    }
    let rot = tx.look("t", zero, 0.0, false, &|m| m.rot);
    if c.animated("rotation").is_some() || rot.is_some() {
        let base = match c.animated("rotation") {
            Some(f) => kf_expr(f, &own("t"), 1.0),
            None => num(l.rotation),
        };
        let turn = rot.map(|r| format!("+{r}")).unwrap_or_default();
        // The frame is big enough for any turn, so the turning picture is never cut.
        let _ = write!(
            chain,
            ",rotate=a='({base}{turn})*PI/180':c=black@0:ow='hypot(iw,ih)':oh=ow"
        );
    } else if l.rotation != 0.0 {
        let a = num(l.rotation.to_radians());
        let _ = write!(chain, ",rotate=a={a}:c=black@0:ow=rotw({a}):oh=roth({a})");
    }
    let zoom = tx.look("t", zero, 1.0, true, &|m| m.k);
    if c.animated("scale").is_some() || zoom.is_some() {
        let s = match c.animated("scale") {
            Some(f) => format!("({})/{}", kf_expr(f, &own("t"), 1.0), num(top_scale(c))),
            None => "1".into(),
        };
        let z = zoom.unwrap_or_else(|| "1".into());
        let kmax = num(tx.kmax);
        let _ = write!(
            chain,
            ",scale=w='max(2,trunc(iw*{s}*{z}/{kmax}/2)*2)':h='max(2,trunc(ih*{s}*{z}/{kmax}/2)*2)':eval=frame"
        );
    }
    if l.fade_in > 0.0 {
        let _ = write!(
            chain,
            ",fade=t=in:st={}:d={}:alpha=1",
            num(tx.head),
            num(l.fade_in)
        );
    }
    if l.fade_out > 0.0 {
        let _ = write!(
            chain,
            ",fade=t=out:st={}:d={}:alpha=1",
            num(tx.head + (c.dur - l.fade_out).max(0.0)),
            num(l.fade_out)
        );
    }
    let n = *layer;
    let copy = tx.wins.iter().any(|w| w.kind == "glitch");
    let _ = write!(chain, ",setpts=PTS+{}/TB", num(zero));
    if copy {
        let _ = write!(chain, ",split[v{n}][v{n}c];");
    } else {
        let _ = write!(chain, "[v{n}];");
    }
    graph.push_str(&chain);
    let next = format!("b{}", n + 1);
    // Overlay counts the whole video's time; the keyframes, the clip's own.
    let local = format!("(t-{})", num(c.start));
    let shift = |f: &dyn Fn(&transition::Mod) -> f64| tx.look("t", 0.0, 0.0, false, f);
    let (dx, dy) = (shift(&|m| m.dx), shift(&|m| m.dy));
    // A position: (frame - layer)/2 plus the offset (and a transition's move), quoted when it is an expression.
    let at = |key: &str, still: f64, axis: &str, more: &Option<String>| {
        let more = more.as_ref().map(|e| format!("+{e}")).unwrap_or_default();
        match c.animated(key) {
            Some(f) => format!("'{axis}+({}){more}'", kf_expr(f, &local, k)),
            None if more.is_empty() => format!("{axis}+{}", num(still * k)),
            None => format!("'{axis}+{}{more}'", num(still * k)),
        }
    };
    let (x, y) = (
        at("x", l.x, "(main_w-overlay_w)/2", &dx),
        at("y", l.y, "(main_h-overlay_h)/2", &dy),
    );
    let (from, to) = (num(zero), num(c.start + c.dur + tx.tail));
    let _ = write!(
        graph,
        "[{below}][v{n}]overlay=x={x}:y={y}:eof_action=pass:enable='between(t,{from},{to})'[{next}];"
    );
    *below = next;
    // Glitch: a faint copy, moved the other way, added to what is below (the canvas's "lighter").
    if copy {
        let (w, h) = (tx.w, tx.h);
        let windows: Vec<_> = tx.wins.iter().filter(|w| w.kind == "glitch").cloned().collect();
        let copy_dx = transition::lookup(
            &windows,
            tx.fps,
            "t",
            0.0,
            0.0,
            &|win, t| {
                let f = transition::frame(
                    &win.kind,
                    ((t - win.t0) / win.d).clamp(0.0, 1.0),
                    t + win.clock,
                    w,
                    h,
                );
                match f.copy {
                    Some((role, m)) if role == win.role => m.dx,
                    _ => 0.0,
                }
            },
            false,
        )
        .unwrap_or_else(|| "0".into());
        let on = windows
            .iter()
            .map(|w| format!("between(t,{},{})", num(w.t0), num(w.end())))
            .collect::<Vec<_>>()
            .join("+");
        let xc = format!("'(main_w-overlay_w)/2+{}+{copy_dx}'", num(l.x * k));
        let yc = format!("(main_h-overlay_h)/2+{}", num(l.y * k));
        let _ = write!(
            graph,
            "color=c=black:s={}x{}:r={}:d={},format=rgba[k{n}];[k{n}][v{n}c]overlay=x={xc}:y={yc}:eof_action=pass:enable='{on}',colorchannelmixer=rr=0.35:gg=0.35:bb=0.35,format=gbrp[kc{n}];[{below}]format=gbrp[gb{n}];[gb{n}][kc{n}]blend=all_mode=addition:enable='{on}'[g{n}];",
            num(w),
            num(h),
            tx.fps,
            num(c.start + c.dur + tx.tail),
        );
        *below = format!("g{n}");
    }
    // A colour over the whole frame (white, warm light, flash), after the clip after the cut.
    for win in tx.wins.iter().filter(|w| w.role == transition::Role::B) {
        let Some(wash) = transition::frame(&win.kind, 0.5, 0.0, 1.0, 1.0).wash else {
            continue;
        };
        let a = transition::lookup(
            std::slice::from_ref(win),
            tx.fps,
            "T",
            0.0,
            0.0,
            &|w, t| {
                transition::frame(&w.kind, ((t - w.t0) / w.d).clamp(0.0, 1.0), t, 1.0, 1.0)
                    .wash
                    .map_or(0.0, |x| x.alpha)
            },
            false,
        )
        .unwrap_or_else(|| "0".into());
        let ch = |i: usize, c: &str| {
            let v = wash.colour[i];
            if wash.add {
                format!("{c}='min(255,{c}(X,Y)+{v}*{a})'")
            } else {
                format!("{c}='{c}(X,Y)*(1-{a})+{v}*{a}'")
            }
        };
        let _ = write!(
            graph,
            "[{below}]geq={}:{}:{}:a='alpha(X,Y)':enable='between(t,{},{})'[w{n}];",
            ch(0, "r"),
            ch(1, "g"),
            ch(2, "b"),
            num(win.t0),
            num(win.end())
        );
        *below = format!("w{n}");
    }
    *layer += 1;
}

/// The plan for exporting `p` to `out` (a path FFmpeg is given as one argument).
pub fn plan(p: &Project, out: &str, s: &ExportSettings) -> Result<ExportPlan, ExportError> {
    plan_part(p, out, s, Part::default())
}

/// How far around a range its part of the film is rendered: a transition is at most 2 s, so every clip in a
/// transition that reaches the range keeps the length it has in the film (transitions are no longer than
/// their clips), and the transition is the one the player shows.
const MARGIN: f64 = 3.0;

/// The plan for exporting the film from `from` to `to` seconds ("In to out"): the part around it rendered, and
/// the range kept.
pub fn plan_range(
    p: &Project,
    from: f64,
    to: f64,
    out: &str,
    s: &ExportSettings,
) -> Result<ExportPlan, ExportError> {
    let base = (from - MARGIN).max(0.0);
    let part = cut(p, base, to + MARGIN);
    let len = to.min(p.duration()) - from;
    if len <= 0.0 {
        return Err(ExportError::Empty);
    }
    plan_part(
        &part,
        out,
        s,
        Part {
            skip: from - base,
            len: Some(len),
            clock: base,
        },
    )
}

/// What of a rendered project is kept: from `skip` seconds, `len` long (all of it by default); and the film's
/// time at its 0.
#[derive(Default)]
struct Part {
    skip: f64,
    len: Option<f64>,
    clock: f64,
}

fn plan_part(p: &Project, out: &str, s: &ExportSettings, part: Part) -> Result<ExportPlan, ExportError> {
    let kept = part.len.unwrap_or_else(|| p.duration());
    if kept <= 0.0 || p.duration() <= 0.0 {
        return Err(ExportError::Empty);
    }
    // What is rendered: up to the end of the kept part.
    let total = part.skip + kept;
    let (w, h) = (s.width, s.height);
    // Positions are in the project's pixels; the export may be another size.
    let k = w as f64 / p.width as f64;
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-v".into(), "error".into(), "-y".into()];
    let mut graph = String::new();
    let mut files = Vec::new();
    let mut input = 0usize;
    let mut add_input = |args: &mut Vec<String>, more: Vec<String>| {
        args.extend(more);
        input += 1;
        input - 1
    };

    let (picture_out, sound_out) = (s.format.picture(), s.format.sound());
    // The black frame under everything (not for sound alone).
    if picture_out {
        let base = add_input(
            &mut args,
            vec![
                "-f".into(),
                "lavfi".into(),
                "-i".into(),
                if let Some((kind, a, b)) = p.background.as_deref().and_then(tl_project::gradient_stops) {
                    use tl_project::GradientType;
                    let (shape, x0, y0, x1, y1) = match kind {
                        GradientType::Horizontal => ("linear", 0, 0, w - 1, 0),
                        GradientType::Vertical => ("linear", 0, 0, 0, h - 1),
                        GradientType::Radial => ("radial", w / 2, h / 2, w / 2 - w.min(h) / 2, h / 2),
                    };
                    format!("gradients=s={w}x{h}:r={}:d={}:c0={}:c1={}:type={shape}:x0={x0}:y0={y0}:x1={x1}:y1={y1}:speed=0:seed=0",
                        s.fps, num(total), colour(Some(a)), colour(Some(b)))
                } else {
                    format!("color=c={}:s={w}x{h}:r={}:d={}", background(p), s.fps, num(total))
                },
            ],
        );
        let _ = write!(graph, "[{base}:v]format=rgba[b0];");
    }
    let mut below = "b0".to_string();
    let mut layer = 0;
    let mut sounds: Vec<String> = Vec::new();

    let file_of = |c: &Clip| -> Result<(&tl_project::Media, String), ExportError> {
        let m = c
            .media
            .as_deref()
            .and_then(|id| p.media(id))
            .ok_or_else(|| ExportError::NoFile(c.id.clone()))?;
        let path = m
            .path
            .clone()
            .ok_or_else(|| ExportError::NoFile(m.name.clone()))?;
        Ok((m, path))
    };

    // Bottom track first (tracks are listed top first).
    for track in p.tracks.iter().rev() {
        let mut clips: Vec<&Clip> = p.clips.iter().filter(|c| c.track == track.id).collect();
        clips.sort_by(|a, b| a.start.total_cmp(&b.start));
        for c in clips {
            let l = &c.look;
            let start = c.start;
            // Text: drawn on its own clear layer the size of the frame, so it turns and fades as a picture does.
            if c.media.is_none() {
                if !picture_out || track.kind != TrackKind::Text || track.hidden || c.text.is_none() {
                    continue;
                }
                let mut text = c.text.clone().unwrap_or_default();
                if l.upper {
                    text = text.to_uppercase();
                }
                let size = l.size.unwrap_or(64.0) * top_scale(c) * k;
                // A caption lit up word by word: libass draws it from a script on the same clear layer.
                let font = crate::captions::Font {
                    arabic: font_for(&text) == FONT_ARABIC,
                    family: if font_for(&text) == FONT_ARABIC {
                        "Noto Sans Arabic"
                    } else {
                        "Inter"
                    },
                };
                if let Some(script) = crate::captions::ass(c, &text, size, top_scale(c) * k, w, h, &font) {
                    let name = format!("text{layer}.ass");
                    let chain = format!(
                        "color=c=black@0:s={w}x{h}:r={}:d={},format=rgba,ass={name}:alpha=1:fontsdir=.",
                        s.fps,
                        num(c.dur),
                    );
                    files.push((name, script));
                    place(
                        &mut graph,
                        chain,
                        c,
                        &mut below,
                        &mut layer,
                        k,
                        &Trans::none(w as f64, h as f64, s.fps, k),
                    );
                    continue;
                }
                let name = format!("text{layer}.txt");
                let mut chain = format!(
                    "color=c=black@0:s={w}x{h}:r={}:d={},format=rgba,drawtext=fontfile={}:textfile={name}:expansion=none:fontsize={}:fontcolor={}:line_spacing={}:x=(w-text_w)/2:y=(h-text_h)/2",
                    s.fps,
                    num(c.dur),
                    font_for(&text),
                    num(size),
                    colour(l.color.as_deref()),
                    num(size * 0.2),
                );
                text_style(&mut chain, l, &text, size, top_scale(c) * k);
                if l.shadow {
                    let shadow = num((size / 24.0).max(1.0));
                    let _ = write!(chain, ":shadowcolor=black@0.55:shadowx={shadow}:shadowy={shadow}");
                }
                files.push((name, text));
                place(
                    &mut graph,
                    chain,
                    c,
                    &mut below,
                    &mut layer,
                    k,
                    &Trans::none(w as f64, h as f64, s.fps, k),
                );
                continue;
            }
            let (m, path) = file_of(c)?;
            let tx = Trans::of(p, c, w as f64, h as f64, s.fps, k, part.clock);
            // A sound clip's crossfade: it starts early and ends late, as far as its file allows (at normal speed).
            // Such a clip has no picture, so its input simply reaches further.
            let (sh, st) = sound_reach(p, c, m);
            let picture =
                picture_out && m.kind != MediaKind::Audio && track.kind != TrackKind::Audio && !track.hidden;
            let heard = sound_out
                && !l.muted
                && !track.muted
                && l.volume > 0.0
                && (m.kind == MediaKind::Audio || (m.kind == MediaKind::Video && m.has_audio));
            if !picture && !heard {
                continue;
            }
            let i = if m.kind == MediaKind::Image {
                add_input(
                    &mut args,
                    vec![
                        "-loop".into(),
                        "1".into(),
                        "-framerate".into(),
                        s.fps.to_string(),
                        "-t".into(),
                        num(c.dur + tx.head + tx.tail),
                        "-i".into(),
                        path,
                    ],
                )
            } else {
                add_input(
                    &mut args,
                    vec![
                        "-ss".into(),
                        num(c.source_in - sh),
                        "-t".into(),
                        num((c.dur + sh + st) * l.speed),
                        "-i".into(),
                        path,
                    ],
                )
            };
            if picture {
                // Fitted to the frame, then scaled.
                let (bw, bh) = (
                    (w as f64 * top_scale(c) * tx.kmax).round().max(2.0),
                    (h as f64 * top_scale(c) * tx.kmax).round().max(2.0),
                );
                let timing = if l.speed == 1.0 {
                    "setpts=PTS-STARTPTS".to_string()
                } else {
                    format!("setpts=(PTS-STARTPTS)/{}", num(l.speed))
                };
                let mut chain = format!(
                    "[{i}:v]{timing},fps={}{}{},scale=w={}:h={}:force_original_aspect_ratio=decrease{},format=rgba",
                    s.fps,
                    hold(&tx, m.kind == MediaKind::Image),
                    colour_filters(&l.adj, k),
                    num(bw),
                    num(bh),
                    vignette(&l.adj),
                );
                crop_and_flip(&mut chain, l);
                place(&mut graph, chain, c, &mut below, &mut layer, k, &tx);
            }
            if heard {
                let n = sounds.len();
                let ms = ((start - sh) * 1000.0).round() as i64;
                let mut chain =
                    format!("[{i}:a]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo");
                let mut speed = l.speed;
                // atempo keeps the pitch; one step goes down to 0.5
                while speed < 0.5 {
                    chain.push_str(",atempo=0.5");
                    speed /= 0.5;
                }
                if speed != 1.0 {
                    let _ = write!(chain, ",atempo={}", num(speed));
                }
                // (a sound that reaches past its clip for a crossfade has no picture: it starts `sh` early)
                let own = if sh > 0.0 {
                    format!("(t-{})", num(sh))
                } else {
                    "t".into()
                };
                let volume = l.volume * track.volume;
                if let Some(f) = c.animated("volume") {
                    let _ = write!(
                        chain,
                        ",volume='{}*({})':eval=frame",
                        num(track.volume),
                        kf_expr(f, &own, 1.0)
                    );
                } else if volume != 1.0 {
                    let _ = write!(chain, ",volume={}", num(volume));
                }
                if let Some(g) = crossfade(p, c, start - sh) {
                    let _ = write!(chain, ",volume='{g}':eval=frame");
                }
                if l.fade_in > 0.0 {
                    let _ = write!(chain, ",afade=t=in:st={}:d={}", num(sh), num(l.fade_in));
                }
                if l.fade_out > 0.0 {
                    let _ = write!(
                        chain,
                        ",afade=t=out:st={}:d={}",
                        num(sh + (c.dur - l.fade_out).max(0.0)),
                        num(l.fade_out)
                    );
                }

                // Each sound is padded with silence to the film's length: a short sound that starts late
                // (a sound effect) would otherwise end early and stall FFmpeg's mix while a layer waits.
                let _ = write!(chain, ",adelay={ms}:all=1,apad=whole_dur={}[a{n}];", num(total));
                graph.push_str(&chain);
                sounds.push(format!("[a{n}]"));
            }
        }
    }
    // A part: only what is kept, from its 0.
    let (trim, atrim) = if part.skip > 0.0 {
        (
            format!("trim=start={},setpts=PTS-STARTPTS,", num(part.skip)),
            format!(",atrim=start={},asetpts=PTS-STARTPTS", num(part.skip)),
        )
    } else {
        (String::new(), String::new())
    };
    // The picture's last step: the encoder's pixels, or for a GIF its own palette.
    if s.format == Format::Gif {
        let _ = write!(
            graph,
            "[{below}]{trim}split[g0][g1];[g0]palettegen=stats_mode=diff[pal];[g1][pal]paletteuse=dither=bayer[vout];"
        );
    } else if picture_out {
        let _ = write!(graph, "[{below}]{trim}format=yuv420p[vout];");
    }
    if sound_out {
        if sounds.is_empty() {
            let silence = add_input(
                &mut args,
                vec![
                    "-f".into(),
                    "lavfi".into(),
                    "-i".into(),
                    "anullsrc=r=48000:cl=stereo".into(),
                ],
            );
            let _ = write!(graph, "[{silence}:a]atrim=0:{}{atrim}[aout]", num(total));
        } else {
            let _ = write!(
                graph,
                "{}amix=inputs={}:normalize=0:duration=longest,atrim=0:{}{atrim}[aout]",
                sounds.concat(),
                sounds.len(),
                num(total)
            );
        }
    }
    let graph = graph.trim_end_matches(';').to_string();
    // The graph goes in a file: a long timeline's graph is longer than Windows lets a command line be.
    files.push((GRAPH.into(), graph));
    args.extend(["-/filter_complex".into(), GRAPH.into()]);
    if picture_out {
        args.extend(["-map".into(), "[vout]".into(), "-r".into(), s.fps.to_string()]);
    }
    if sound_out {
        args.extend(["-map".into(), "[aout]".into()]);
    }
    let crf = s.crf.to_string();
    let codec: Vec<&str> = match s.format {
        Format::Mp4 => vec![
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            &crf,
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ],
        // VP9 needs a little more bits than H.264 for the same look.
        Format::Webm => vec![
            "-c:v",
            "libvpx-vp9",
            "-crf",
            &crf,
            "-b:v",
            "0",
            "-row-mt",
            "1",
            "-deadline",
            "good",
            "-cpu-used",
            "4",
            "-c:a",
            "libopus",
            "-b:a",
            "160k",
        ],
        Format::Gif => vec!["-loop", "0"],
        Format::Mp3 => vec!["-c:a", "libmp3lame", "-b:a", "192k"],
        Format::Wav => vec!["-c:a", "pcm_s16le"],
    };
    args.extend(codec.into_iter().map(String::from));
    args.extend([
        "-t".into(),
        num(kept),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        out.into(),
    ]);
    Ok(ExportPlan {
        args,
        files,
        duration: kept,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tl_project::{Look, Media};

    fn project() -> Project {
        let mut p = Project::new("p", "Test");
        let media = |id: &str, kind, duration, has_audio| Media {
            id: id.into(),
            name: format!("{id}.file"),
            kind,
            duration,
            path: Some(format!("C:/clips/{id}.file")),
            width: None,
            height: None,
            has_audio,
        };
        p.media = vec![
            media("vid", MediaKind::Video, Some(10.0), true),
            media("pic", MediaKind::Image, None, false),
            media("mp3", MediaKind::Audio, Some(30.0), true),
        ];
        let clip = |id: &str, track: &str, start, dur, media: Option<&str>, look: Look| Clip {
            id: id.into(),
            track: track.into(),
            start,
            dur,
            source_in: 1.0,
            media: media.map(Into::into),
            text: None,
            keyframes: Default::default(),
            look,
        };
        p.clips = vec![
            clip(
                "a",
                "v1",
                0.0,
                4.0,
                Some("vid"),
                Look {
                    volume: 0.5,
                    fade_in: 1.0,
                    ..Look::default()
                },
            ),
            clip(
                "b",
                "v1",
                4.0,
                2.0,
                Some("pic"),
                Look {
                    scale: 0.5,
                    x: 100.0,
                    rotation: 90.0,
                    ..Look::default()
                },
            ),
            clip(
                "m",
                "a1",
                0.0,
                6.0,
                Some("mp3"),
                Look {
                    muted: true,
                    ..Look::default()
                },
            ),
            Clip {
                text: Some("Hello".into()),
                media: None,
                ..clip(
                    "t",
                    "t1",
                    1.0,
                    2.0,
                    None,
                    Look {
                        size: Some(80.0),
                        rotation: -10.0,
                        y: -20.0,
                        ..Look::default()
                    },
                )
            },
        ];
        p
    }

    fn settings() -> ExportSettings {
        ExportSettings {
            width: 1920,
            height: 1080,
            fps: 30,
            crf: 23,
            format: Format::Mp4,
        }
    }

    #[test]
    fn keyframes_become_eased_expressions_of_the_clips_time() {
        use tl_project::Keyframe;
        let kf = |t, v, e| Keyframe { t, v, e };
        let line = [
            kf(1.0, 10.0, Some(Ease::Named(EaseName::Linear))),
            kf(3.0, 30.0, None),
        ];
        assert_eq!(
            kf_expr(&line, "t", 2.0),
            "if(lt(t,1),(20),if(lt(t,3),(20)+(40)*(clip((t-1)/2,0,1)),(60)))"
        );
        let hold = [
            kf(0.0, 1.0, Some(Ease::Named(EaseName::Hold))),
            kf(1.0, 5.0, None),
        ];
        assert_eq!(
            kf_expr(&hold, "T", 1.0),
            "if(lt(T,0),(1),if(lt(T,1),(1)+(4)*(0),(5)))"
        );
        // the easings match the player's
        let smooth = Ease::Named(EaseName::Smooth);
        assert_eq!(smooth.at(0.25), 0.0625);
        assert_eq!(smooth.at(0.75), 0.9375);
        assert!((Ease::Curve([0.0, 0.0, 1.0, 1.0]).at(0.3) - 0.3).abs() < 1e-6);

        // a clip that grows from 0.5 to 2 is made at 2 and shrunk frame by frame; it moves along x
        let mut p = project();
        let b = p.clips.iter_mut().find(|c| c.id == "b").unwrap();
        b.keyframes
            .insert("scale".into(), vec![kf(0.0, 0.5, None), kf(2.0, 2.0, None)]);
        b.keyframes.insert(
            "x".into(),
            vec![
                kf(0.0, 0.0, Some(Ease::Named(EaseName::Linear))),
                kf(2.0, 100.0, None),
            ],
        );
        let plan = plan(&p, "out.mp4", &settings()).unwrap();
        let graph = &plan.files.iter().find(|(n, _)| n == "graph.txt").unwrap().1;
        assert!(graph.contains("scale=w=3840:h=2160:force_original_aspect_ratio=decrease"));
        assert!(graph.contains(":eval=frame"));
        assert!(graph.contains("overlay=x='(main_w-overlay_w)/2+(if(lt((t-4),0),(0),if(lt((t-4),2),(0)+(150)*(clip(((t-4)-0)/2,0,1)),(150))))'"));
    }

    #[test]
    fn crops_flips_styles_text_and_paints_the_background() {
        let mut p = project();
        p.background = Some("#112233".into());
        let b = p.clips.iter_mut().find(|c| c.id == "b").unwrap();
        b.look.crop = tl_project::Crop {
            left: 0.25,
            bottom: 0.5,
            ..Default::default()
        };
        b.look.flip_h = true;
        let t = p.clips.iter_mut().find(|c| c.id == "t").unwrap();
        t.text = Some(
            "Hello
there"
                .into(),
        );
        t.look.align = TextAlign::Right;
        t.look.stroke = 4.0;
        t.look.stroke_color = Some("#ff0000".into());
        t.look.shadow = false;
        t.look.text_box = true;
        t.look.upper = true;
        let plan = plan(&p, "out.mp4", &settings()).unwrap();
        let args = plan.args.join(" ");
        let graph = &plan.files.iter().find(|(n, _)| n == "graph.txt").unwrap().1;
        assert!(args.contains("color=c=0x112233:s=1920x1080"));
        // the kept part stays where it was: cut, padded back with clear pixels, then mirrored
        assert!(graph.contains(
            ",crop=w=iw*0.75:h=ih*0.5:x=iw*0.25:y=ih*0,pad=w=iw/0.75:h=ih/0.5:x=iw*0.25/0.75:y=ih*0/0.5:color=black@0,hflip,rotate="
        ));
        // text: capitals, lines to the right, a 6 px outline at 1.5× the frame, a black box, no shadow
        let text = &plan.files.iter().find(|(n, _)| n.starts_with("text")).unwrap().1;
        assert_eq!(
            text,
            "HELLO
THERE"
        );
        assert!(
            graph.contains(
                ":text_align=R:borderw=6:bordercolor=0xff0000:box=1:boxcolor=0x000000:boxborderw=30"
            )
        );
        assert!(!graph.contains("shadowx"));
    }

    #[test]
    fn plans_layers_text_and_sound() {
        let plan = plan(&project(), "out.mp4", &settings()).unwrap();
        let args = plan.args.join(" ");
        // the graph is in a file beside the text files, named on the command line
        assert!(args.contains("-/filter_complex graph.txt"));
        let graph = &plan.files.iter().find(|(n, _)| n == "graph.txt").unwrap().1;
        assert_eq!(plan.duration, 6.0);
        // inputs: the black frame, the video from 1 s in, the picture looped (the muted song is left out)
        assert!(args.contains("color=c=black:s=1920x1080:r=30:d=6"));
        assert!(args.contains("-ss 1 -t 4 -i C:/clips/vid.file"));
        assert!(args.contains("-loop 1 -framerate 30 -t 2 -i C:/clips/pic.file"));
        assert!(!args.contains("mp3.file"));
        // the picture: half size, 100 project px right (150 in a 1920 export), turned, from 4 s
        assert!(graph.contains("scale=w=960:h=540"));
        assert!(graph.contains("rotate=a=1.5708"));
        assert!(graph.contains("overlay=x=(main_w-overlay_w)/2+150"));
        assert!(graph.contains("setpts=PTS+4/TB"));
        assert!(graph.contains("fade=t=in:st=0:d=1:alpha=1"));
        // the text is the last layer (top track): its own clear frame, from its file, 80 px scaled to the
        // export, bold Inter, turned and placed as a picture is
        assert!(graph.contains("color=c=black@0:s=1920x1080:r=30:d=2,format=rgba,drawtext"));
        assert!(graph.contains("drawtext=fontfile=font.ttf:textfile=text2.txt:expansion=none:fontsize=120"));
        assert!(graph.contains("rotate=a=-0.1745"));
        assert!(graph.contains("[b2][v2]overlay=x=(main_w-overlay_w)/2+0:y=(main_h-overlay_h)/2+-30"));
        assert_eq!(plan.files[0], ("text2.txt".to_string(), "Hello".to_string()));
        // the video's sound at half volume, faded in, mixed alone
        assert!(graph.contains("volume=0.5,afade=t=in:st=0:d=1,adelay=0:all=1,apad=whole_dur="));
        assert!(graph.contains("[a0]amix=inputs=1"));
        assert!(args.ends_with("-progress pipe:1 -nostats out.mp4"));
    }

    #[test]
    fn plays_clips_faster_or_slower_with_their_colour_and_the_track_volume() {
        let mut p = project();
        p.clips.retain(|c| c.id == "a");
        p.clips[0].look.speed = 0.25;
        p.clips[0].look.adj.saturation = -100.0;
        p.clips[0].look.adj.brightness = 10.0;
        p.tracks.iter_mut().find(|t| t.id == "v1").unwrap().volume = 2.0;
        let plan = plan(&p, "o.mp4", &settings()).unwrap();
        let args = plan.args.join(" ");
        let graph = &plan.files.iter().find(|(n, _)| n == "graph.txt").unwrap().1;
        assert!(args.contains("-ss 1 -t 1 -i C:/clips/vid.file")); // 4 s at 0.25x shows 1 s of the file
        assert!(graph.contains("setpts=(PTS-STARTPTS)/0.25,fps=30,colorchannelmixer=rr=1.1:gg=1.1:bb=1.1,eq=contrast=1:saturation=0,scale"));
        // sound: two halvings keep the pitch at 0.25x; the clip's half volume times the track's double
        assert!(graph.contains("atempo=0.5,atempo=0.5,afade"));
        assert!(!graph.contains("volume="));
    }

    #[test]
    fn cuts_the_marked_range_into_a_project_of_its_own() {
        let mut p = project();
        p.clips[0].look.speed = 2.0; // a: 0..4 s at 2x, from 1 s into its file, faded in over 1 s
        let part = cut(&p, 1.5, 5.0);
        let a = part.clips.iter().find(|c| c.id == "a").unwrap();
        assert_eq!(
            (a.start, a.dur, a.source_in, a.look.fade_in),
            (0.0, 2.5, 4.0, 0.0)
        );
        let b = part.clips.iter().find(|c| c.id == "b").unwrap(); // the picture, 4..6 s
        assert_eq!((b.start, b.dur), (2.5, 1.0));
        assert_eq!(part.duration(), 3.5);
        assert!(part.clips.iter().all(|c| c.start >= 0.0));
    }

    #[test]
    fn a_range_keeps_the_transitions_it_cuts_through_as_in_the_film() {
        let mut p = project();
        let b = p.clips.iter_mut().find(|c| c.id == "b").unwrap();
        b.look.trans = Some(tl_project::Transition {
            kind: "dissolve".into(),
            dur: 1.2,
        });
        // 4.5..5.5 s: rendered from 1.5 s (a margin of 3), the picture still 2 s long, so its dissolve is 1.2 s
        // (cut at the range it would be 1 s): it comes in 0.6 s before its start, 2.5 s into the part.
        let plan = plan_range(&p, 4.5, 5.5, "o.mp4", &settings()).unwrap();
        let graph = &plan.files.iter().find(|(n, _)| n == GRAPH).unwrap().1;
        assert!(graph.contains("enable='between(t,1.9,4.5)'"), "{graph}");
        assert!(graph.contains("trim=start=3,setpts=PTS-STARTPTS,format=yuv420p[vout]"));
        assert!(graph.contains(",atrim=start=3,asetpts=PTS-STARTPTS[aout]"));
        assert_eq!(plan.duration, 1.0);
        assert!(plan.args.windows(2).any(|w| w[0] == "-t" && w[1] == "1"));
        // past the end: only what there is; nothing at all is refused
        assert_eq!(
            plan_range(&p, 5.0, 9.0, "o.mp4", &settings()).unwrap().duration,
            1.0
        );
        assert_eq!(
            plan_range(&p, 7.0, 9.0, "o.mp4", &settings()),
            Err(ExportError::Empty)
        );
    }

    #[test]
    fn exports_silence_when_nothing_is_heard_and_refuses_an_empty_project() {
        let mut p = project();
        p.clips.retain(|c| c.id == "b");
        let plan = plan(&p, "o.mp4", &settings()).unwrap();
        assert!(plan.args.iter().any(|a| a == "anullsrc=r=48000:cl=stereo"));
        assert_eq!(font_for("Hello"), FONT);
        assert_eq!(font_for("سڵاو Hello"), FONT_ARABIC); // Kurdish (Sorani) with English
        assert_eq!(
            super::plan(&Project::new("e", "E"), "o.mp4", &settings()),
            Err(ExportError::Empty)
        );
    }
}

#[cfg(test)]
mod live {
    use super::*;
    use std::process::Command;
    use tl_project::{Look, Media};

    fn ffmpeg() -> bool {
        Command::new("ffmpeg")
            .arg("-version")
            .output()
            .is_ok_and(|o| o.status.success())
    }

    /// Every transition renders (FFmpeg takes each one's filters), and a sound crossfade plays both sounds.
    #[test]
    fn renders_every_transition_with_ffmpeg() {
        if !ffmpeg() {
            eprintln!("ffmpeg is not installed; skipped");
            return;
        }
        let dir = std::env::temp_dir().join(format!("tl-trans-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let make = |name: &str, src: &str| {
            let f = dir.join(name);
            let ok = Command::new("ffmpeg")
                .args([
                    "-v", "error", "-y", "-f", "lavfi", "-i", src, "-pix_fmt", "yuv420p",
                ])
                .arg(&f)
                .status()
                .unwrap();
            assert!(ok.success());
            f.to_string_lossy().to_string()
        };
        let a = make("a.mp4", "testsrc=s=320x240:r=30:d=2");
        let b = make("b.mp4", "color=c=blue:s=320x240:r=30:d=2");
        let tone = |f: &str, name: &str| {
            let out = dir.join(name);
            let ok = Command::new("ffmpeg")
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    &format!("sine=f={f}:d=3"),
                ])
                .arg(&out)
                .status()
                .unwrap();
            assert!(ok.success());
            out.to_string_lossy().to_string()
        };
        let (low, high) = (tone("300", "low.wav"), tone("900", "high.wav"));
        let media = |id: &str, path: &str, kind, len| Media {
            id: id.into(),
            name: id.into(),
            kind,
            duration: Some(len),
            path: Some(path.into()),
            width: Some(320),
            height: Some(240),
            has_audio: false,
        };
        for kind in tl_project::TRANSITIONS {
            let mut p = Project::new("p", "T");
            p.media = vec![
                media("a", &a, MediaKind::Video, 2.0),
                media("b", &b, MediaKind::Video, 2.0),
                media("lo", &low, MediaKind::Audio, 3.0),
                media("hi", &high, MediaKind::Audio, 3.0),
            ];
            let clip = |id: &str, track: &str, start, media: &str, source_in| Clip {
                id: id.into(),
                track: track.into(),
                start,
                dur: 1.0,
                source_in,
                media: Some(media.into()),
                text: None,
                keyframes: Default::default(),
                look: Look::default(),
            };
            let mut second = clip("y", "v1", 1.0, "b", 0.5);
            second.look.trans = Some(tl_project::Transition {
                kind: kind.into(),
                dur: 0.6,
            });
            let mut song = clip("s2", "a1", 1.0, "hi", 1.0);
            song.look.trans = Some(tl_project::Transition {
                kind: "crossfade".into(),
                dur: 0.6,
            });
            p.clips = vec![
                clip("x", "v1", 0.0, "a", 0.5),
                second,
                clip("s1", "a1", 0.0, "lo", 0.0),
                song,
            ];
            let out = dir.join(format!("{kind}.mp4"));
            let plan = plan(
                &p,
                &out.to_string_lossy(),
                &ExportSettings {
                    width: 320,
                    height: 180,
                    fps: 30,
                    crf: 30,
                    format: Format::Mp4,
                },
            )
            .unwrap();
            for (name, text) in &plan.files {
                std::fs::write(dir.join(name), text).unwrap();
            }
            let run = Command::new("ffmpeg")
                .args(&plan.args)
                .current_dir(&dir)
                .output()
                .unwrap();
            assert!(
                run.status.success(),
                "{kind}: {}",
                String::from_utf8_lossy(&run.stderr)
            );
            // both pictures reach over the cut (held edge frames) and the sound starts early
            let graph = &plan.files.iter().find(|f| f.0 == GRAPH).unwrap().1;
            assert!(
                graph.contains("tpad=start_duration=0.3:start_mode=clone"),
                "{kind}"
            );
            assert!(graph.contains("sin(PI/2*clip("), "{kind}");
        }
    }

    /// Renders a real file: a test video with sound, a picture over it and a title, and checks the result.
    #[test]
    fn renders_a_project_with_ffmpeg() {
        if !ffmpeg() {
            eprintln!("ffmpeg is not installed; skipped");
            return;
        }
        let dir = std::env::temp_dir().join(format!("tl-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("src.mp4");
        let made = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=s=320x240:r=30:d=3",
                "-f",
                "lavfi",
                "-i",
            ])
            .args(["sine=f=440:d=3", "-shortest", "-pix_fmt", "yuv420p"])
            .arg(&src)
            .status()
            .unwrap();
        assert!(made.success());
        // a short sound effect that starts late (each sound is padded to the film's length)
        let sfx = dir.join("sfx.wav");
        let made = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=880:d=0.4"])
            .arg(&sfx)
            .status()
            .unwrap();
        assert!(made.success());
        // the fonts the app ships for export
        let fonts =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/src-tauri/fonts");
        std::fs::copy(fonts.join("Inter-Bold.ttf"), dir.join(FONT)).unwrap();
        std::fs::copy(fonts.join("NotoSansArabic-Bold.ttf"), dir.join(FONT_ARABIC)).unwrap();

        let mut p = Project::new("p", "Live");
        p.background = Some("linear-gradient(90deg in srgb, #203040, #804020)".into());
        p.media = vec![
            Media {
                id: "m".into(),
                name: "src.mp4".into(),
                kind: tl_project::MediaKind::Video,
                duration: Some(3.0),
                path: Some(src.to_string_lossy().into()),
                width: Some(320),
                height: Some(240),
                has_audio: true,
            },
            Media {
                id: "s".into(),
                name: "sfx.wav".into(),
                kind: tl_project::MediaKind::Audio,
                duration: Some(0.4),
                path: Some(sfx.to_string_lossy().into()),
                width: None,
                height: None,
                has_audio: true,
            },
        ];
        let clip = |id: &str, track: &str, start, dur, look| Clip {
            id: id.into(),
            track: track.into(),
            start,
            dur,
            source_in: 0.5,
            media: Some("m".into()),
            text: None,
            keyframes: Default::default(),
            look,
        };
        p.clips = vec![
            clip(
                "a",
                "v1",
                0.0,
                2.0,
                Look {
                    fade_out: 0.5,
                    speed: 0.25, // slow motion: half a second of the file over 2 s
                    ..Look::default()
                },
            ),
            clip(
                "b",
                "v1",
                2.0,
                1.0,
                Look {
                    scale: 0.5,
                    rotation: 30.0,
                    opacity: 0.7,
                    speed: 2.0,
                    flip_h: true,
                    flip_v: true,
                    crop: tl_project::Crop {
                        left: 0.2,
                        top: 0.1,
                        right: 0.15,
                        bottom: 0.3,
                    },
                    adj: tl_project::Adjust {
                        brightness: 20.0,
                        contrast: 10.0,
                        saturation: -50.0,
                        hue: 30.0,
                        temperature: 40.0,
                        vignette: 50.0,
                        blur: 2.0,
                    },
                    ..Look::default()
                },
            ),
            Clip {
                media: None,
                text: Some(
                    "Hi \"there\": 100%
second line"
                        .into(),
                ),
                ..clip(
                    "t",
                    "t1",
                    0.5,
                    1.5,
                    Look {
                        fade_in: 0.3,
                        rotation: 8.0,
                        align: tl_project::TextAlign::Left,
                        stroke: 3.0,
                        shadow: false,
                        text_box: true,
                        box_color: Some("#224466".into()),
                        upper: true,
                        ..Look::default()
                    },
                )
            },
            Clip {
                media: None,
                text: Some("سڵاو لە هەمووان".into()), // Kurdish (Sorani), right to left
                ..clip(
                    "k",
                    "t1",
                    2.0,
                    1.0,
                    Look {
                        y: 150.0,
                        // a karaoke caption: drawn by libass, word by word
                        caption: Some(tl_project::Caption {
                            look: "karaoke".into(),
                            words: ["سڵاو", "لە", "هەمووان"]
                                .iter()
                                .enumerate()
                                .map(|(i, t)| tl_project::Word {
                                    t: (*t).into(),
                                    s: i as f64 / 3.0,
                                    e: (i + 1) as f64 / 3.0,
                                })
                                .collect(),
                            lang: Some("ckb".into()),
                            hl: None,
                        }),
                        ..Look::default()
                    },
                )
            },
            Clip {
                media: Some("s".into()),
                source_in: 0.0,
                ..clip("s", "a1", 1.0, 0.4, Look::default())
            },
        ];
        let out = dir.join("out.mp4");
        // keyframes of every kind: the second clip moves, grows, turns and fades in; the text slides; the first
        // clip's sound dips
        {
            use tl_project::{Ease, EaseName, Keyframe};
            let kf = |t: f64, v: f64, e: Option<Ease>| Keyframe { t, v, e };
            let b = p.clips.iter_mut().find(|c| c.id == "b").unwrap();
            b.keyframes.insert(
                "x".into(),
                vec![
                    kf(0.0, -100.0, Some(Ease::Curve([0.2, 0.0, 0.4, 1.4]))),
                    kf(1.0, 100.0, None),
                ],
            );
            b.keyframes.insert(
                "scale".into(),
                vec![
                    kf(0.0, 0.3, Some(Ease::Named(EaseName::Linear))),
                    kf(1.0, 0.8, None),
                ],
            );
            b.keyframes.insert(
                "rotation".into(),
                vec![
                    kf(0.0, 0.0, Some(Ease::Named(EaseName::Out))),
                    kf(0.5, 90.0, Some(Ease::Named(EaseName::Hold))),
                    kf(1.0, 180.0, None),
                ],
            );
            b.keyframes.insert(
                "opacity".into(),
                vec![kf(0.0, 0.2, Some(Ease::Named(EaseName::In))), kf(1.0, 1.0, None)],
            );
            let t = p.clips.iter_mut().find(|c| c.id == "t").unwrap();
            t.keyframes
                .insert("y".into(), vec![kf(0.0, 60.0, None), kf(1.5, -60.0, None)]);
            let a = p.clips.iter_mut().find(|c| c.id == "a").unwrap();
            a.keyframes.insert(
                "volume".into(),
                vec![kf(0.0, 1.0, None), kf(1.0, 0.2, None), kf(2.0, 1.0, None)],
            );
        }
        let plan = plan(
            &p,
            &out.to_string_lossy(),
            &ExportSettings {
                width: 640,
                height: 360,
                fps: 30,
                crf: 28,
                format: Format::Mp4,
            },
        )
        .unwrap();
        // the karaoke caption is a script for libass, in the Arabic-script font
        assert!(
            plan.files
                .iter()
                .any(|(n, t)| n.ends_with(".ass") && t.contains("Style: C,Noto Sans Arabic,"))
        );
        for (name, text) in &plan.files {
            std::fs::write(dir.join(name), text).unwrap();
        }
        let run = Command::new("ffmpeg")
            .args(&plan.args)
            .current_dir(&dir)
            .output()
            .unwrap();
        assert!(run.status.success(), "{}", String::from_utf8_lossy(&run.stderr));
        assert!(String::from_utf8_lossy(&run.stdout).contains("progress=end"));
        let probe = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_name,width,height",
                "-of",
                "csv=p=0",
            ])
            .arg(&out)
            .output()
            .unwrap();
        let info = String::from_utf8_lossy(&probe.stdout);
        assert!(info.contains("h264,640,360"), "{info}");
        assert!(info.contains("aac"), "{info}");
        let length: f64 = info.lines().last().unwrap().trim().parse().unwrap();
        assert!((length - 3.0).abs() < 0.1, "{length}");
        // TL_KEEP_EXPORT=<folder> keeps the video to look at
        if let Ok(keep) = std::env::var("TL_KEEP_EXPORT") {
            let _ = std::fs::copy(&out, std::path::Path::new(&keep).join("live-export.mp4"));
        }
        // The other formats, small: each file has the codecs it should, and the sound-only ones no picture.
        for (format, name, want) in [
            (Format::Webm, "out.webm", "vp9,opus"),
            (Format::Gif, "out.gif", "gif"),
            (Format::Mp3, "out.mp3", "mp3"),
            (Format::Wav, "out.wav", "pcm_s16le"),
        ] {
            let out = dir.join(name);
            let settings = ExportSettings {
                width: 320,
                height: 180,
                fps: 15,
                crf: 34,
                format,
            };
            let plan = super::plan(&p, &out.to_string_lossy(), &settings).unwrap();
            for (n, text) in &plan.files {
                std::fs::write(dir.join(n), text).unwrap();
            }
            let run = Command::new("ffmpeg")
                .args(&plan.args)
                .current_dir(&dir)
                .output()
                .unwrap();
            assert!(
                run.status.success(),
                "{name}: {}",
                String::from_utf8_lossy(&run.stderr)
            );
            let probe = Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "stream=codec_name",
                    "-of",
                    "csv=p=0",
                ])
                .arg(&out)
                .output()
                .unwrap();
            let codecs = String::from_utf8_lossy(&probe.stdout)
                .lines()
                .map(str::trim)
                .collect::<Vec<_>>()
                .join(",");
            assert_eq!(codecs, want, "{name}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
