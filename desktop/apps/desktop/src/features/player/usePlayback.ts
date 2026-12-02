// React's view of the playback clock: components that show the time subscribe to it, so a frame of
// playback re-renders the time label and the playhead, not the whole editor.
import {useSyncExternalStore} from 'react';
import type {Playback} from './playback';

/** The playhead's time (seconds). */
export function useTime(pb: Playback): number {
  return useSyncExternalStore(pb.subscribe, () => pb.time);
}

/** Whether it plays, loops and is muted, the shuttle speed and the preview's volume. */
export function usePlayState(pb: Playback): {playing: boolean; loop: boolean; muted: boolean; rate: number; volume: number} {
  const key = useSyncExternalStore(pb.subscribe, () => `${+pb.playing}${+pb.loop}${+pb.muted} ${pb.rate} ${pb.volume}`);
  const [flags, rate, volume] = key.split(' ');
  return {playing: flags![0] === '1', loop: flags![1] === '1', muted: flags![2] === '1', rate: Number(rate), volume: Number(volume)};
}

/** The project's length (seconds), which changes as clips are edited. */
export function useEnd(pb: Playback): number {
  return useSyncExternalStore(pb.subscribe, () => pb.end);
}
