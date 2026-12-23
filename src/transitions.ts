import { easeInOut, linear, type Ease } from "./easing.ts";

type Style = Record<string, string>;
/** Styles for the scene coming in and the one going out, as progress runs from 0 to 1. */
export type Transition = {
  /** The built-in transition this is, for the editor. */
  type?: TransitionType;
  from?: Side;
  enter?: (progress: number) => Style;
  exit?: (progress: number) => Style;
};
export type TransitionType = "fade" | "slide" | "push" | "wipe" | "zoom";
export type Side = "left" | "right" | "top" | "bottom";
type Options = { from?: Side; ease?: Ease };

const percent = (value: number) => `${+(value * 100).toFixed(4)}%`;
/** Move by a share of the frame, away from the center and towards `side`. */
function shift(side: Side, amount: number): Style {
  const signed = percent(side === "left" || side === "top" ? -amount : amount);
  const across = side === "left" || side === "right";
  return { transform: across ? `translate(${signed}, 0)` : `translate(0, ${signed})` };
}
const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" } as const;

/** The new scene fades in over the old one. */
export function fade({ ease = linear }: { ease?: Ease } = {}): Transition {
  return { type: "fade", enter: (p) => ({ opacity: String(Math.min(1, Math.max(0, ease(p)))) }) };
}
/** The new scene slides over the old one. */
export function slide({ from = "right", ease = easeInOut }: Options = {}): Transition {
  return { type: "slide", from, enter: (p) => shift(from, 1 - ease(p)) };
}
/** The new scene pushes the old one out. */
export function push({ from = "right", ease = easeInOut }: Options = {}): Transition {
  return {
    type: "push",
    from,
    enter: (p) => shift(from, 1 - ease(p)),
    exit: (p) => shift(opposite[from], ease(p)),
  };
}
/** An edge moves across the frame and reveals the new scene. */
export function wipe({ from = "right", ease = easeInOut }: Options = {}): Transition {
  return {
    type: "wipe",
    from,
    enter(p) {
      const hidden = percent(Math.min(1, Math.max(0, 1 - ease(p))));
      const inset = (["top", "right", "bottom", "left"] as const).map((side) =>
        side === opposite[from] ? hidden : "0%",
      );
      return { "clip-path": `inset(${inset.join(" ")})` };
    },
  };
}
/** The old scene grows and fades while the new one settles into place. */
export function zoom({ ease = easeInOut }: { ease?: Ease } = {}): Transition {
  return {
    type: "zoom",
    enter: (p) => ({
      opacity: String(Math.min(1, Math.max(0, ease(p)))),
      transform: `scale(${0.85 + 0.15 * ease(p)})`,
    }),
    exit: (p) => ({ transform: `scale(${1 + 0.2 * ease(p)})` }),
  };
}

const builtIn = { fade, slide, push, wipe, zoom };
/** Make a transition from saved data, or nothing for a name that does not exist. */
export function transitionOf(choice: { type: string; from?: string }): Transition | undefined {
  if (!Object.hasOwn(builtIn, choice.type)) return;
  const from = Object.hasOwn(opposite, choice.from ?? "") ? (choice.from as Side) : undefined;
  return builtIn[choice.type as TransitionType]({ from });
}
