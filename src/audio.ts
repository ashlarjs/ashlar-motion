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
export type SoundRun = Omit<SoundCue, "volume"> & { from: number; volumes: number[] };

/** Join per-frame cues into continuous runs. Frame numbers count from `first`. */
export function joinCues(frames: readonly (readonly SoundCue[])[], first = 0): SoundRun[] {
  const runs: SoundRun[] = [];
  let open = new Map<string, SoundRun>();
  frames.forEach((cues, i) => {
    const next = new Map<string, SoundRun>();
    const copies = new Map<string, number>();
    for (const { volume, ...cue } of cues) {
      const id = JSON.stringify([cue.src, cue.anchor, cue.trimStart, cue.playbackRate]);
      // The same sound can play twice at once; number the copies to keep them apart.
      const copy = copies.get(id) ?? 0;
      copies.set(id, copy + 1);
      const key = `${copy}:${id}`;
      let run = open.get(key);
      if (!run) runs.push((run = { ...cue, from: first + i, volumes: [] }));
      run.volumes.push(volume);
      next.set(key, run);
    }
    open = next;
  });
  return runs;
}

const registered = new Set<() => SoundCue | null>();
export function registerSound(read: () => SoundCue | null) {
  registered.add(read);
  return () => void registered.delete(read);
}
export function currentSounds() {
  return [...registered].map((read) => read()).filter((cue) => cue !== null);
}
