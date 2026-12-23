import { createMemo, createRoot, createSignal, flush, onCleanup, onSettled } from "solid-js";
import { render, type JSX } from "@solidjs/web";
import { currentSounds } from "./audio.ts";
import { Composition, type Scene } from "./components.tsx";
import { PlayerControls, playerKeys } from "./controls.tsx";
import { describeScenes } from "./editable.ts";
import { editorHost, openInEditor } from "./editor-stage.tsx";
import { createPlayer } from "./player.ts";
import { exposeToRenderer, isRendering, settled } from "./runtime.ts";
import { createTimeline } from "./timeline.ts";
import { layoutSeries, type VideoConfig } from "./time.ts";

export type Video = {
  config: VideoConfig;
  scene: () => JSX.Element;
  /** The scenes on the editor's timeline. */
  scenes?: readonly Scene[];
};

/** Give `scenes` instead of `durationInFrames` for a video that is as long as its scenes. */
export function defineVideo(
  config:
    | VideoConfig
    | (Omit<VideoConfig, "durationInFrames"> & { scenes: readonly Scene[] }),
  scene: () => JSX.Element,
): Video {
  if (!("scenes" in config)) return { config, scene };
  const { scenes, ...rest } = config;
  const duration = createRoot(() => createMemo(() => layoutSeries(scenes).durationInFrames));
  return {
    scenes,
    scene,
    config: {
      ...rest,
      get durationInFrames() {
        return duration();
      },
    },
  };
}

const fixed = ({ width, height }: VideoConfig) => ({
  position: "relative" as const,
  width: `${width}px`,
  height: `${height}px`,
  overflow: "hidden" as const,
});

/** Plays a video inside any Solid app, scaled to the width of its container. */
export function Player(props: {
  video: Video;
  autoplay?: boolean;
  controls?: boolean;
  /** Answer to keys anywhere on the page, not only inside the player. */
  pageKeys?: boolean;
}) {
  const { config, scene } = props.video;
  const timeline = createTimeline(config);
  const player = createPlayer(timeline);
  const keys = playerKeys(player);
  const [scale, setScale] = createSignal(1);
  let frame!: HTMLDivElement;
  onSettled(() => {
    const observer = new ResizeObserver(() => setScale(frame.clientWidth / config.width));
    observer.observe(frame);
    if (props.pageKeys) window.addEventListener("keydown", keys);
    let disposed = false;
    if (props.autoplay) document.fonts.ready.then(() => disposed || player.play());
    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener("keydown", keys);
    };
  });
  onCleanup(player.pause);
  return (
    <div onKeyDown={(event) => props.pageKeys || keys(event)}>
      <div
        ref={frame}
        style={{ overflow: "hidden", "aspect-ratio": `${config.width} / ${config.height}` }}
      >
        <div
          data-motion-stage
          style={{
            ...fixed(config),
            transform: `scale(${scale()})`,
            "transform-origin": "0 0",
          }}
        >
          <Composition config={config} frame={timeline.frame} playing={player.playing}>
            {scene()}
          </Composition>
        </div>
      </div>
      {props.controls === false ? null : <PlayerControls player={player} />}
    </div>
  );
}

/**
 * Entry point of a video page. People who open the page get a player;
 * `ashlar-motion render` gets the bare stage.
 */
export function startVideo(video: Video, element: HTMLElement = document.body) {
  const host = editorHost();
  if (host && !isRendering()) return openInEditor(video, host, element);
  if (!isRendering())
    return render(() => <Player video={video} autoplay pageKeys />, element);

  const { config, scene, scenes = [] } = video;
  const timeline = createTimeline(config);
  const stage = document.createElement("div");
  Object.assign(stage.style, fixed(config), { position: "fixed", inset: "0 auto auto 0" });
  document.body.append(stage);
  const dispose = render(
    () => (
      <Composition config={config} frame={timeline.frame}>
        {scene()}
      </Composition>
    ),
    stage,
  );
  flush();
  const show = (frame: number) => timeline.seek(frame / config.fps);
  exposeToRenderer({
    config,
    scenes: () =>
      describeScenes(scenes).map(({ name, start, durationInFrames, overlap }) => {
        return { name, start, durationInFrames, overlap };
      }),
    async seek(frame, timeout) {
      show(frame);
      await document.fonts.ready;
      await settled(timeout);
    },
    async sounds(from, to) {
      const frames = [];
      for (let frame = from; frame < to; frame++) {
        show(frame);
        await Promise.resolve();
        frames.push(currentSounds());
      }
      return frames;
    },
  });
  return () => {
    dispose();
    stage.remove();
  };
}
