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

The rendered file is `example/demo.mp4`. See [the entry point](example/main.tsx) and [the HTML stage](example/index.html). The same tasks are available via mise for setup, check, test, build, dev and render.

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
