import { createContext, useContext, Show, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { localFrame, type VideoConfig } from "./time.ts";

const Clock = createContext<Accessor<number>>();
const Config = createContext<VideoConfig>();
export const useCurrentFrame = () => useContext(Clock);
export const useVideoConfig = () => useContext(Config);
export function Composition(props: {
  frame: Accessor<number>;
  config: VideoConfig;
  children: JSX.Element;
}) {
  return (
    <Config value={props.config}>
      <Clock value={props.frame}>{props.children}</Clock>
    </Config>
  );
}
export function Sequence(props: { from: number; durationInFrames: number; children: JSX.Element }) {
  const parent = useCurrentFrame();
  const frame = () => localFrame(parent(), props.from, props.durationInFrames);
  return (
    <Show when={frame() !== null}>
      <Clock value={() => frame() ?? 0}>{props.children}</Clock>
    </Show>
  );
}
