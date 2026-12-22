import { createSignal, flush } from "solid-js";
import { frameAt, validate, type VideoConfig } from "./time.ts";
import { createPlayer } from "./player.ts";
export * from "./time.ts";
export * from "./easing.ts";
export * from "./player.ts";
export * from "./controls.tsx";
export * from "./components.tsx";
type Host = {
  registerFrameSource(source: {
    element: HTMLElement;
    ready: Promise<unknown>;
    render: (seconds: number) => void;
  }): () => void;
};

export function createTimeline(config: VideoConfig) {
  validate(config);
  const [frame, setFrame] = createSignal(0);
  function seek(seconds: number) {
    setFrame(frameAt(seconds, config));
    flush();
  }
  return { frame, config, seek };
}

/** Register the mounted stage as a seekable HyperFrames source. */
export function connect(
  element: HTMLElement,
  timeline: ReturnType<typeof createTimeline>,
  ready: Promise<unknown> = document.fonts.ready,
) {
  const host = (window as Window & { __hyperframes?: Host }).__hyperframes;
  if (!host?.registerFrameSource) throw new Error("HyperFrames runtime required");
  return host.registerFrameSource({ element, ready, render: timeline.seek });
}

/** Play on a loop in the browser. For a scrub bar, use createPlayer with PreviewControls. */
export function preview(
  timeline: ReturnType<typeof createTimeline>,
  ready: Promise<unknown> = document.fonts.ready,
) {
  const player = createPlayer(timeline);
  let disposed = false;
  ready.then(() => {
    if (!disposed) player.play();
  });
  return () => {
    disposed = true;
    player.pause();
  };
}
