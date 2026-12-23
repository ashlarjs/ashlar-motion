import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  Sequence,
  easeOut,
  editable,
  interpolate,
  push,
  spring,
  useCurrentFrame,
  useDuration,
  useVideoConfig,
  wipe,
} from "@ashlarjs/motion";
import edits from "./edits.json";

/** One percent of the short side, so scenes fit a wide, tall or square video. */
function useUnit() {
  const { width, height } = useVideoConfig();
  return (amount: number) => `${(Math.min(width, height) / 100) * amount}px`;
}

function Page(props: { background: string; color: string; children: JSX.Element }) {
  const unit = useUnit();
  return (
    <div
      style={{
        ...{ position: "absolute", inset: "0", "box-sizing": "border-box", padding: unit(9) },
        ...{ display: "flex", "flex-direction": "column", "justify-content": "center" },
        ...{ background: props.background, color: props.color },
        "font-family": "system-ui, sans-serif",
      }}
    >
      {props.children}
    </div>
  );
}

function Word(props: { text: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const unit = useUnit();
  const rise = () => spring({ frame: frame(), fps, damping: 18 });
  return (
    <span
      style={{
        display: "inline-block",
        opacity: interpolate(frame(), [0, 6], [0, 1]),
        transform: `translateY(${unit((1 - rise()) * 8)})`,
      }}
    >
      {props.text}
    </span>
  );
}

function Title(props: { words: string; color: string; background: string }) {
  const unit = useUnit();
  const duration = useDuration();
  return (
    <Page background={props.background} color={props.color}>
      <div
        style={{
          ...{ display: "flex", "flex-wrap": "wrap", gap: `0 ${unit(3.5)}` },
          ...{ "font-size": unit(15), "font-weight": "700", "line-height": "1.05" },
          "letter-spacing": "-0.04em",
        }}
      >
        <For each={props.words.split(/\s+/)}>
          {(word, i) => (
            <Sequence from={4 + i() * 5} durationInFrames={duration()}>
              <Word text={word} />
            </Sequence>
          )}
        </For>
      </div>
    </Page>
  );
}

const days = [
  { name: "Mon", value: 18 },
  { name: "Tue", value: 26 },
  { name: "Wed", value: 23 },
  { name: "Thu", value: 41 },
  { name: "Fri", value: 57 },
];

function Chart(props: { heading: string; bar: string; color: string; background: string }) {
  const frame = useCurrentFrame();
  const unit = useUnit();
  const most = Math.max(...days.map(({ value }) => value));
  return (
    <Page background={props.background} color={props.color}>
      <div style={{ "font-size": unit(7), "font-weight": "700", "letter-spacing": "-0.03em" }}>
        {props.heading}
      </div>
      <div style={{ display: "flex", "align-items": "flex-end", gap: unit(3), height: unit(60) }}>
        <For each={days}>
          {(day, i) => {
            const grown = () => interpolate(frame(), [20 + i() * 5, 45 + i() * 5], [0, 1], easeOut);
            return (
              <div style={{ flex: "1", "font-size": unit(4), "font-weight": "600" }}>
                <div style={{ opacity: grown() }}>{Math.round(day.value * grown())}</div>
                <div
                  style={{
                    ...{ margin: `${unit(1)} 0`, "border-radius": unit(1), background: props.bar },
                    height: unit((day.value / most) * 40 * grown()),
                  }}
                />
                {day.name}
              </div>
            );
          }}
        </For>
      </div>
    </Page>
  );
}

/** Everything in `settings` can be changed in the visual editor. */
export const scenes = editable(edits, {
  title: {
    durationInFrames: 75,
    settings: { words: "Your first video", color: "#16130a", background: "#ffce3a" },
    render: (settings) => <Title {...settings} />,
  },
  chart: {
    durationInFrames: 120,
    overlap: 15,
    transition: push(),
    settings: {
      heading: "New sign-ups this week",
      bar: "#ffce3a",
      color: "#ffffff",
      background: "#1d3fae",
    },
    render: (settings) => <Chart {...settings} />,
  },
  ending: {
    durationInFrames: 75,
    overlap: 15,
    transition: wipe({ from: "bottom" }),
    settings: { words: "Now make it yours", color: "#ffffff", background: "#d9432f" },
    render: (settings) => <Title {...settings} />,
  },
});
