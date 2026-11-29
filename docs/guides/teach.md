# Learn from a reference video

In the editor, open **Main menu → Feed the brain**. Pick a video and write what you want Tempoloom
to study. For example, “Learn the motion and music” saves techniques and measurements for those
topics. Click **Learn**. The editor stays open while the analysis runs in the background.

Tempoloom measures the video locally and can use a configured model to interpret relevant sample
frames when your sharing settings and budget allow it. It saves scoped observations and reusable
lessons in the existing SQLite database, and keeps a copy of the uploaded reference. Ask AI and
Studio retrieve relevant lessons for future projects.

## What is measured (FFmpeg only, nothing to install)

| Part | Numbers |
| --- | --- |
| Pacing | Hard cuts and their times, cuts per minute, typical shot length, the first cut |
| Motion | How much changes inside shots (not the cuts), share of still time, bursts, the busiest moment |
| Colour | Brightness, saturation, contrast, the main colours, background and accent |
| Layout | Fine detail, where it sits (top, middle, bottom), an 8×8 light map |
| Sound | Tempo, sound events a second, loudness, share of cuts on a beat against chance |
| Speech (optional) | Words a second, words in the first 3 seconds |

Typography and on-screen captions require a model that can interpret sample frames. When a topic
has insufficient evidence, the upload dialog reports it.

## How lessons are combined

Similar lessons can share evidence. Conflicting examples are kept at lower confidence, and the
current project instructions take priority when applying a lesson. When three distinct reference
videos agree on a measured aspect, their shared range can become a reusable pattern.

## Terminal workflow

The existing terminal commands also support manual analysis of a reference and its frame sheets.
## Commands

```bash
pnpm tempoloom teach open [--port 4747] [--no-browser]
pnpm tempoloom teach add clip.mp4 --topics pacing,audio --prompt "learn the cut rhythm" --start 2 --end 14 --mark "5.2:this transition"
pnpm tempoloom teach add clip.mp4 --bad --topics typography          # a bad example
pnpm tempoloom teach next                                            # the next video to study
pnpm tempoloom teach learn ID --topic pacing "Cut on the beat, about once a second at 120 BPM."
pnpm tempoloom teach finish ID
pnpm tempoloom teach list | show ID | similar ID | patterns
pnpm tempoloom teach keep LESSON | remove LESSON | forget ID
pnpm tempoloom teach rename ID "NAME"
```
