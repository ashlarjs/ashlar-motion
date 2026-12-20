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
export function interpolate(
  value: number,
  [start, end]: readonly [number, number],
  [from, to]: readonly [number, number],
  ease: (t: number) => number = (t) => t,
) {
  if (!(end > start)) throw new RangeError("Expected increasing input range");
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return from + (to - from) * ease(t);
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
