import type { JSX } from "@solidjs/web";
import {
  Sequence,
  Series,
  defineVideo,
  editable,
  fade,
  getInputProps,
  interpolate,
  startVideo,
  useCurrentFrame,
} from "../../../src/index.ts";

const text = (style: JSX.CSSProperties, children: JSX.Element) => (
  <p style={{ position: "absolute", margin: "0", "font-size": "40px", "white-space": "nowrap", ...style }}>
    {children}
  </p>
);
/** Something that moves, so that a scene has only its own mistake. */
function Dot() {
  const frame = useCurrentFrame();
  return (
    <i
      style={{
        ...{ position: "absolute", bottom: "20px", width: "20px", height: "20px", background: "#fff" },
        left: `${20 + frame()}px`,
      }}
    />
  );
}
const page = (children: JSX.Element) => (
  <div style={{ position: "absolute", inset: "0", background: "#103050", color: "#fff" }}>
    {children}
    <Dot />
  </div>
);
function Ticker() {
  const frame = useCurrentFrame();
  return (
    <div style={{ transform: `translateX(${interpolate(frame(), [0, 149], [0, -900])}px)` }}>
      {text(
        { top: "240px" },
        "A long line of news that runs across the whole picture and leaves on the other side of it",
      )}
    </div>
  );
}
function Typed() {
  const frame = useCurrentFrame();
  const typed = () => "Typed out one letter at a time".slice(0, frame() + 1);
  return text({ top: "100px", left: "20px" }, <>{typed()}</>);
}
function Enters() {
  const frame = useCurrentFrame();
  return (
    <div style={{ transform: `translateX(${interpolate(frame(), [0, 20], [-600, 0])}px)` }}>
      {text({ top: "170px", left: "20px" }, "Slides in")}
    </div>
  );
}

function Settles() {
  const frame = useCurrentFrame();
  return (
    <div style={{ opacity: interpolate(frame(), [0, 8], [0, 1]), color: "#fff" }}>
      {text({ left: "20px", top: "50px" }, "Settles")}
    </div>
  );
}

const scene = (render: () => JSX.Element) => ({ durationInFrames: 60, settings: {}, render });
const scenes = editable({}, {
  // Nothing here is a mistake.
  good: { ...scene(() => page(<><Ticker /><Typed /><Enters /></>)), durationInFrames: 150 },
  cut: {
    ...scene(() => page(text({ left: "400px", top: "50px" }, "This runs out of the picture"))),
    overlap: 10,
    transition: fade(),
  },
  tiny: scene(() => page(text({ left: "20px", top: "50px", "font-size": "6px" }, "Small print"))),
  pale: scene(() => page(text({ left: "20px", top: "50px", color: "#2a4a6a" }, "Barely there"))),
  covered: scene(() =>
    page(<>{text({ left: "20px", top: "50px" }, "First line")}{text({ left: "40px", top: "60px" }, "Second line")}</>),
  ),
  brief: scene(() =>
    page(
      <>
        {text({ left: "20px", top: "50px" }, "Stays")}
        <Sequence from={10} durationInFrames={12}>
          {text({ left: "20px", top: "150px", "font-size": "24px" }, "Nobody reads nine words in so short a time")}
        </Sequence>
      </>,
    ),
  ),
  empty: scene(() => <div style={{ position: "absolute", inset: "0", background: "#222" }} />),
  // Only its entrance moves, which is no mistake.
  settles: scene(() => <Settles />),
  still: scene(() => text({ left: "20px", top: "50px", color: "#fff" }, "Never moves")),
  shaky: scene(() => page(text({ left: `${20 + Math.random() * 300}px`, top: "50px" }, "Moves"))),
});
function Broken() {
  const frame = useCurrentFrame();
  return <p>{frame() > 30 ? (undefined as unknown as { name: string }).name : "Fine"}</p>;
}

startVideo(
  getInputProps({ broken: false }).broken
    ? defineVideo({ fps: 30, width: 640, height: 360, durationInFrames: 60 }, () => <Broken />)
    : defineVideo({ fps: 30, width: 640, height: 360, scenes }, () => <div style={{ position: "absolute", inset: "0", background: "#111" }}><Series scenes={scenes} /></div>),
);
