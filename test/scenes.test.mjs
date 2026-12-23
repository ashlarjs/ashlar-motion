import test from "node:test";
import assert from "node:assert/strict";
import {
  interpolate,
  interpolateColors,
  layoutSeries,
  loopFrame,
  random,
} from "../src/time.ts";
import * as easing from "../src/easing.ts";

test("interpolates across several keyframes and holds at the ends", () => {
  assert.deepEqual(
    [-5, 0, 5, 10, 20, 30, 99].map((f) => interpolate(f, [0, 10, 30], [0, 100, 0])),
    [0, 0, 50, 100, 50, 0, 0],
  );
  assert.throws(() => interpolate(0, [0, 1, 1], [0, 1, 2]));
  assert.throws(() => interpolate(0, [0, 1, 2], [0, 1]));
  assert.throws(() => interpolate(0, [0], [0]));
  assert.throws(() => interpolate(NaN, [0, 1], [0, 1]));
});

test("mixes colors and stays valid when an ease overshoots", () => {
  const at = (f, ease) => interpolateColors(f, [0, 10, 20], ["red", "var(--b)", "#fff"], ease);
  assert.equal(at(0), "red");
  assert.equal(at(10), "var(--b)");
  assert.equal(at(20), "#fff");
  assert.equal(at(5), "color-mix(in oklab, var(--b) 50%, red)");
  assert.equal(at(5, () => 1.2), "var(--b)");
  assert.equal(at(5, () => -0.2), "red");
});

test("easing curves start at 0, end at 1 and match CSS", () => {
  for (const name of ["linear", "easeIn", "easeOut", "easeInOut", "easeOutBack"]) {
    assert.equal(easing[name](0), 0, name);
    assert.equal(easing[name](1), 1, name);
  }
  const ease = easing.cubicBezier(0.25, 0.1, 0.25, 1);
  assert.ok(Math.abs(ease(0.5) - 0.8024) < 1e-3);
  assert.ok(Math.abs(easing.cubicBezier(0.3, 0.3, 0.7, 0.7)(0.37) - 0.37) < 1e-9);
  assert.ok(easing.easeOutBack(0.6) > 1);
  assert.throws(() => easing.cubicBezier(-0.1, 0, 1, 1));
});

test("series places scenes back to back, minus their overlap", () => {
  assert.deepEqual(
    layoutSeries([
      { durationInFrames: 30 },
      { durationInFrames: 40, overlap: 10 },
      { durationInFrames: 20 },
    ]),
    { starts: [0, 20, 60], durationInFrames: 80 },
  );
  assert.deepEqual(layoutSeries([]), { starts: [], durationInFrames: 0 });
  assert.throws(() => layoutSeries([{ durationInFrames: 30, overlap: 1 }]));
  assert.throws(() => layoutSeries([{ durationInFrames: 5 }, { durationInFrames: 30, overlap: 6 }]));
  assert.throws(() => layoutSeries([{ durationInFrames: 1.5 }]));
});

test("loops restart on time and stop after the last repetition", () => {
  assert.deepEqual(
    [-1, 0, 9, 10, 25, 30].map((f) => loopFrame(f, 10, 3)),
    [null, 0, 9, 0, 5, null],
  );
  assert.equal(loopFrame(1005, 10), 5);
  assert.throws(() => loopFrame(0, 0));
  assert.throws(() => loopFrame(0, 10, 0));
});

test("random repeats for a seed and spreads evenly", () => {
  assert.equal(random("star-1"), random("star-1"));
  assert.notEqual(random(1), random("1"));
  const values = Array.from({ length: 4000 }, (_, i) => random(i));
  assert.ok(values.every((v) => v >= 0 && v < 1));
  assert.ok(Math.abs(values.reduce((a, b) => a + b) / 4000 - 0.5) < 0.03);
  assert.equal(new Set(values).size, 4000);
});
