import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser, launch } from "./browser.mjs";
import { withBuilt } from "./project.mjs";
import { sendText, serve } from "./server.mjs";
import { joinCues } from "./sounds.mjs";

const scripts = ["encoder.js", "gif.js", "prores.js", "prores-worker.js"];
const mediabunny = fileURLToPath(import.meta.resolve("mediabunny")).replace(
  /dist.*$/,
  "dist/bundles/mediabunny.min.mjs",
);

export { check } from "./check.mjs";

/**
 * Render a video page.
 *
 * @param {object} options
 * @param {string} options.input Folder with `index.html`, built or as source code.
 * @param {string} options.output `.mp4`, `.webm`, `.mov` (ProRes), `.gif`, `.png` (one frame), or a
 *   folder for a PNG sequence.
 * @param {number} [options.from] First frame.
 * @param {number} [options.to] Last frame, included.
 * @param {number} [options.frame] The one frame for a `.png`.
 * @param {number} [options.every] Keep one frame out of this many (`.gif`).
 * @param {number} [options.scale] Output pixels per composition pixel.
 * @param {number} [options.workers] Pages that capture at the same time.
 * @param {"low"|"medium"|"high"|"max"} [options.quality] For `.mp4` and `.webm`.
 * @param {boolean} [options.transparent] Keep transparency (every format but `.mp4`).
 * @param {Record<string, unknown>} [options.props] Read in the video with `getInputProps`.
 * @param {number} [options.timeout] Milliseconds to wait for one frame's images and clips.
 * @param {string} [options.browser] Path to Chrome.
 * @param {AbortSignal} [options.signal] Stops the render.
 * @param {(done: number, total: number) => void} [options.onProgress]
 */
export const render = (options) =>
  withBuilt(options.input, options.signal, (input) => renderBuilt({ ...options, input }));

