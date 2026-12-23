#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { edit } from "../renderer/editor.mjs";
import { render } from "../renderer/index.mjs";

const help = `Usage:
  ashlar-motion edit <video folder> [--port <n>]
  ashlar-motion render <built folder> <output> [options]

edit opens a visual editor for a folder with index.html, on this computer only.
render writes a video.

The output name decides the format: .mp4, .webm, .mov (ProRes), .gif, .png (one frame), or a
folder for a PNG sequence.

  --frame <n>          Frame for a .png (default 0)
  --from <n> --to <n>  Render part of the video; both frames are included
  --every <n>          Keep one frame out of n, for a smaller .gif
  --scale <n>          Output size, such as 2 for double resolution
  --quality <level>    low, medium, high (default) or max, for .mp4 and .webm
  --transparent        Keep transparency (every format but .mp4)
  --props <json|file>  Values for getInputProps()
  --workers <n>        Pages that capture at the same time
  --timeout <ms>       Longest wait for one frame's media (default 30000)
  --browser <path>     Chrome to use, also ASHLAR_MOTION_BROWSER`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        ["frame", "from", "to", "every", "scale", "quality", "props", "workers", "timeout", "browser", "port"].map(
          (name) => [name, { type: "string" }],
        ),
      ),
      transparent: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, input, output, ...rest] = positionals;
  if (values.help) {
    console.log(help);
  } else if (command === "edit" && input && !output) {
    const port = values.port === undefined ? undefined : Number(values.port);
    const { url } = await edit({ input, port, browser: values.browser });
    console.log(`Editor: ${url}\nPress Ctrl+C to stop.`);
  } else if (command !== "render" || !input || !output || rest.length > 0) {
    console.error(help);
    process.exitCode = 2;
  } else {
    const options = { ...values };
    for (const name of ["frame", "from", "to", "every", "scale", "workers", "timeout"]) {
      if (values[name] === undefined) continue;
      options[name] = Number(values[name]);
      if (Number.isNaN(options[name])) throw new Error(`--${name} needs a number`);
    }
    if (values.props) {
      const inline = values.props.trimStart().startsWith("{");
      options.props = JSON.parse(inline ? values.props : await readFile(values.props, "utf8"));
    }
    const live = process.stderr.isTTY;
    const result = await render({
      ...options,
      input,
      output,
      onProgress: (done, total) => live && process.stderr.write(`\r${done}/${total} frames`),
    });
    if (live) process.stderr.write("\r\x1b[K");
    const { width, height, frames, ms, sound } = result;
    console.log(
      `${result.output}\n${frames} ${frames === 1 ? "frame" : "frames"}, ${width}x${height}${sound ? ", with sound" : ""}, ${(ms / 1000).toFixed(1)}s`,
    );
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
