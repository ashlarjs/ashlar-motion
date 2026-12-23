/**
 * Join the sounds of each frame into continuous runs. Frame numbers count from `first`.
 *
 * @param {import("../src/audio.ts").SoundCue[][]} frames
 */
export function joinCues(frames, first = 0) {
  const runs = [];
  let open = new Map();
  frames.forEach((cues, i) => {
    const next = new Map();
    const copies = new Map();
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
