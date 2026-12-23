import { linear, type Ease } from "./easing.ts";

export type VideoConfig = { fps: number; durationInFrames: number; width: number; height: number };
export function validate(config: VideoConfig) {
  for (const key of ["fps", "durationInFrames", "width", "height"] as const) {
    if (!Number.isSafeInteger(config[key]) || config[key] <= 0) throw new RangeError(key);
  }
}
export function frameAt(seconds: number, config: VideoConfig) {
  if (!Number.isFinite(seconds)) throw new RangeError("seconds");
  return Math.max(0, Math.min(config.durationInFrames - 1, Math.round(seconds * config.fps)));
}
/**
 * Map a value through two or more keyframes. Input stops must increase; the
 * result holds at the first and last output. `ease` applies to each segment.
 */
export function interpolate(
  value: number,
  input: readonly number[],
  output: readonly number[],
  ease: Ease = linear,
) {
  const { index, progress } = segment(value, input, output.length);
  const from = output[index]!;
  return from + (output[index + 1]! - from) * ease(progress);
}

/** Like `interpolate`, for any CSS colors, including custom properties. Mixes in OKLab. */
export function interpolateColors(
  value: number,
  input: readonly number[],
  colors: readonly string[],
  ease: Ease = linear,
) {
  const { index, progress } = segment(value, input, colors.length);
  // color-mix() rejects percentages outside 0-100, which overshooting eases produce.
  const amount = Math.min(1, Math.max(0, ease(progress)));
  if (amount === 0) return colors[index]!;
  if (amount === 1) return colors[index + 1]!;
  return `color-mix(in oklab, ${colors[index + 1]} ${+(amount * 100).toFixed(4)}%, ${colors[index]})`;
}

function segment(value: number, input: readonly number[], outputs: number) {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite value");
  if (input.length < 2 || input.length !== outputs)
    throw new RangeError("Expected matching input and output ranges with at least two stops");
  for (let i = 1; i < input.length; i++)
    if (!(input[i]! > input[i - 1]!)) throw new RangeError("Expected increasing input range");
  let index = 0;
  while (index < input.length - 2 && value >= input[index + 1]!) index++;
  const start = input[index]!;
  const progress = Math.min(1, Math.max(0, (value - start) / (input[index + 1]! - start)));
  return { index, progress };
}

export type SceneTiming = {
  durationInFrames: number;
  /** Frames this scene shares with the end of the previous one. */
  overlap?: number;
};

/** Start frame of each back-to-back scene, and the length of the whole series. */
export function layoutSeries(scenes: readonly SceneTiming[]) {
  const starts: number[] = [];
  let end = 0;
  scenes.forEach(({ durationInFrames, overlap = 0 }, i) => {
    positiveInteger(durationInFrames, "durationInFrames");
    const limit = i === 0 ? 0 : Math.min(durationInFrames, scenes[i - 1]!.durationInFrames);
    if (!Number.isSafeInteger(overlap) || overlap < 0 || overlap > limit)
      throw new RangeError("overlap");
    starts.push(end - overlap);
    end += durationInFrames - overlap;
  });
  return { starts, durationInFrames: end };
}

/** Frame within the current repetition, or null outside the loop. */
export function loopFrame(frame: number, duration: number, times = Infinity) {
  positiveInteger(duration, "durationInFrames");
  if (times !== Infinity) positiveInteger(times, "times");
  return frame >= 0 && frame < duration * times ? frame % duration : null;
}

function positiveInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(name);
}

/** Repeatable number in [0, 1) for a seed. Use it in place of Math.random(). */
export function random(seed: number | string) {
  let h = 2166136261;
  for (const char of `${typeof seed}:${seed}`) h = Math.imul(h ^ char.codePointAt(0)!, 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function localFrame(frame: number, from: number, duration: number) {
  return frame >= from && frame < from + duration ? frame - from : null;
}

/** Damped unit-step response with zero initial velocity. */
export function spring({
  frame,
  fps,
  damping = 18,
  stiffness = 120,
  mass = 1,
}: {
  frame: number;
  fps: number;
  damping?: number;
  stiffness?: number;
  mass?: number;
}) {
  if (
    !Number.isFinite(frame) ||
    ![fps, damping, stiffness, mass].every((v) => Number.isFinite(v) && v > 0)
  )
    throw new RangeError("Invalid spring parameters");
  if (frame <= 0) return 0;
  const t = Math.max(0, frame) / fps,
    a = damping / (2 * mass),
    b = stiffness / mass - a * a;
  if (Math.abs(b) < 1e-8) return 1 - Math.exp(-a * t) * (1 + a * t);
  if (b > 0) {
    const w = Math.sqrt(b);
    return 1 - Math.exp(-a * t) * (Math.cos(w * t) + (a / w) * Math.sin(w * t));
  }
  const w = Math.sqrt(-b);
  return 1 - ((a + w) * Math.exp((-a + w) * t) - (a - w) * Math.exp((-a - w) * t)) / (2 * w);
}
