---
name: ashlar-motion
description: Make and change videos with Ashlar Motion (@ashlarjs/motion), a Solid 2 library that renders MP4, WebM, ProRes, GIF and PNG with Node and Chrome. Use when a project depends on @ashlarjs/motion, or when someone asks for a video, motion graphic, animated explainer, title sequence or captions made with it. It is not Remotion and not React, so read this before writing a scene.
---

# Ashlar Motion

A video is a page. Each scene is a Solid component, and every visual is worked out from the current frame.

## Work in this order

1. Start with `npx @ashlarjs/motion new my-video` (`--size tall` or `square` for other shapes), or open the project you were given. Install its packages.
2. Decide the scenes first: what each one says, and how long it needs. People read about 3 words a second, so a line of 9 words needs 3 seconds after it has appeared.
3. Write the scenes in `scenes.tsx`.
4. Run the project's `check` script. It checks the types, then the video, and writes `renders/check.png` with three moments of every scene. Fix every error. Fix each warning, or have a reason not to.
5. Look at `renders/check.png`. The check cannot tell whether a scene looks good. For one moment at full size: `ashlar-motion render . renders/frame.png --frame 45`.
6. Render: `ashlar-motion render . renders/video.mp4`.

`ashlar-motion check . --json` prints the result for a program. Commands take the source folder; there is no need to build first.

## Two rules that break videos

**1. Read `frame()` where it is used.** `useCurrentFrame()` returns a function. A component's body runs once, so a value read there never changes again. This differs from React.

```tsx
function Bar() {
  const frame = useCurrentFrame()
  // Wrong: read once, so the bar never moves.
  // const width = interpolate(frame(), [0, 30], [0, 400])

  // Right: a function that the JSX calls.
  const width = () => interpolate(frame(), [0, 30], [0, 400])
  return <div style={{ width: `${width()}px`, height: "20px", background: "#fff" }} />
}
```

For the same reason, do not destructure props. Write `props.color`.

**2. The same frame must always look the same.** Frames are drawn on several pages at once and out of order. Do not use `Math.random()`, `Date`, timers, state that builds up from frame to frame, or CSS transitions. Use `random("seed")`. For CSS keyframes, wrap the elements in `CssClock`.

## A scene file

```tsx
import { editable, interpolate, useCurrentFrame, wipe } from "@ashlarjs/motion"
import edits from "./edits.json"

function Title(props: { words: string; color: string }) {
  const frame = useCurrentFrame()
  return (
    <div
      style={{
        position: "absolute",
        inset: "0",
        display: "grid",
        "place-items": "center",
        background: "#1d3fae",
        color: props.color,
        "font-size": "160px",
        opacity: interpolate(frame(), [0, 10], [0, 1]),
      }}
    >
      {props.words}
    </div>
  )
}

export const scenes = editable(edits, {
  title: {
    durationInFrames: 75,
    settings: { words: "Hello", color: "#ffffff" },
    render: (settings) => <Title {...settings} />,
  },
  ending: {
    durationInFrames: 75,
    overlap: 15,
    transition: wipe(),
    settings: { words: "Goodbye", color: "#ffce3a" },
    render: (settings) => <Title {...settings} />,
  },
})
```

```tsx
// main.tsx
startVideo(
  defineVideo({ fps: 30, width: 1920, height: 1080, scenes }, () => <Series scenes={scenes} />),
)
```

- Style names are CSS names with quotes: `"font-size"`, not `fontSize`. Sizes need a unit.
- Inside a scene, frame 0 is the scene's own start. `useDuration()` returns a function with its length; use it to time an exit.
- `overlap` is the number of frames shared with the scene before. A transition needs one. Transitions: `fade`, `slide`, `push`, `wipe`, `zoom`. The first scene has none.
- Put what a person may want to change in `settings`: text, numbers as `{ value: 80, min: 20, max: 200 }`, colors as `"#rrggbb"`, switches, and choices as `{ value: "left", options: ["left", "center"] }`.
- `edits.json` holds the person's changes from the visual editor, and they win over the defaults in the code. Do not reset it. When a change in the code has no effect, look there.

## Tools for a scene

| Need | Use |
| --- | --- |
| Move a value between keyframes | `interpolate(frame(), [0, 20, 60], [0, 1, 0], easeOut)` |
| Move between colors | `interpolateColors(frame(), [0, 30], ["#000", "#fff"])` |
| Natural movement from 0 to 1 | `spring({ frame: frame(), fps, damping: 18 })`, with `fps` from `useVideoConfig()` |
| Eases | `linear`, `easeIn`, `easeOut`, `easeInOut`, `easeOutBack`, `cubicBezier(x1, y1, x2, y2)` |
| Start something later in a scene | `<Sequence from={20} durationInFrames={60}>`; its frame starts at 0 |
| Repeat | `<Loop durationInFrames={30}>` |
| Hold one frame | `<Freeze frame={12}>` |
| Picture, video, sound | `<Image src="photo.jpg" />`, `<Clip src="screen.mp4" trimStart={2} muted />`, `<Sound src="music.mp3" volume={(frame) => 0.5} />`. Files go in `public/` |
| Captions | `<Captions captions={parseCaptions(file)} />`, with `import file from "./captions.vtt?raw"` |
| Other animation libraries | `useSeek`, for anything that can jump to a time, such as GSAP or Lottie |
| Wait for your own data | `const release = holdFrame("map")`, then `release()` |
| A list | `<For each={items}>{(item, i) => ...}</For>`; `i` is a function |

The package's README explains each of them.

## Coming from Remotion

| Remotion | Here |
| --- | --- |
| `const frame = useCurrentFrame()` is a number | It is a function: `frame()` |
| `interpolate(f, a, b, { easing, extrapolateRight })` | `interpolate(f, a, b, ease)`; it always holds at both ends |
| `<AbsoluteFill>` | A `div` with `position: "absolute"` and `inset: "0"` |
| `<Composition>` and `registerRoot` | `defineVideo` and `startVideo` |
| `<TransitionSeries>` | `Series` with `overlap` and `transition` on a scene |
| `<Img>`, `<OffthreadVideo>`, `<Audio>`, `staticFile("a.png")` | `<Image>`, `<Clip>`, `<Sound>`, `"a.png"` |
| `delayRender` and `continueRender` | `holdFrame` |
| `remotion still` | `ashlar-motion render . frame.png --frame 45` |

## Make it look good

- One idea in each scene, and one thing that is clearly the largest.
- In a 1080p video, body text starts at about 40 px and titles at 120 px. Phones show the video small.
- Keep about 5% of the width free at each side.
- Give the video two or three colors and use them in every scene. Avoid a dark page with one glowing accent and gradients on everything; it looks machine-made.
- Entrances take 10 to 20 frames at 30 frames a second, with `easeOut` or a spring. Exits are shorter. Start related things 3 to 6 frames apart.
- After text arrives, let it rest. A scene that never stops moving cannot be read.
- Move things for a reason: to show order, cause or a change of size.
