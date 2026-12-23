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
  strip(strip: EditorStrip): void;
};
export type EditorStage = {
  config(): VideoConfig;
  scenes(): SceneInfo[];
  edits(): Edits;
  apply(edits: Edits): void;
  seek(frame: number): void;
  toggle(): void;
  pause(): void;
};
/** `from` and `to` are the part to draw, in pixels: a long video has too many frames for all. */
export type StripSize = { height: number; pixelsPerFrame: number; from: number; to: number };
export type EditorStrip = {
  apply(edits: Edits): void;
  resize(size: StripSize): void;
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
  return window.name === "strip" ? openStrip(video, host, element) : openStage(video, host, element);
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
  const link = host.stage({
    config: () => untrack(() => ({ ...config })),
    scenes: () => describeScenes(scenes),
    edits: () => editsOf(scenes),
    apply: (edits) => applyEdits(scenes, edits),
    seek: (frame) => player.seekFrame(frame),
    toggle: player.toggle,
    pause: player.pause,
  });
  return render(() => {
    createEffect(timeline.frame, (frame) => link.frame(frame));
    createEffect(player.playing, (playing) => link.playing(playing));
    return (
      <div style={size(config)}>
        <Composition config={config} frame={timeline.frame} playing={player.playing}>
          {scene()}
        </Composition>
      </div>
    );
  }, element);
}

/** The film strip: the video itself, drawn small at many frames, so it follows every edit. */
function openStrip({ config, scene, scenes = [] }: Video, host: EditorHost, element: HTMLElement) {
  const [strip, setStrip] = createSignal<StripSize>({
    ...{ height: 0, pixelsPerFrame: 0, from: 0, to: 0 },
  });
  const scale = () => strip().height / config.height;
  // Whole pixels, so no gap shows between two pictures.
  const tile = () => Math.round(config.width * scale());
  const tiles = () => {
    const width = Math.min(strip().to, config.durationInFrames * strip().pixelsPerFrame);
    if (!(tile() > 0) || width <= 0) return [];
    const first = Math.floor(Math.max(0, strip().from) / tile());
    return Array.from({ length: Math.ceil(width / tile()) - first }, (_, i) => first + i);
  };
  let latest = 0;
  const dispose = render(
    () => (
      <For each={tiles()}>
        {(i) => (
          <div
            style={{
              position: "absolute",
              left: `${i * tile()}px`,
              top: "0",
              width: `${tile()}px`,
              height: `${strip().height}px`,
              overflow: "hidden",
            }}
          >
            <div
              style={{ ...size(config), transform: `scale(${scale()})`, "transform-origin": "0 0" }}
            >
              <Composition
                config={config}
                frame={() =>
                  Math.min(
                    config.durationInFrames - 1,
                    Math.floor(((i + 0.5) * tile()) / strip().pixelsPerFrame),
                  )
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
  host.strip({
    apply: (edits) => applyEdits(scenes, edits),
    resize(next) {
      setStrip(next);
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
