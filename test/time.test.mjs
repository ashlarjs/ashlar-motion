import test from "node:test";
import assert from "node:assert/strict";
import { frameAt, localFrame, interpolate, validate } from "../src/time.ts";
const config = { fps: 30, width: 640, height: 360, durationInFrames: 18000 };
test("clock supports out of order seeks and clamps at both ends", () => {
  assert.deepEqual(
    [600, 1, 0, 0.5, -1, 1, 599.966667].map((s) => frameAt(s, config)),
    [17999, 30, 0, 15, 0, 30, 17999],
  );
  assert.throws(() => frameAt(NaN, config));
});
test("no cumulative drift after ten minutes", () => {
  for (let i = 0; i < 18000; i++) assert.equal(frameAt(i / 30, config), i);
});
test("sequences use half-open intervals and relative frames", () => {
  assert.deepEqual(
    [9, 10, 19, 20].map((f) => localFrame(f, 10, 10)),
    [null, 0, 9, null],
  );
  assert.equal(localFrame(localFrame(19, 10, 10), 5, 5), 4);
});
test("clamps interpolation and supports easing", () => {
  assert.deepEqual(
    [-2, 1, 5].map((f) => interpolate(f, [0, 2], [8, 0], (x) => x * x)),
    [8, 6, 0],
  );
  assert.throws(() => interpolate(0, [0, 0], [1, 2]));
});
test("validates composition settings", () => {
  validate(config);
  for (const k in config)
    for (const n of [NaN, 0, -1, 0.1]) assert.throws(() => validate({ ...config, [k]: n }));
});

import { spring } from "../src/time.ts";
test("spring is frame-rate independent across all damping regimes", () => {
  for (const damping of [10, 20, 40]) {
    const sample = (frame, fps = 30) => spring({ frame, fps, damping, stiffness: 100 });
    assert.equal(sample(0), 0);
    assert.equal(sample(10), sample(20, 60));
    assert.ok(Math.abs(sample(300) - 1) < 1e-8);
  }
});
