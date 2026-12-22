import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  Loop,
  Sequence,
  easeIn,
  easeInOut,
  easeOut,
  easeOutBack,
  interpolate,
  interpolateColors,
  push,
  random,
  spring,
  useCurrentFrame,
  useDuration,
  useVideoConfig,
  wipe,
  type Scene,
} from "../src/index.ts";

const ink = "#f4f1ea";
const muted = "#8d8a94";
const ground = "#0b0c0f";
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

function Word(props: { text: string; x: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rise = () => spring({ frame: frame(), fps, damping: 16 });
  return (
    <text
      x={props.x}
      y={380 + (1 - rise()) * 70}
      opacity={interpolate(frame(), [0, 8], [0, 1])}
      fill={ink}
      font-size="104"
      font-weight="650"
      letter-spacing="-4"
      font-family={sans}
    >
      {props.text}
    </text>
  );
}

function Title() {
  const frame = useCurrentFrame();
  const duration = useDuration();
  const words = [
    { text: "Video,", x: 150 },
    { text: "frame", x: 449 },
    { text: "by frame.", x: 732 },
  ];
  return (
    <Drawing background={ground}>
      <g opacity={interpolate(frame(), [duration() - 14, duration() - 1], [1, 0], easeIn)}>
        <For each={words}>
          {(word, i) => (
            <Sequence from={6 + i() * 7} durationInFrames={duration()}>
              <Word {...word} />
            </Sequence>
          )}
        </For>
        <rect
          x="154"
          y="430"
          height="6"
          rx="3"
          width={interpolate(frame(), [28, 56], [0, 972], easeOut)}
          fill={interpolateColors(frame(), [28, 48, 68], [warm, violet, warm])}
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

function Curves() {
  const frame = useCurrentFrame();
  return (
    <Drawing background={"#17151f"}>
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
                r="22"
                fill={i() % 2 ? violet : warm}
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

function Pulse() {
  const frame = useCurrentFrame();
  const duration = useDuration();
  const progress = () => interpolate(frame(), [0, duration() - 1], [0, 1], easeOut);
  return (
    <circle
      cx="640"
      cy="330"
      r={60 + progress() * 150}
      fill="none"
      stroke={warm}
      stroke-width="4"
      opacity={1 - progress()}
    />
  );
}

function Closing() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <Drawing background={ground}>
      <For each={dots}>
        {(dot) => (
          <circle
            cx={dot.x}
            cy={dot.y}
            r={dot.r * spring({ frame: frame() - 16 - dot.delay, fps })}
            fill={violet}
            opacity="0.45"
          />
        )}
      </For>
      <Sequence from={18} durationInFrames={72}>
        <Loop durationInFrames={24}>
          <Pulse />
        </Loop>
        <circle cx="640" cy="330" r="60" fill={warm} />
        <text
          x="640"
          y="600"
          text-anchor="middle"
          fill={muted}
          font-size="30"
          font-family="ui-monospace, monospace"
        >
          @ashlarjs/motion
        </text>
      </Sequence>
    </Drawing>
  );
}

export const scenes: Scene[] = [
  { durationInFrames: 76, render: () => <Title /> },
  { durationInFrames: 90, overlap: 18, transition: wipe(), render: () => <Curves /> },
  {
    durationInFrames: 80,
    overlap: 18,
    transition: push({ from: "bottom" }),
    render: () => <Closing />,
  },
];
