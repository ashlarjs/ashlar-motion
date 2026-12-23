import test from "node:test";
import assert from "node:assert/strict";
import { joinCues } from "../renderer/sounds.mjs";

const cue = (anchor, volume = 1, src = "a.mp3") => ({
  src,
  anchor,
  trimStart: 0,
  playbackRate: 1,
  volume,
});
const shape = (runs) => runs.map(({ anchor, from, volumes }) => [anchor, from, volumes]);

test("joins neighbouring frames and splits on gaps and loop restarts", () => {
  assert.deepEqual(
    shape(joinCues([[cue(0)], [cue(0, 0.5)], [], [cue(0)], [cue(4)], [cue(4)]], 10)),
    [
      [0, 10, [1, 0.5]],
      [0, 13, [1]],
      [4, 14, [1, 1]],
    ],
  );
});
test("keeps identical sounds that play together apart", () => {
  assert.deepEqual(shape(joinCues([[cue(0), cue(0)], [cue(0), cue(0)]])), [
    [0, 0, [1, 1]],
    [0, 0, [1, 1]],
  ]);
});
