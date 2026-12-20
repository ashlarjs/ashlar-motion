import { render } from "@solidjs/web";
import {
  Composition,
  Sequence,
  createTimeline,
  connect,
  preview,
  interpolate,
  useCurrentFrame,
} from "../src/index.ts";
const stage = document.getElementById("stage")!;
const clock = createTimeline({ fps: 30, width: 640, height: 360, durationInFrames: 60 });
function Ball() {
  const frame = useCurrentFrame();
  return <circle cx={interpolate(frame(), [0, 29], [70, 570])} cy="180" r="48" fill="#84f5bd" />;
}
render(
  () => (
    <Composition {...clock}>
      <svg width="640" height="360" style="background:#14273f">
        <Sequence from={0} durationInFrames={30}>
          <Ball />
        </Sequence>
        <Sequence from={30} durationInFrames={30}>
          <g transform="translate(640 0) scale(-1 1)">
            <Ball />
          </g>
        </Sequence>
      </svg>
    </Composition>
  ),
  stage,
);
if (import.meta.env.DEV) preview(clock);
else connect(stage, clock);
