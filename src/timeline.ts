import { createSignal, flush, untrack } from "solid-js";
import { frameAt, validate, type VideoConfig } from "./time.ts";

export function createTimeline(config: VideoConfig) {
  untrack(() => validate(config));
  const [frame, setFrame] = createSignal(0);
  function seek(seconds: number) {
    setFrame(untrack(() => frameAt(seconds, config)));
    flush();
  }
  return { frame, config, seek };
}
