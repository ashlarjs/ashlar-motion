import { createEffect, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useCurrentFrame, useVideoConfig } from "./components.tsx";
import { failFrame, holdFrame } from "./runtime.ts";

export type Seekable = {
  /** Show one moment, in seconds. It must also work when time goes backwards. */
  seek: (seconds: number) => unknown;
  dispose?: () => unknown;
};

/**
 * Drive an animation library from the current frame. `setup` runs once, after the
 * elements exist. When it returns a promise, the frame waits for it.
 */
export function useSeek(setup: () => Seekable | Promise<Seekable>) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let ready: Promise<void> | undefined;
  let animation: Seekable | undefined;
  let time = 0,
    disposed = false;
  async function start() {
    const release = holdFrame("an animation");
    try {
      const created = setup();
      animation = created instanceof Promise ? await created : created;
      if (disposed) animation.dispose?.();
      else animation.seek(time);
    } catch (error) {
      failFrame(error);
    } finally {
      release();
    }
  }
  createEffect(
    () => frame() / fps,
    (seconds) => {
      time = seconds;
      if (!ready) ready = start();
      else animation?.seek(seconds);
    },
  );
  onCleanup(() => {
    disposed = true;
    animation?.dispose?.();
  });
}

/**
 * Runs the CSS, Web Animations and SVG animations inside it on the video's clock.
 * They start when the nearest Sequence, scene or Loop does.
 */
export function CssClock(props: { children: JSX.Element }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const known = new Set<Animation>();
  let root!: HTMLDivElement;
  const mine = (element: Element | null | undefined) =>
    element?.closest("[data-motion-css]") === root;
  createEffect(
    () => (frame() / fps) * 1000,
    (time) => {
      // The browser stops listing an animation after its end, but time can go back.
      for (const animation of root.getAnimations({ subtree: true })) known.add(animation);
      for (const animation of known) {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        if (!target?.isConnected) known.delete(animation);
        else if (mine(target)) {
          animation.pause();
          animation.currentTime = time;
        }
      }
      for (const svg of root.querySelectorAll("svg")) {
        if (svg.ownerSVGElement || !mine(svg)) continue;
        svg.pauseAnimations();
        svg.setCurrentTime(time / 1000);
      }
    },
  );
  return (
    <div data-motion-css ref={root} style={{ display: "contents" }}>
      {props.children}
    </div>
  );
}
