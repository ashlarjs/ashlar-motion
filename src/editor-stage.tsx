import { createEffect, createSignal, flush, For, untrack } from "solid-js";
import { render } from "@solidjs/web";
import { Composition, type Tracks } from "./components.tsx";
import { applyEdits, describeScenes, editsOf, type Edits, type SceneInfo } from "./editable.ts";
import type { SoundCue } from "./audio.ts";
import type { Caption } from "./captions.ts";
import { createPlayer } from "./player.ts";
import { createTimeline } from "./timeline.ts";
import type { VideoConfig } from "./time.ts";
import type { Video } from "./video.tsx";

/** How the video page, in a frame of the editor, talks to the editor around it. */
export type EditorHost = {
  stage(stage: EditorStage): { frame(frame: number): void; playing(playing: boolean): void };
  pictures(name: string, pictures: EditorPictures): void;
};
export type EditorStage = {
  config(): VideoConfig;
  scenes(): SceneInfo[];
  edits(): Edits;
  apply(edits: Edits): void;
  seek(frame: number): void;
  toggle(): void;
  pause(): void;
  setLoop(loop: boolean): void;
  setVolume(volume: number): void;
};
/** One frame of the video at a place in the page, cut off at `width`. */
export type Picture = {
  id: string;
  frame: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Move there instead of jumping. */
  glide?: boolean;
};
export type EditorPictures = {
  apply(edits: Edits): void;
  draw(pictures: Picture[]): void;
  /** Sounds and captions in every frame, or null when a newer call replaced this one. */
  tracks(): Promise<{ sounds: SoundCue[][]; captions: TimedCaption[] } | null>;
};
/** A caption with its times in composition frames. */
export type TimedCaption = { text: string; from: number; to: number };

export function editorHost(): EditorHost | undefined {
  if (window.parent === window) return;
  try {
    return (window.parent as Window & { __ashlarMotionEditor?: EditorHost }).__ashlarMotionEditor;
  } catch {
    return; // Another site embeds this page.
  }
}

export function openInEditor(video: Video, host: EditorHost, element: HTMLElement) {
  document.documentElement.style.overflow = "hidden";
  return window.name === "stage"
    ? openStage(video, host, element)
    : openPictures(video, host, element);
}

const size = ({ width, height }: VideoConfig) => ({
  position: "relative" as const,
  width: `${width}px`,
  height: `${height}px`,
  overflow: "hidden" as const,
});

function openStage({ config, scene, scenes = [] }: Video, host: EditorHost, element: HTMLElement) {
  const timeline = createTimeline(config);
  const player = createPlayer(timeline);
  const [volume, setVolume] = createSignal(1);
  const link = host.stage({
    config: () => untrack(() => ({ ...config })),
    scenes: () => describeScenes(scenes),
    edits: () => editsOf(scenes),
    apply: (edits) => applyEdits(scenes, edits),
    seek: (frame) => player.seekFrame(frame),
    toggle: player.toggle,
    pause: player.pause,
    setLoop: player.setLoop,
    setVolume: (value) => void setVolume(value),
  });
  return render(() => {
    createEffect(timeline.frame, (frame) => link.frame(frame));
    createEffect(player.playing, (playing) => link.playing(playing));
    return (
      <div style={size(config)}>
        <Composition
          config={config}
          frame={timeline.frame}
          playing={player.playing}
          volume={volume}
        >
          {scene()}
        </Composition>
      </div>
    );
  }, element);
}

/** Small live pictures of the video, so film strips and thumbnails follow every edit. */
function openPictures(
  { config, scene, scenes = [] }: Video,
  host: EditorHost,
  element: HTMLElement,
) {
  const [pictures, setPictures] = createSignal<Picture[]>([]);
  // Only the pictures should cover the editor below this page.
  for (const part of [document.documentElement, document.body]) {
    part.style.setProperty("background", "transparent", "important");
    part.style.colorScheme = "dark";
  }
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let latest = 0;
  const dispose = render(
    () => (
      <For each={pictures()} keyed={(picture) => picture.id}>
        {(picture) => (
          <div
            data-picture
            style={{
              position: "absolute",
              left: "0",
              top: "0",
              transform: `translate(${picture().x}px, ${picture().y}px)`,
              transition: picture().glide && !still.matches
                ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                : undefined,
              width: `${picture().width}px`,
              height: `${picture().height}px`,
              overflow: "hidden",
              // The one being dragged goes over the others.
              "z-index": picture().glide === false ? "1" : undefined,
            }}
          >
            <div
              style={{
                ...size(config),
                transform: `scale(${picture().height / config.height})`,
                "transform-origin": "0 0",
              }}
            >
              <Composition
                config={config}
                frame={() =>
                  Math.max(0, Math.min(config.durationInFrames - 1, Math.floor(picture().frame)))
                }
              >
                {scene()}
              </Composition>
            </div>
          </div>
        )}
      </For>
    ),
    element,
  );

  async function tracks() {
    const call = ++latest;
    const found: Tracks = { sounds: new Set(), captions: new Set() };
    const timeline = createTimeline(config);
    const hidden = document.createElement("div");
    hidden.hidden = true;
    element.append(hidden);
    const stop = render(
      () => (
        <Composition config={config} frame={timeline.frame} tracks={found}>
          {scene()}
        </Composition>
      ),
      hidden,
    );
    try {
      flush();
      const sounds: SoundCue[][] = [];
      const captions = new Map<string, TimedCaption>();
      const { fps, durationInFrames } = untrack(() => ({ ...config }));
      for (let frame = 0; frame < durationInFrames; frame++) {
        timeline.seek(frame / fps);
        untrack(() => {
          sounds.push([...found.sounds].map((read) => read()).filter((cue) => cue !== null));
          for (const read of found.captions) {
            const { anchor, caption } = read() ?? {};
            if (!caption) continue;
            const timed = timing(caption, anchor!, fps, durationInFrames);
            captions.set(JSON.stringify(timed), timed);
          }
        });
        // Let the editor stay responsive while a long video is read.
        if (frame % 60 === 59) await new Promise((resolve) => setTimeout(resolve));
        if (call !== latest) return null;
      }
      return { sounds, captions: [...captions.values()] };
    } finally {
      stop();
      hidden.remove();
    }
  }
  host.pictures(window.name, {
    apply: (edits) => applyEdits(scenes, edits),
    draw(next) {
      setPictures(next);
      flush();
    },
    tracks,
  });
  return dispose;
}

const timing = (caption: Caption, anchor: number, fps: number, end: number): TimedCaption => ({
  text: caption.text,
  from: Math.max(0, anchor + caption.start * fps),
  to: Math.min(end, anchor + caption.end * fps),
});
