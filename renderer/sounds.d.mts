import type { SoundCue } from "../src/audio.ts";

export type SoundRun = Omit<SoundCue, "volume"> & {
  /** First frame of the run, and its volume in each frame. */
  from: number;
  volumes: number[];
};
export function joinCues(frames: readonly SoundCue[][], first?: number): SoundRun[];
