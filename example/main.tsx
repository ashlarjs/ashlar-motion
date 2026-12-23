import { Captions, Series, Sound, defineVideo, interpolate, layoutSeries, parseCaptions, startVideo } from "../src/index.ts";
import captions from "./captions.vtt?raw";
import { scenes } from "./scenes.tsx";

startVideo(
  defineVideo(
    {
      fps: 30,
      width: 1280,
      height: 720,
      durationInFrames: layoutSeries(scenes).durationInFrames,
    },
    () => (
      <>
        <Sound src="score.wav" volume={(frame) => interpolate(frame, [180, 209], [1, 0])} />
        <Series scenes={scenes} />
        <Captions captions={parseCaptions(captions)} />
      </>
    ),
  ),
);
