import { render } from "@solidjs/web";
import {
  Composition,
  PreviewControls,
  Series,
  connect,
  createPlayer,
  createTimeline,
  layoutSeries,
} from "../src/index.ts";
import { scenes } from "./scenes.tsx";

const stage = document.getElementById("stage")!;
const clock = createTimeline({
  fps: 30,
  width: 1280,
  height: 720,
  durationInFrames: layoutSeries(scenes).durationInFrames,
});

render(
  () => (
    <Composition {...clock}>
      <svg width="1280" height="720" style="display:block">
        <Series scenes={scenes} />
      </svg>
    </Composition>
  ),
  stage,
);

if (import.meta.env.DEV) {
  const player = createPlayer(clock);
  render(() => <PreviewControls player={player} />, document.getElementById("controls")!);
  document.fonts.ready.then(player.play);
} else connect(stage, clock);
