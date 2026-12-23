export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;

/** The CSS `cubic-bezier()` curve. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  if (![x1, y1, x2, y2].every(Number.isFinite) || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1)
    throw new RangeError("Invalid cubic-bezier control points");
  const at = (a: number, b: number, u: number) =>
    3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // x(u) never decreases for control points in [0, 1], so bisection always converges.
    let low = 0,
      high = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (at(x1, x2, mid) < t) low = mid;
      else high = mid;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

/** Leaves slowly. For exits. */
export const easeIn = cubicBezier(0.55, 0, 1, 0.45);
/** Arrives gently. For entrances. */
export const easeOut = cubicBezier(0.16, 1, 0.3, 1);
/** Slow at both ends. For moves that start and finish on screen. */
export const easeInOut = cubicBezier(0.65, 0, 0.35, 1);
/** Passes the target slightly, then settles. */
export const easeOutBack = cubicBezier(0.34, 1.56, 0.64, 1);
