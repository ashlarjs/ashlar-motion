#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { edit } from "../renderer/editor.mjs";
import { check, render } from "../renderer/index.mjs";
import { create } from "../renderer/new.mjs";

const help = `Usage:
  ashlar-motion new <folder> [--size wide|tall|square]
  ashlar-motion edit <video folder> [--port <n>]
  ashlar-motion check <video folder> [--sheet <file.png>] [--json]
  ashlar-motion render <video folder> <output> [options]

new starts a video project.
edit opens a visual editor for a folder with index.html, on this computer only.
check looks for text that is cut off, too small, hard to read, covered or gone too soon, for empty
or still scenes, and for frames that change between renders. It ends with code 1 when it finds an error.
render writes a video.

A video folder has an index.html, as source code or already built.

  --sheet <file.png>   Also write one picture with three moments of every scene
  --json               Print the result as JSON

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
        ["frame", "from", "to", "every", "scale", "quality", "props", "workers", "timeout", "browser", "port", "size", "sheet"].map(
          (name) => [name, { type: "string" }],
        ),
      ),
      transparent: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const props = async () => {
    if (!values.props) return;
    const inline = values.props.trimStart().startsWith("{");
    return JSON.parse(inline ? values.props : await readFile(values.props, "utf8"));
  };
  const [command, input, output, ...rest] = positionals;
  if (values.help) {
    console.log(help);
  } else if (command === "edit" && input && !output) {
    const port = values.port === undefined ? undefined : Number(values.port);
    const { url } = await edit({ input, port, browser: values.browser });
    console.log(`Editor: ${url}\nPress Ctrl+C to stop.`);
  } else if (command === "new" && input && !output) {
    const { folder, manager } = await create({ folder: input, size: values.size });
    console.log(`Created ${folder}\n\n  cd ${input}\n  ${manager} install\n  ${manager} run edit`);
  } else if (command === "check" && input && !output) {
    const timeout = values.timeout === undefined ? undefined : Number(values.timeout);
    const result = await check({
      ...{ input, sheet: values.sheet, browser: values.browser, timeout, props: await props() },
    });
    console.log(values.json ? JSON.stringify(result, null, 2) : describe(result));
    if (!result.ok) process.exitCode = 1;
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
    options.props = await props();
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

function describe({ config, scenes, problems, sheet }) {
  const { width, height, fps, durationInFrames } = config;
  const lines = [
    `${width}x${height}, ${fps} frames per second, ${(durationInFrames / fps).toFixed(2)} s, ${scenes.length} ${scenes.length === 1 ? "scene" : "scenes"}`,
  ];
  for (const { level, scene, frames, message, texts = [] } of problems) {
    const [from, to] = frames;
    lines.push("", `${level} in ${scene}, ${from === to ? `frame ${from}` : `frames ${from} to ${to}`}`);
    lines.push(`  ${message}`);
    for (const text of texts.slice(0, 5)) lines.push(`  "${text}"`);
    if (texts.length > 5) lines.push(`  and ${texts.length - 5} more`);
  }
  if (problems.length === 0) lines.push("No problems found.");
  if (sheet) lines.push("", `Pictures: ${sheet}`);
  return lines.join("\n");
}
