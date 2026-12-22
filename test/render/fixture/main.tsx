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
  stuck: () => {
    holdFrame("a slow chart");
    return null;
  },
  broken: () => {
    throw new Error("scene exploded");
  },
};
startVideo(defineVideo(config, scenes[props.mode]!));
