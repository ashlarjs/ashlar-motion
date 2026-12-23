import { createContext, createMemo, useContext, For, Show, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SoundCue } from "./audio.ts";
import type { Caption } from "./captions.ts";
import type { Transition } from "./transitions.ts";
import { layoutSeries, localFrame, loopFrame, type SceneTiming, type VideoConfig } from "./time.ts";

const Clock = createContext<Accessor<number>>();
const Config = createContext<VideoConfig>();
const Duration = createContext<Accessor<number>>();
/** Filled by sounds and captions when the editor reads a video instead of showing it. */
export type Tracks = {
  sounds: Set<() => SoundCue | null>;
  captions: Set<() => { anchor: number; caption: Caption } | null>;
};
type Root = { frame: Accessor<number>; playing: Accessor<boolean>; volume: Accessor<number>; tracks?: Tracks };
const Root = createContext<Root>();
const Frozen = createContext(false);
/** Composition-wide clock state, for media that must follow it. */
export const useRoot = () => useContext(Root);
export const useFrozen = () => useContext(Frozen);
export const useCurrentFrame = () => useContext(Clock);
export const useVideoConfig = () => useContext(Config);
/** Length in frames of the nearest Sequence, Series scene or Loop, or of the whole composition. */
export const useDuration = () => useContext(Duration);

export function Composition(props: {
  frame: Accessor<number>;
  config: VideoConfig;
  /** Whether a player is running. Sounds stay silent without it. */
  playing?: Accessor<boolean>;
  /** Turns all sounds down in a player. It does not change a render. */
  volume?: Accessor<number>;
  tracks?: Tracks;
  children: JSX.Element;
}) {
  return (
    <Root
      value={{
        frame: () => props.frame(),
        playing: () => props.playing?.() ?? false,
        volume: () => props.volume?.() ?? 1,
        tracks: props.tracks,
      }}
    >
      <Config value={props.config}>
        <Duration value={() => props.config.durationInFrames}>
          <Clock value={props.frame}>{props.children}</Clock>
        </Duration>
      </Config>
    </Root>
  );
}

/** Mounts its children while `frame` is a number, and gives them that frame as their clock. */
function Span(props: {
  frame: Accessor<number | null>;
  duration: Accessor<number>;
  children: JSX.Element;
}) {
  return (
    <Show when={props.frame() !== null}>
      <Duration value={props.duration}>
        <Clock value={() => props.frame() ?? 0}>{props.children}</Clock>
      </Duration>
    </Show>
  );
}

export function Sequence(props: { from: number; durationInFrames: number; children: JSX.Element }) {
  const parent = useCurrentFrame();
  return (
    <Span
      frame={() => localFrame(parent(), props.from, props.durationInFrames)}
      duration={() => props.durationInFrames}
    >
      {props.children}
    </Span>
  );
}

export type Scene = SceneTiming & {
  render: () => JSX.Element;
  /** How this scene takes over from the previous one, during their `overlap`. */
  transition?: Transition;
};

/** Plays scenes one after another. Later scenes paint over earlier ones while they overlap. */
export function Series(props: { scenes: readonly Scene[] }) {
  const parent = useCurrentFrame();
  const starts = createMemo(() => {
    props.scenes.forEach(({ transition, overlap = 0, durationInFrames }, i) => {
      if (transition && !overlap) throw new RangeError("A transition needs an overlap");
      const next = props.scenes[i + 1];
      if (transition && next?.transition && overlap + (next.overlap ?? 0) > durationInFrames)
        throw new RangeError("A scene is too short for the transitions at both ends");
    });
    return layoutSeries(props.scenes).starts;
  });
  return (
    <For each={[...props.scenes]}>
      {(scene, index) => {
        const start = () => starts()[index()] ?? 0;
        const next = () => props.scenes[index() + 1];
        const style = () => {
          const at = parent() - start();
          const enter = scene.transition?.enter;
          if (enter && at < scene.overlap!) return enter(at / scene.overlap!);
          const exit = next()?.transition?.exit;
          const left = at - (scene.durationInFrames - (next()?.overlap ?? 0));
          return exit && left >= 0 ? exit(left / next()!.overlap!) : {};
        };
        return (
          <Span
            frame={() => localFrame(parent(), start(), scene.durationInFrames)}
            duration={() => scene.durationInFrames}
          >
            <Show
              when={scene.transition || next()?.transition}
              fallback={scene.render()}
            >
              <div style={{ position: "absolute", inset: "0", ...style() }}>{scene.render()}</div>
            </Show>
          </Span>
        );
      }}
    </For>
  );
}

/** Restarts its children's clock every `durationInFrames`, forever unless `times` is set. */
export function Loop(props: { durationInFrames: number; times?: number; children: JSX.Element }) {
  const parent = useCurrentFrame();
  return (
    <Span
      frame={() => loopFrame(parent(), props.durationInFrames, props.times)}
      duration={() => props.durationInFrames}
    >
      {props.children}
    </Span>
  );
}

/** Holds its children on one frame. Sounds inside it do not play. */
export function Freeze(props: { frame: number; children: JSX.Element }) {
  return (
    <Frozen value={true}>
      <Clock value={() => props.frame}>{props.children}</Clock>
    </Frozen>
  );
}
