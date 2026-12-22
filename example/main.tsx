import { Series, Sound, defineVideo, interpolate, layoutSeries, startVideo } from "../src/index.ts";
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
        <svg width="1280" height="720" style="display:block">
          <Series scenes={scenes} />
        </svg>
      </>
    ),
  ),
);
