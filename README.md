# Ashlar Motion

Make videos with SolidJS 2. Write scenes as components, play them in the browser, and render MP4, WebM, ProRes, GIF or PNG with one command. The renderer needs Node and Chrome. It does not need FFmpeg.

This is an early version. It has been tested on macOS with Chrome 159, and on Debian 12 with Chromium 156.

## Run the example

Use Node 24, pnpm 12.7.0 and Google Chrome.

```sh
pnpm install --frozen-lockfile
pnpm run dev      # Play and scrub it in the browser
pnpm run render   # Write example/demo.mp4
```

See [the entry point](example/main.tsx) and [the scenes](example/scenes.tsx). `pnpm run check`, `pnpm test` and `pnpm run test:render` check the types, the timing code and real renders. Set `ASHLAR_MOTION_FFMPEG` to the path of an FFmpeg to also check ProRes pictures with a second decoder. `pnpm run test:package` installs the packed package in a new project. The same tasks are available via mise.

## Make a video

```sh
npx @ashlarjs/motion new my-video   # Add --size tall or square for other shapes
```

This creates a project with three scenes to change. Its scripts are `edit`, `check` and `render`. To add the library to a project of your own:

```sh
pnpm add @ashlarjs/motion solid-js @solidjs/web
pnpm add -D vite @solidjs/vite-plugin
```

```tsx
import { defineVideo, interpolate, startVideo, useCurrentFrame } from "@ashlarjs/motion"

function Dot() {
  const frame = useCurrentFrame()
  return (
    <svg width="640" height="360">
      <circle cx={interpolate(frame(), [0, 59], [50, 590])} cy="180" r="40" />
    </svg>
  )
}

startVideo(
  defineVideo({ fps: 30, width: 640, height: 360, durationInFrames: 60 }, () => <Dot />),
)
```

Load that file from an `index.html` and build it with the Solid 2 Vite plugin. The built page is a player for anyone who opens it, and the renderer uses the same page. Set `base: "./"` in the Vite config so that it works from any folder.

Load your own web fonts when the video must look the same on every computer. System fonts such as `system-ui` differ.

