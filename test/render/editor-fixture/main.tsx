import { Captions, Series, Sound, defineVideo, editable, startVideo, wipe } from "../../../src/index.ts";
import edits from "./edits.json";

const box = (color: string) => (
  <div style={{ position: "absolute", inset: "0", background: color }} />
);
const scenes = editable(edits, {
  opening: {
    durationInFrames: 20,
    settings: { color: "#ff0000", words: "Hello", size: { value: 20, min: 10, max: 60 } },
    render: (settings) => (
      <>
        {box(settings.color)}
        <p style={{ position: "absolute", "font-size": `${settings.size}px` }}>{settings.words}</p>
      </>
    ),
  },
  ending: {
    durationInFrames: 20,
    overlap: 5,
    transition: wipe(),
    settings: { color: "#0000ff" },
    render: (settings) => box(settings.color),
  },
});
startVideo(
  defineVideo({ fps: 10, width: 320, height: 180, scenes }, () => (
    <>
      <Series scenes={scenes} />
      <Sound src="tone.wav" />
      <Captions captions={[{ text: "Hi", start: 0.5, end: 1 }]} />
    </>
  )),
);
