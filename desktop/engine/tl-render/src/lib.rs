//! The compositor. Step 4 draws frames on the GPU with wgpu (Direct3D 12, Metal or Vulkan): layers,
//! transforms, blend modes, masks, keying and grading as WGSL shaders, with decoding on worker threads.
//! Step 1 fixes what the compositor works out for a frame: which clips are visible, bottom to top.

use tl_project::{Clip, Project, TrackKind};

/// The clips seen at time `t`, in drawing order (bottom track first), skipping hidden tracks and sound.
pub fn visible_at(project: &Project, t: f64) -> Vec<&Clip> {
    project
        .tracks
        .iter()
        .rev()
        .filter(|track| !track.hidden && track.kind != TrackKind::Audio)
        .flat_map(|track| {
            project
                .clips
                .iter()
                .filter(move |c| c.track == track.id && t >= c.start && t < c.end())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use tl_project::Track;

    #[test]
    fn draws_lower_tracks_first_and_skips_hidden_and_audio() {
        let mut p = Project::new("p", "Test");
        p.tracks.insert(
            0,
            Track {
                id: "t1".into(),
                kind: TrackKind::Text,
                name: None,
                locked: false,
                hidden: false,
                muted: false,
            },
        );
        let clip = |id: &str, track: &str| Clip {
            id: id.into(),
            track: track.into(),
            start: 0.0,
            dur: 2.0,
            source_in: 0.0,
            media: None,
            text: None,
            keyframes: BTreeMap::new(),
        };
        p.clips = vec![clip("title", "t1"), clip("video", "v1"), clip("music", "a1")];
        let ids: Vec<_> = visible_at(&p, 1.0).iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["video", "title"]);
        p.tracks[0].hidden = true;
        assert_eq!(visible_at(&p, 1.0).len(), 1);
        assert!(visible_at(&p, 2.0).is_empty());
    }
}
