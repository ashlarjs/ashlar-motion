import { createSignal, flush } from "solid-js";
import { frameAt, validate, type VideoConfig } from "./time.ts";

export function createTimeline(config: VideoConfig) {
  validate(config);
  const [frame, setFrame] = createSignal(0);
  function seek(seconds: number) {
    setFrame(frameAt(seconds, config));
    flush();
  }
  return { frame, config, seek };
}
