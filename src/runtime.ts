import type { VideoConfig } from "./time.ts";
import type { SoundCue } from "./audio.ts";

/** What the renderer puts on the page before any script runs. */
type RenderRequest = { props?: Record<string, unknown> };
/** What the page gives the renderer. */
export type RenderHook = {
  config: VideoConfig;
  /** The scenes given to `defineVideo`, for `ashlar-motion check`. */
  scenes(): { name: string; start: number; durationInFrames: number; overlap: number }[];
  /** Show a frame and wait for its images, clips and other held work. */
  seek(frame: number, timeout: number): Promise<void>;
  /** List the sounds in every frame of the range, without waiting for pictures. */
  sounds(from: number, to: number): Promise<SoundCue[][]>;
};
type MotionWindow = Window & {
  __ashlarMotionRender?: RenderRequest;
  __ashlarMotion?: RenderHook;
};

const request = () => (window as MotionWindow).__ashlarMotionRender;
export const isRendering = () => request() !== undefined;
export function exposeToRenderer(hook: RenderHook) {
  (window as MotionWindow).__ashlarMotion = hook;
}

/** Values passed with `--props`, over the defaults given here. */
export function getInputProps<T extends Record<string, unknown>>(defaults: T): T {
  return { ...defaults, ...request()?.props };
}

const held = new Map<symbol, string>();
let failure: unknown;
let wake: (() => void) | undefined;

/** Keep the current frame from being captured until the returned function is called. */
export function holdFrame(label: string) {
  const key = Symbol(label);
  held.set(key, label);
  return () => {
    if (held.delete(key) && held.size === 0) wake?.();
  };
}

/** Stop the render with an error. The preview only logs it. */
export function failFrame(error: unknown) {
  if (!isRendering()) return console.error(error);
  failure ??= error;
  wake?.();
}

/** Resolves once nothing holds the frame. */
export async function settled(timeout: number) {
  // Work that finishes can start more work, so look again after each wait.
  await Promise.resolve();
  const deadline = performance.now() + timeout;
  while (held.size > 0 && failure === undefined) {
    const left = deadline - performance.now();
    if (left <= 0) throw new Error(`Timed out waiting for ${[...held.values()].join(", ")}`);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, left);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    wake = undefined;
    await Promise.resolve();
  }
  if (failure !== undefined) throw failure;
}
