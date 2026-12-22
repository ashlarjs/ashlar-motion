import lottie from "lottie-web";
import {
  Captions,
  Clip,
  CssClock,
  Image,
  Sequence,
  Series,
  Sound,
  defineVideo,
  getInputProps,
  holdFrame,
  linear,
  parseCaptions,
  push,
  startVideo,
  useCurrentFrame,
  useSeek,
} from "../../../src/index.ts";

const props = getInputProps({ mode: "count", media: "", length: 40 });
const config = { fps: 20, width: 160, height: 90, durationInFrames: props.length };

/** Shows the frame number as six black or white blocks, which survive compression. */
function Count() {
  const frame = useCurrentFrame();
  return (
    <div style={{ display: "flex", height: "90px", background: "#000" }}>
      {[0, 1, 2, 3, 4, 5].map((bit) => (
        <div style={{ width: "26px", background: (frame() >> bit) & 1 ? "#fff" : "#000" }} />
      ))}
    </div>
  );
}
const size = { display: "block", width: "160px", height: "90px" };

/** A Lottie file: a red bar that grows from 0 to 100 pixels in one second. */
const fixed = (k: unknown) => ({ a: 0, k });
const growingBar = {
  ...{ v: "5.7.0", fr: 20, ip: 0, op: 40, w: 160, h: 90, assets: [] },
  layers: [
    {
      ...{ ty: 4, ind: 1, ip: 0, op: 40, st: 0, sr: 1 },
      ks: {
        ...{ o: fixed(100), r: fixed(0), p: fixed([0, 15, 0]), a: fixed([0, 0, 0]) },
        s: {
          a: 1,
          k: [
            { t: 0, s: [0, 100, 100], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } },
            { t: 20, s: [100, 100, 100] },
          ],
        },
      },
      shapes: [
        {
          ty: "gr",
          it: [
            { ty: "rc", d: 1, p: fixed([50, 0]), s: fixed([100, 30]), r: fixed(0) },
            { ty: "fl", c: fixed([1, 0, 0, 1]), o: fixed(100), r: 1 },
            {
              ...{ ty: "tr", p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]) },
              ...{ r: fixed(0), o: fixed(100), sk: fixed(0), sa: fixed(0) },
            },
          ],
        },
      ],
    },
  ],
};

const scenes: Record<string, () => any> = {
  count: Count,
  clip: () => (
    <Sequence from={5} durationInFrames={30}>
      <Clip src={props.media} trimStart={0.25} style={size} />
    </Sequence>
  ),
  sound: () => (
    <>
      <Count />
      <Sequence from={10} durationInFrames={20}>
        <Sound src={props.media} volume={(frame) => (frame < 10 ? 1 : 0.25)} />
      </Sequence>
    </>
  ),
  image: () => <Image src={props.media} style={size} />,
  color: () => <div style={{ ...size, background: "rgb(200 40 90)" }} />,
  clear: () => <div style={{ width: "80px", height: "90px", background: "rgb(200 40 90)" }} />,
  push: () => (
    <Series
      scenes={[
        { durationInFrames: 25, render: () => <div style={{ ...size, background: "#f00" }} /> },
        {
          durationInFrames: 25,
          overlap: 10,
          transition: push({ ease: linear }),
          render: () => <div style={{ ...size, background: "#00f" }} />,
        },
      ]}
    />
  ),
  captions: () => (
    <Captions
      captions={parseCaptions("00:00.500 --> 00:01.500\nSay <00:01.000>it\n")}
      activeColor="#0f0"
      style={{ background: "#00f" }}
    />
  ),
  css: () => (
    <Sequence from={5} durationInFrames={30}>
      <CssClock>
        <style>{"@keyframes go { from { width: 0 } to { width: 100px } }"}</style>
        <div style={{ height: "30px", background: "#f00", animation: "go 1s linear" }} />
        <svg width="160" height="30" style="display:block">
          <rect height="30" fill="#00f" width="0">
            <animate attributeName="width" from="0" to="100" dur="1s" />
          </rect>
        </svg>
      </CssClock>
    </Sequence>
  ),
  seek: () => {
    let bar!: HTMLDivElement;
    useSeek(async () => {
      // Libraries that load their files first must not leave an empty frame.
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { seek: (seconds) => (bar.style.width = `${seconds * 100}px`) };
    });
    return <div ref={bar} style={{ height: "30px", background: "#f00" }} />;
  },
  lottie: () => {
    let box!: HTMLDivElement;
    useSeek(async () => {
      const animation = lottie.loadAnimation({
        container: box,
        renderer: "svg",
        autoplay: false,
        loop: false,
        animationData: growingBar,
      });
      await new Promise((resolve) => animation.addEventListener("DOMLoaded", resolve));
      return {
        seek: (seconds) => animation.goToAndStop(seconds * 1000),
        dispose: () => animation.destroy(),
      };
    });
    return <div ref={box} style={size} />;
  },
  stuck: () => {
    holdFrame("a slow chart");
    return null;
  },
  broken: () => {
    throw new Error("scene exploded");
  },
};
startVideo(defineVideo(config, scenes[props.mode]!));
