import { createContext, useContext, For, Show, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { layoutSeries, localFrame, loopFrame, type SceneTiming, type VideoConfig } from "./time.ts";

const Clock = createContext<Accessor<number>>();
const Config = createContext<VideoConfig>();
const Duration = createContext<Accessor<number>>();
type Root = { frame: Accessor<number>; playing: Accessor<boolean> };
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
  children: JSX.Element;
}) {
  return (
    <Root value={{ frame: () => props.frame(), playing: () => props.playing?.() ?? false }}>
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

export type Scene = SceneTiming & { render: () => JSX.Element };

/** Plays scenes one after another. Later scenes paint over earlier ones while they overlap. */
export function Series(props: { scenes: readonly Scene[] }) {
  const parent = useCurrentFrame();
  const starts = () => layoutSeries(props.scenes).starts;
  return (
    <For each={props.scenes}>
      {(scene, index) => (
        <Span
          frame={() => localFrame(parent(), starts()[index()] ?? 0, scene.durationInFrames)}
          duration={() => scene.durationInFrames}
        >
          {scene.render()}
        </Span>
      )}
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
