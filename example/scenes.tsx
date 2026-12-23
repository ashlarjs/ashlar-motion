import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  Loop,
  Sequence,
  easeIn,
  easeInOut,
  easeOut,
  easeOutBack,
  editable,
  interpolate,
  interpolateColors,
  push,
  random,
  spring,
  useCurrentFrame,
  useDuration,
  useVideoConfig,
  wipe,
} from "../src/index.ts";
import edits from "./edits.json";

const ink = "#f4f1ea";
const muted = "#8d8a94";
const warm = "#ff8a4c";
const violet = "#8f7bff";
const sans = "system-ui, sans-serif";

/** A full-frame drawing on a plain background. */
function Drawing(props: { background: string; children: JSX.Element }) {
  const { width, height } = useVideoConfig();
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: "block", width: "100%", height: "100%", background: props.background }}
    >
      {props.children}
    </svg>
  );
}

function Word(props: { text: string; x: number; rise: number; color: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rise = () => spring({ frame: frame(), fps, damping: 16 });
  return (
    <text
      x={props.x}
      y={380 + (1 - rise()) * props.rise}
      opacity={interpolate(frame(), [0, 8], [0, 1])}
      fill={props.color}
      font-size="104"
      font-weight="650"
      letter-spacing="-4"
      font-family={sans}
    >
      {props.text}
    </text>
  );
}

type TitleSettings = { words: string; rise: number; line: string; color: string; background: string };

function Title(props: TitleSettings) {
  const frame = useCurrentFrame();
  const duration = useDuration();
  const words = () => {
    const pen = new OffscreenCanvas(1, 1).getContext("2d")!;
    pen.font = `650 104px ${sans}`;
    pen.letterSpacing = "-4px";
    let x = 150;
    return props.words.split(/\s+/).map((text) => {
      const word = { text, x };
      x += pen.measureText(`${text} `).width;
      return word;
    });
  };
  return (
    <Drawing background={props.background}>
      <g opacity={interpolate(frame(), [duration() - 14, duration() - 1], [1, 0], easeIn)}>
        <For each={words()}>
          {(word, i) => (
            <Sequence from={6 + i() * 7} durationInFrames={duration()}>
              <Word {...word} rise={props.rise} color={props.color} />
            </Sequence>
          )}
        </For>
        <rect
          x="154"
          y="430"
          height="6"
          rx="3"
          width={interpolate(frame(), [28, 56], [0, 972], easeOut)}
          fill={interpolateColors(frame(), [28, 48, 68], [props.line, violet, props.line])}
        />
      </g>
    </Drawing>
  );
}

const curves = [
  { name: "easeIn", ease: easeIn },
  { name: "easeOut", ease: easeOut },
  { name: "easeInOut", ease: easeInOut },
  { name: "easeOutBack", ease: easeOutBack },
];

function Curves(props: { first: string; second: string; dot: number; background: string }) {
  const frame = useCurrentFrame();
  return (
    <Drawing background={props.background}>
      <Sequence from={14} durationInFrames={76}>
        <For each={curves}>
          {(curve, i) => (
            <g transform={`translate(0 ${165 + i() * 130})`}>
              <text x="150" y="10" fill={ink} font-size="30" font-family={sans}>
                {curve.name}
              </text>
              <rect x="430" y="-2" width="640" height="4" rx="2" fill={ink} opacity="0.12" />
              <circle
                cx={interpolate(frame(), [26, 52, 60, 84], [430, 1070, 1070, 430], curve.ease)}
                r={props.dot}
                fill={i() % 2 ? props.second : props.first}
              />
            </g>
          )}
        </For>
      </Sequence>
    </Drawing>
  );
}

const dots = Array.from({ length: 90 }, (_, i) => ({
  x: random(`x${i}`) * 1280,
  y: random(`y${i}`) * 720,
  r: 2 + random(`r${i}`) * 5,
  delay: Math.floor(random(`d${i}`) * 24),
}));

function Pulse(props: { color: string }) {
  const frame = useCurrentFrame();
  const duration = useDuration();
  const progress = () => interpolate(frame(), [0, duration() - 1], [0, 1], easeOut);
  return (
    <circle
      cx="640"
      cy="330"
      r={60 + progress() * 150}
      fill="none"
      stroke={props.color}
      stroke-width="4"
      opacity={1 - progress()}
    />
  );
}

function Closing(props: { text: string; accent: string; dots: string; showDots: boolean; background: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <Drawing background={props.background}>
      <For each={props.showDots ? dots : []}>
        {(dot) => (
          <circle
            cx={dot.x}
            cy={dot.y}
            r={dot.r * spring({ frame: frame() - 16 - dot.delay, fps })}
            fill={props.dots}
            opacity="0.45"
          />
        )}
      </For>
      <Sequence from={18} durationInFrames={72}>
        <Loop durationInFrames={24}>
          <Pulse color={props.accent} />
        </Loop>
        <circle cx="640" cy="330" r="60" fill={props.accent} />
        <text
          x="640"
          y="600"
          text-anchor="middle"
          fill={muted}
          font-size="30"
          font-family="ui-monospace, monospace"
        >
          {props.text}
        </text>
      </Sequence>
    </Drawing>
  );
}

export const scenes = editable(edits, {
  title: {
    durationInFrames: 76,
    settings: {
      words: "Video, frame by frame.",
      rise: { value: 70, min: 0, max: 200 },
      color: ink,
      line: warm,
      background: "#0b0c0f",
    },
    render: (settings) => <Title {...settings} />,
  },
  curves: {
    durationInFrames: 90,
    overlap: 18,
    transition: wipe(),
    settings: {
      first: { value: warm, label: "First dot color" },
      second: { value: violet, label: "Second dot color" },
      dot: { value: 22, min: 6, max: 60, label: "Dot size" },
      background: "#17151f",
    },
    render: (settings) => <Curves {...settings} />,
  },
  closing: {
    durationInFrames: 80,
    overlap: 18,
    transition: push({ from: "bottom" }),
    settings: {
      text: "@ashlarjs/motion",
      accent: warm,
      showDots: true,
      dots: { value: violet, label: "Dot color" },
      background: "#0b0c0f",
    },
    render: (settings) => <Closing {...settings} />,
  },
});