Work out every visual from the current frame. Several pages capture frames at the same time and out of order, so timers, CSS transitions and `Math.random()` give wrong results. For CSS animations and libraries such as GSAP, see [Use other animations](#use-other-animations).

## Check

```sh
ashlar-motion check path/to/video --sheet check.png
```

This goes through the whole video and lists what is wrong, with the scene, the frames and the text:

- Errors: text that is cut off, frames that fail, and frames that look different each time they are drawn.
- Warnings: text that is too small, hard to tell from its background, covered by other text or gone too soon, and scenes that are empty or never move.

The sheet is one picture with three moments of every scene. With `--json` the result is JSON. The command ends with code 1 when it finds an error, so it also works in automatic tests. From Node, import `check` from `@ashlarjs/motion/renderer`.

## Work with an AI tool

The package includes [a skill](skills/ashlar-motion/SKILL.md) that teaches an AI tool this library. A project made with `new` has an `AGENTS.md` that points to it, which Claude Code, Codex and Cursor read. The skill tells the tool to run the check after each change, and to look at the pictures.

## Render

A video folder can hold source code or a built page.

```sh
ashlar-motion render dist video.mp4
ashlar-motion render dist video.webm --transparent
ashlar-motion render dist master.mov        # ProRes 422 HQ, or 4444 with --transparent
ashlar-motion render dist loop.gif --every 2 --scale 0.5
ashlar-motion render dist cover.png --frame 45 --scale 2
ashlar-motion render dist frames            # A folder of PNG files
ashlar-motion render dist ada.mp4 --props '{"name":"Ada"}'
```

Read props in the video with `getInputProps({ name: "World" })`. They can also set the size and length. Run `ashlar-motion --help` for every option.

From Node, `import { render } from "@ashlarjs/motion/renderer"` takes the same options and reports progress.

MP4 uses H.264, which Google Chrome can encode but some Chromium builds cannot. Its sound is AAC, or Opus where the browser has no AAC encoder, as in Chromium on Debian. Some players do not play Opus in an MP4. WebM uses VP9. ProRes and GIF have their own encoders here, so they work in any Chrome. A GIF plays at most 50 frames a second and has no sound; `--every 2` keeps every second frame.

## Build with scenes

`Series` plays scenes back to back. `overlap` starts a scene before the previous one ends, which leaves room for a transition. `layoutSeries` returns the total length, so the video can follow its scenes:

```tsx
const scenes: Scene[] = [
  { durationInFrames: 76, render: () => <Title /> },
  { durationInFrames: 90, overlap: 18, render: () => <Chart /> },
]
const { durationInFrames } = layoutSeries(scenes)

defineVideo({ fps: 30, width: 1280, height: 720, durationInFrames }, () => (
  <Series scenes={scenes} />
))
```

Later scenes paint over earlier ones. An overlap cannot be longer than either scene it joins.

Give a scene a `transition` to use the overlap for you:

```tsx
{ durationInFrames: 90, overlap: 18, transition: wipe({ from: "left" }), render: () => <Chart /> }
```

The transitions are `fade`, `slide`, `push`, `wipe` and `zoom`. `slide`, `push` and `wipe` take `from`, and all of them take `ease`. To write your own, return CSS for a progress from 0 to 1: `{ enter: (p) => ({ opacity: String(p) }) }`. Add `exit` to move the previous scene too. Transitions wrap each scene in a `div`, so put the `<svg>` inside the scene and not around the `Series`.

- `Sequence` shows its children from one frame for a number of frames. Their clock starts at zero.
- `Loop` restarts its children's clock every `durationInFrames`. Set `times` to stop after a number of repetitions.
- `Freeze` holds its children on one `frame`.
- `useDuration()` returns an accessor for the length of the nearest `Sequence`, `Series` scene or `Loop`. Use it to time exits.

## Edit visually

```sh
pnpm exec ashlar-motion edit path/to/video
```

This opens a video folder in an editor, on your computer only. You can scrub through the timeline, reorder scenes by dragging them, change a scene's length, transition and settings, and export. Zoom the timeline with + and -, or a pinch. The keyboard button lists all shortcuts. A scene that becomes the first one has no transition. Declare what the editor may change with `editable`, and put an `edits.json` file containing `{}` next to `index.html`:

```tsx
import edits from "./edits.json"

const scenes = editable(edits, {
  title: {
    durationInFrames: 60,
    settings: {
      words: "Hello",
      color: "#ff8a4c",
      size: { value: 80, min: 20, max: 200 },
      align: { value: "left", options: ["left", "center"] },
    },
    render: (settings) => <Title {...settings} />,
  },
})

startVideo(defineVideo({ fps: 30, width: 1280, height: 720, scenes }, () => <Series scenes={scenes} />))
```

The defaults stay in your code. The editor saves only what differs from them in `edits.json`, and `ashlar-motion render` uses the same file. Exports go to a `renders` folder next to the video. In this repository, `pnpm run edit` opens the example.

## Animate values

- `interpolate(frame(), [0, 20, 60], [0, 1, 0], easeOut)` takes two or more keyframes. The ease applies to each segment, and the value holds before the first and after the last.
- `interpolateColors` does the same for CSS colors, including custom properties. It returns a `color-mix()` value.
- `spring({ frame: frame(), fps })` moves from 0 to 1 with a natural settle.
- The eases are `linear`, `easeIn`, `easeOut`, `easeInOut` and `easeOutBack`. `cubicBezier(x1, y1, x2, y2)` makes your own, with the same curve as CSS.
- `random(seed)` returns the same number from 0 up to 1 for a seed every time.

## Use other animations

`CssClock` runs the CSS, Web Animations and SVG animations inside it on the video's clock:

```tsx
<CssClock>
  <div class="spin-in">Hello</div>
</CssClock>
```

They start with the nearest `Sequence`, scene or `Loop`. CSS transitions are not supported, because they depend on when a style changed.

`useSeek` connects any library that can jump to a time. This is GSAP:

```tsx
useSeek(() => {
  const timeline = gsap.timeline({ paused: true })
  timeline.fromTo(box, { x: 0 }, { x: 400, duration: 1 })
  return { seek: (seconds) => timeline.totalTime(seconds), dispose: () => timeline.kill() }
})
```

Lottie works the same way, with `lottie-web`:

```tsx
useSeek(async () => {
  const animation = lottie.loadAnimation({
    container: box, animationData, autoplay: false, loop: false,
  })
  await new Promise((resolve) => animation.addEventListener("DOMLoaded", resolve))
  return {
    seek: (seconds) => animation.goToAndStop(seconds * 1000),
    dispose: () => animation.destroy(),
  }
})
```

The function runs after the elements exist. It may return a promise, and the frame waits for it. Create the animation paused, or the library also moves it on its own clock.

## Use media

```tsx
<Image src="photo.jpg" />
<Clip src="screen.mp4" trimStart={2} muted />
<Sound src="music.mp3" volume={(frame) => interpolate(frame, [0, 30], [0, 1])} />
```

- `Image` is loaded before its frame is captured.
- `Clip` draws the exact picture for each frame, and includes its sound. `trimStart` is in seconds.
- `Sound` plays from the start of the nearest `Sequence`, scene or `Loop`.

## Add captions

```tsx
import file from "./captions.vtt?raw"

<Captions captions={parseCaptions(file)} />
```

`parseCaptions` reads SRT and WebVTT. When the captions have word times, such as `One <00:01.500>two` in WebVTT, the spoken word is highlighted. Change its color with `activeColor`, and the text with `style` or `class`.

`groupWords` turns a transcript with word times into captions of a readable length: `groupWords([{ text: "Hello", start: 0, end: 0.4 }], { maxCharacters: 32 })`. Start a word's text with a space when a space comes before it.

## Load your own data

For your own loading work, call `const release = holdFrame("map tiles")`, then `release()` when the frame is ready. A frame that takes longer than `--timeout` stops the render and names what it was waiting for.

Files on other sites must allow cross-origin requests.

## Play it in an app

```tsx
import { Player } from "@ashlarjs/motion"

<Player video={video} autoplay />
```

The player scales to its container. Space plays or pauses, the arrow keys step one frame, Shift with an arrow steps ten, and Home and End jump to either end. Pass `controls={false}` to hide the bar.

## License

[MIT](LICENSE)
