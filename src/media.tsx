import { createEffect, omit, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import { registerSound } from "./audio.ts";
import { useCurrentFrame, useFrozen, useRoot, useVideoConfig } from "./components.tsx";
import { failFrame, holdFrame, isRendering } from "./runtime.ts";

const absolute = (src: string) => new URL(src, document.baseURI).href;

export type SoundProps = {
  src: string;
  /** From 0 up. Pass a function of the local frame to fade. */
  volume?: number | ((frame: number) => number);
  /** Seconds to skip at the start of the file. */
  trimStart?: number;
  playbackRate?: number;
};

function useSound(props: SoundProps & { muted?: boolean }, optional: boolean) {
  const frame = useCurrentFrame();
  const root = useRoot();
  const frozen = useFrozen();
  const { fps } = useVideoConfig();
  const cue = () => {
    if (props.muted || frozen) return null;
    const { volume = 1, trimStart = 0, playbackRate = 1 } = props;
    const level = typeof volume === "function" ? volume(frame()) : volume;
    return {
      src: absolute(props.src),
      anchor: root.frame() - frame(),
      trimStart,
      playbackRate,
      volume: Math.max(0, level),
      ...(optional && { optional }),
    };
  };
  if (isRendering()) {
    onCleanup(registerSound(cue));
    return;
  }
  const { tracks } = root;
  if (tracks) {
    tracks.sounds.add(cue);
    onCleanup(() => tracks.sounds.delete(cue));
    return;
  }

  const audio = new Audio();
  audio.preload = "auto";
  onCleanup(() => audio.pause());
  createEffect(
    () => ({ cue: cue(), playing: root.playing(), local: frame(), master: root.volume() }),
    ({ cue, playing, local, master }) => {
      if (!cue || !playing) return void audio.pause();
      if (audio.src !== cue.src) audio.src = cue.src;
      audio.volume = Math.min(1, cue.volume * master);
      audio.playbackRate = cue.playbackRate;
      const time = cue.trimStart + (local / fps) * cue.playbackRate;
      if (audio.duration <= time) return void audio.pause();
      if (Math.abs(audio.currentTime - time) > 0.15) audio.currentTime = time;
      // Browsers refuse sound until the person interacts; the next frame tries again.
      if (audio.paused) audio.play().catch(() => {});
    },
  );
}

/** Plays a sound file from the start of the nearest Sequence, Series scene or Loop. */
export function Sound(props: SoundProps) {
  useSound(props, false);
  return null;
}

/** An `<img>` that is always loaded before its frame is captured. */
export function Image(props: JSX.ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  let image!: HTMLImageElement;
  createEffect(
    () => props.src,
    (src) => {
      const release = holdFrame(`image ${src}`);
      image.src = src;
      image.decode().then(release, () => {
        // Changing src aborts the previous decode, which is not a failure.
        if (image.getAttribute("src") === src) failFrame(new Error(`Could not load image ${src}`));
        release();
      });
      return release;
    },
  );
  return <img {...omit(props, "src", "ref")} ref={image} />;
}

async function openClip(src: string) {
  const { ALL_FORMATS, CanvasSink, Input, UrlSource } = await import("mediabunny");
  const track = await new Input({
    source: new UrlSource(src),
    formats: ALL_FORMATS,
  }).getPrimaryVideoTrack();
  if (!track) throw new Error("it has no video track");
  return new CanvasSink(track, { alpha: true, poolSize: 2 });
}

export type ClipProps = SoundProps & {
  muted?: boolean;
  class?: string;
  style?: JSX.CSSProperties | string;
};

/** A video file that shows the exact picture for each frame, with its sound. */
export function Clip(props: ClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let canvas!: HTMLCanvasElement;
  let wanted: { src: string; time: number } | undefined;
  let busy = false,
    disposed = false;
  let opened: { src: string; sink: ReturnType<typeof openClip> } | undefined;
  useSound(props, true);
  if (useRoot().tracks) return null;

  // Draws the newest request only, so a slow preview skips frames and never falls behind.
  async function draw() {
    busy = true;
    const release = holdFrame(`clip ${props.src}`);
    try {
      while (wanted && !disposed) {
        const { src, time } = wanted;
        wanted = undefined;
        if (opened?.src !== src) opened = { src, sink: openClip(src) };
        const picture = await (await opened.sink).getCanvas(time);
        if (!picture || disposed) continue;
        const { width, height } = picture.canvas;
        if (canvas.width !== width || canvas.height !== height)
          Object.assign(canvas, { width, height });
        const context = canvas.getContext("2d")!;
        context.clearRect(0, 0, width, height);
        context.drawImage(picture.canvas, 0, 0);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : error;
      if (!disposed) failFrame(new Error(`Could not play clip ${props.src}: ${reason}`));
    } finally {
      busy = false;
      release();
    }
  }
  createEffect(
    () => ({
      src: absolute(props.src),
      time: (props.trimStart ?? 0) + (frame() / fps) * (props.playbackRate ?? 1),
    }),
    (request) => {
      wanted = request;
      if (!busy) void draw();
    },
  );
  onCleanup(() => {
    disposed = true;
  });
  return <canvas ref={canvas} class={props.class} style={props.style} />;
}
