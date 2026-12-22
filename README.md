# Ashlar Motion

Write frame-driven video scenes in SolidJS 2. Preview them with Vite and export MP4 with HyperFrames. This is an early source distribution for Solid projects, tested against HyperFrames 0.10.56.

## Run the example

Use Node 24, pnpm 12.7.0, Chrome and FFmpeg. The first render may download a headless browser.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm test
pnpm run dev
# In another shell
pnpm run render
```

The rendered file is `example/demo.mp4`. See [the entry point](example/main.tsx), [the scenes](example/scenes.tsx) and [the HTML stage](example/index.html). The same tasks are available via mise for setup, check, test, build, dev and render.

## Author a scene

```tsx
import { useCurrentFrame, interpolate, spring, useVideoConfig } from "@ashlarjs/motion"

function Dot() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return <circle cx={interpolate(frame(), [0, 60], [50, 590])}
                 cy="180" r={40 * spring({ frame: frame(), fps })} />
}
```

- Link this checkout as a local dependency. Compile the TypeScript and TSX sources with the Solid 2 Vite plugin and deduplicate solid-js and @solidjs/web. No registry release is required.
- Create one timeline per stage with `createTimeline({width, height, fps, durationInFrames})`. Use positive integer values. Spread the returned object on `Composition`. Keep dimensions, FPS and duration in the HTML metadata in sync. HTML duration is measured in seconds.
- `Sequence` uses an inclusive start frame and exclusive end. Its children read a local frame accessor starting at zero. Nest sequences to offset groups.
- `timeline.seek(seconds)` rounds to the nearest frame, clamps to the clip and flushes Solid updates. Derive every visual from that frame. Renderers may visit frames out of order.
- After mounting, use `preview(timeline)` in development or `connect(stage, timeline)` inside HyperFrames. Both return cleanup functions. Pass a second argument to preview or a third to connect to wait for a custom asset readiness promise. By default both wait for document fonts.
- Set `data-no-timeline` on the stage. HyperFrames drives the registered frame source directly. Keep the preview branch behind a compile-time flag so wall-clock code stays out of production renders.

The runtime handles a single HTML stage per composition. Audio mixing, encoding and file management belong to the host. The frame adapter depends on HyperFrames' runtime and should be re-tested on upgrades.

## Build with scenes

`Series` plays scenes back to back. `overlap` starts a scene before the previous one ends, which leaves room for a transition. `layoutSeries` returns the total length, so the timeline can follow the scenes:

```tsx
const scenes: Scene[] = [
  { durationInFrames: 76, render: () => <Title /> },
  { durationInFrames: 90, overlap: 18, render: () => <Chart /> },
]
const timeline = createTimeline({
  fps: 30, width: 1280, height: 720,
  durationInFrames: layoutSeries(scenes).durationInFrames,
})
// Inside the Composition
<Series scenes={scenes} />
```

Later scenes paint over earlier ones. An overlap cannot be longer than either scene it joins.

- `Loop` restarts its children's clock every `durationInFrames`. Set `times` to stop after a number of repetitions.
- `Freeze` holds its children on one `frame`.
- `useDuration()` returns an accessor for the length of the nearest `Sequence`, `Series` scene or `Loop`. Use it to time exits.

## Animate values

- `interpolate(frame(), [0, 20, 60], [0, 1, 0], easeOut)` takes two or more keyframes. The ease applies to each segment, and the value holds before the first and after the last.
- `interpolateColors` does the same for CSS colors, including custom properties. It returns a `color-mix()` value.
- The eases are `linear`, `easeIn`, `easeOut`, `easeInOut` and `easeOutBack`. `cubicBezier(x1, y1, x2, y2)` makes your own, with the same curve as CSS.
- `random(seed)` returns the same number from 0 up to 1 for a seed every time. `Math.random()` would change between frames.

## Scrub the preview

```tsx
const player = createPlayer(timeline)
render(() => <PreviewControls player={player} />, document.getElementById("controls")!)
player.play()
```

Mount the controls outside the stage and only in development. Space plays or pauses, the arrow keys step one frame, Shift with an arrow steps ten, and Home and End jump to either end.
