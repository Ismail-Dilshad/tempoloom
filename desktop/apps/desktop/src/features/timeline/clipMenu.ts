// The clip's right-click menu belongs to the timeline; the player opens the same menu for the layer under
// the pointer. The timeline says how to open it; the player asks.
import type {Id} from '@/types/project';

type Opener = (id: Id, x: number, y: number) => void;
let opener: Opener | null = null;

/** The timeline registers how it opens a clip's menu. Answers a function that stops it. */
export function onClipMenu(fn: Opener): () => void {
  opener = fn;
  return () => {
    if (opener === fn) opener = null;
  };
}

/** Opens a clip's menu at a point on the screen. */
export function openClipMenu(id: Id, x: number, y: number) {
  opener?.(id, x, y);
}

type Checker = (range: boolean, back?: () => void) => void;
let checker: Checker | null = null;

/** The timeline registers how it runs Check timeline (the export dialog asks for it too). */
export function onTimelineCheck(fn: Checker): () => void {
  checker = fn;
  return () => {
    if (checker === fn) checker = null;
  };
}

/** Check timeline: the whole video, or the marked part; `back` is offered as Back to export. */
export function openTimelineCheck(range: boolean, back?: () => void) {
  checker?.(range, back);
}
