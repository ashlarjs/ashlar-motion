/** One sound in one frame. `anchor` is the composition frame where its clock reads zero. */
export type SoundCue = {
  src: string;
  anchor: number;
  /** Seconds skipped at the start of the file. */
  trimStart: number;
  playbackRate: number;
  volume: number;
  /** Set for video clips, which may have no sound. */
  optional?: boolean;
};
const registered = new Set<() => SoundCue | null>();
export function registerSound(read: () => SoundCue | null) {
  registered.add(read);
  return () => void registered.delete(read);
}
export function currentSounds() {
  return [...registered].map((read) => read()).filter((cue) => cue !== null);
}