async function renderBuilt(options) {
  const { input, scale = 1, quality = "high", transparent = false, timeout = 30_000 } = options;
  const output = resolve(options.output);
  const extension = extname(output).toLowerCase();
  const kind = {
    ".mp4": "mp4",
    ".webm": "webm",
    ".mov": "mov",
    ".gif": "gif",
    ".png": "still",
    "": "frames",
  }[extension];
  if (!kind)
    throw new Error(`Cannot write ${extension} files. Use .mp4, .webm, .mov, .gif, .png or a folder.`);
  const every = options.every ?? 1;
  if (!Number.isInteger(every) || every < 1) throw new Error("Every must be 1 or more");
  if (every > 1 && kind !== "gif") throw new Error("Only a GIF can skip frames");
  if (transparent && kind === "mp4") throw new Error("MP4 has no transparency. Use .webm, .mov, .gif or .png.");
  if (!["low", "medium", "high", "max"].includes(quality)) throw new Error("Unknown quality");
  if (!(scale > 0 && scale <= 8)) throw new Error("Scale must be above 0 and at most 8");
  const started = performance.now();

  const frames = new Map(); // Index in the output -> promise of the encoded picture.
  const partial = `${output}.partial`;
  let file;
  const server = await serve(input, async (path, request, response) => {
    if (path === "") {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(`<!doctype html><script type="module" src="encoder.js"></script>`);
    }
    if (scripts.includes(path)) {
      const script = fileURLToPath(new URL(path, import.meta.url));
      return sendText(script, "text/javascript", response);
    }
    if (path === "mediabunny.mjs") return sendText(mediabunny, "text/javascript", response);
    const [action, value] = path.split("/");
    if (action === "frame") {
      const slot = frame(Number(value));
      const data = await slot.promise;
      frames.delete(Number(value));
      release();
      return response.writeHead(200, { "content-type": "image/png" }).end(data);
    }
    if (action === "write" && request.method === "POST") {
      let position = Number(value);
      for await (const chunk of request) {
        await file.write(chunk, 0, chunk.length, position);
        position += chunk.length;
      }
      return response.writeHead(204).end();
    }
    response.writeHead(404).end();
  });
  function frame(index) {
    if (!frames.has(index)) {
      const slot = Promise.withResolvers();
      slot.promise.catch(() => {}); // The render itself reports the failure.
      frames.set(index, slot);
    }
    return frames.get(index);
  }
  let waiting = [];
  function release() {
    const resume = waiting;
    waiting = [];
    resume.forEach((resolve) => resolve());
  }

  let browser;
  let failed = false;
  try {
    options.signal?.throwIfAborted();
    browser = await launch(findBrowser(options.browser));
    const errors = [];
    const script = `window.__ashlarMotionRender = ${JSON.stringify({ props: options.props })}`;
    const openStage = async (viewport) => {
      const page = await browser.openPage(server.page, {
        viewport,
        script,
        onError: (error) => errors.push(error),
      });
      const config = await page.run(() => window.__ashlarMotion?.config);
      if (!config) throw new Error(errors[0] ?? "The page did not call startVideo().");
      if (transparent) {
        await page.call("Emulation.setDefaultBackgroundColorOverride", {
          color: { r: 0, g: 0, b: 0, a: 0 },
        });
        await page.run(() => {
          for (const element of [document.documentElement, document.body])
            element.style.setProperty("background", "transparent", "important");
        });
      }
      return { page, config };
    };

    const first = await openStage({ width: 1280, height: 720, deviceScaleFactor: scale });
    const { config } = first;
    const last = config.durationInFrames - 1;
    const from = options.frame ?? options.from ?? 0;
    const to = kind === "still" ? from : (options.to ?? last);
    if (![from, to].every(Number.isInteger) || from < 0 || to > last || from > to)
      throw new Error(`Frames must be whole numbers from 0 to ${last}`);
    const count = Math.ceil((to - from + 1) / every);
    const viewport = { width: config.width, height: config.height, deviceScaleFactor: scale };
    const width = Math.round(config.width * scale);
    const height = Math.round(config.height * scale);
    // Browsers slow a GIF down when its frames are shorter than 0.02 seconds.
    if (kind === "gif" && every / config.fps < 0.02)
      throw new Error(`GIF plays at most 50 frames a second. Skip some with every: ${Math.ceil(config.fps / 50)}`);
    if (kind === "mp4" && (width % 2 || height % 2))
      throw new Error(`MP4 needs an even width and height, not ${width}x${height}`);
    await first.page.call("Emulation.setDeviceMetricsOverride", { mobile: false, ...viewport });
    // More than four pages did not make a ten-core computer faster.
    const wanted = options.workers ?? Math.min(4, Math.ceil(availableParallelism() / 2));
    if (!Number.isInteger(wanted) || wanted < 1) throw new Error("Workers must be 1 or more");
    const workers = Math.min(wanted, count);
    const others = await Promise.all(
      Array.from({ length: workers - 1 }, () => openStage(viewport)),
    );
    const pages = [first, ...others].map(({ page }) => page);

    await mkdir(kind === "frames" ? output : dirname(output), { recursive: true });
    const digits = String(last).length;
    let next = 0,
      done = 0;
    async function capture(page) {
      while (!failed && next < count) {
        options.signal?.throwIfAborted();
        const index = next++;
        await page.run(
          (at, timeout) => window.__ashlarMotion.seek(at, timeout),
          from + index * every,
          timeout,
        );
        if (errors.length > 0) throw new Error(errors[0]);
        const { data } = await page.call("Page.captureScreenshot", {
          format: "png",
          optimizeForSpeed: true,
        });
        const picture = Buffer.from(data, "base64");
        if (kind === "still") await writeFile(output, picture);
        else if (kind === "frames")
          await writeFile(
            join(output, `${String(from + index).padStart(digits, "0")}.png`),
            picture,
          );
        else {
          frame(index).resolve(picture);
          // Stay close to the encoder, so long videos do not fill memory.
          while (!failed && frames.size > workers * 4)
            await new Promise((resolve) => waiting.push(resolve));
        }
        options.onProgress?.(++done, count);
      }
    }

    let sound = false;
    const jobs = [];
    if (kind !== "still" && kind !== "frames") {
      const cues =
        kind === "gif"
          ? []
          : await first.page.run(
              (from, to) => window.__ashlarMotion.sounds(from, to),
              from,
              to + 1,
            );
      file = await open(partial, "w");
      const page = await browser.openPage(server.internal);
      const encoding = { format: kind, fps: config.fps, quality, transparent, every };
      jobs.push(
        page
          .run((job) => window.encode(job), {
            ...encoding,
            ...{ from, count, width, height, sounds: joinCues(cues, from) },
          })
          .then((result) => (sound = result.sound)),
      );
    }
    jobs.push(...pages.map(capture));
    await Promise.all(jobs);
    if (file) {
      await file.close();
      file = undefined;
      await rename(partial, output);
    }
    return { output, frames: count, width, height, sound, ms: performance.now() - started };
  } catch (error) {
    failed = true;
    for (const slot of frames.values()) slot.reject(error);
    release();
    if (file) {
      await file.close().catch(() => {});
      await rm(partial, { force: true });
    }
    throw error;
  } finally {
    await browser?.close();
    server.close();
  }
}
