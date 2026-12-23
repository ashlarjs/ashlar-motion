import { createSignal, flush, type Accessor } from "solid-js";
import type { VideoConfig } from "./time.ts";

type Timeline = { frame: Accessor<number>; config: VideoConfig; seek: (seconds: number) => void };

/** Wall-clock playback in a browser. It starts paused, and loops unless told not to. */
export function createPlayer(timeline: Timeline) {
  const { config } = timeline;
  const { fps } = config;
  const [playing, setPlaying] = createSignal(false);
  let loop = true;
  let running = false,
    id = 0,
    origin = 0;

  /** Restart the wall clock so that the current frame is showing now. */
  function anchor() {
    origin = performance.now() - (timeline.frame() / fps) * 1000;
  }
  function tick(now: number) {
    // Floor, not seek()'s rounding: each frame stays up for its full interval.
    const elapsed = Math.floor((Math.max(0, now - origin) / 1000) * fps + 1e-6);
    if (!loop && elapsed >= config.durationInFrames) {
      timeline.seek((config.durationInFrames - 1) / fps);
      return setRunning(false);
    }
    timeline.seek((elapsed % config.durationInFrames) / fps);
    id = requestAnimationFrame(tick);
  }
  function setRunning(next: boolean) {
    if (next === running) return;
    running = next;
    if (next) {
      // Playing from the last frame starts again.
      if (!loop && timeline.frame() >= config.durationInFrames - 1) timeline.seek(0);
      anchor();
      id = requestAnimationFrame(tick);
    } else cancelAnimationFrame(id);
    setPlaying(next);
    flush();
  }
  function seekFrame(frame: number) {
    timeline.seek(frame / fps);
    anchor();
  }
  return {
    timeline,
    playing,
    setLoop: (value: boolean) => void (loop = value),
    play: () => setRunning(true),
    pause: () => setRunning(false),
    toggle: () => setRunning(!running),
    seekFrame,
    /** Pause and move by a number of frames, stopping at either end. */
    step(frames: number) {
      setRunning(false);
      seekFrame(timeline.frame() + frames);
    },
  };
}

export type Player = ReturnType<typeof createPlayer>;
