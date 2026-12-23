import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { findBrowser, launch } from "./browser.mjs";
import { withBuilt } from "./project.mjs";
import { serve } from "./server.mjs";

const inspector = new URL("inspect.js", import.meta.url);
/** Words read in a second, and the time to notice a text at all. */
const pace = 5;
const notice = 0.3;
const sheetColumns = 3;

/**
 * Look for problems in a video: text that is cut off, too small, hard to read, covered or gone too
 * soon, empty or still scenes, and frames that change from one render to the next.
 *
 * @param {object} options
 * @param {string} options.input Folder with `index.html`, built or as source code.
 * @param {string} [options.sheet] Write a `.png` with pictures of every scene.
 * @param {Record<string, unknown>} [options.props] Read in the video with `getInputProps`.
 * @param {number} [options.timeout] Milliseconds to wait for one frame's images and clips.
 * @param {string} [options.browser] Path to Chrome.
 * @param {AbortSignal} [options.signal] Stops the check.
 */
export const check = (options) =>
  withBuilt(options.input, options.signal, (input) => checkBuilt({ ...options, input }));

async function checkBuilt({ input, sheet, props, timeout = 30_000, browser: path, signal }) {
  const server = await serve(input, async (_, __, response) => {
    response.writeHead(200, { "content-type": "text/html" }).end("<!doctype html>");
  });
  let browser;
  try {
    signal?.throwIfAborted();
    browser = await launch(findBrowser(path));
    const inspect = await readFile(inspector, "utf8");
    const script = `window.__ashlarMotionRender = ${JSON.stringify({ props })};${inspect}`;
    const errors = [];
    const openStage = async (viewport) => {
      const page = await browser.openPage(server.page, {
        ...{ viewport: { deviceScaleFactor: 1, ...viewport }, script },
        onError: (error) => errors.push(error),
      });
      const video = await page.run(() => {
        const video = window.__ashlarMotion;
        return video && { config: { ...video.config }, scenes: video.scenes?.() ?? [] };
      });
      if (!video) throw new Error(errors[0] ?? "The page did not call startVideo().");
      return { page, ...video };
    };
    const first = await openStage({ width: 1280, height: 720 });
    const { width, height, fps, durationInFrames } = first.config;
    const config = { width, height, fps, durationInFrames };
    await first.page.call("Emulation.setDeviceMetricsOverride", {
      ...{ mobile: false, width, height, deviceScaleFactor: 1 },
    });
    const workers = Math.min(4, Math.max(2, Math.ceil(availableParallelism() / 2)));
    const others = await Promise.all(
      Array.from({ length: workers - 1 }, () => openStage({ width, height })),
    );
    const pages = [first, ...others].map(({ page }) => page);

    const named = first.scenes.length > 0;
    const scenes = named
      ? first.scenes
      : [{ name: "Video", start: 0, durationInFrames, overlap: 0 }];
    /** The scene a frame belongs to: the last one that has started. */
    const sceneAt = (frame) => scenes.findLast(({ start }) => start <= frame) ?? scenes[0];

    const problems = [];
    let failed;
    /** Share jobs between the pages. A frame that fails ends the check, as it would end a render. */
    async function each(jobs, run) {
      let next = 0;
      await Promise.all(
        pages.map(async (page, worker) => {
          while (!failed && next < jobs.length) {
            signal?.throwIfAborted();
            const index = next++;
            const frame = jobs[index].frame ?? jobs[index];
            try {
              await page.run((at, ms) => window.__ashlarMotion.seek(at, ms), frame, timeout);
              if (errors.length > 0) throw new Error(errors[0]);
            } catch (error) {
              failed ??= { frame, message: error.message.split("\n")[0] };
              return;
            }
            await run(page, jobs[index], index, worker);
          }
        }),
      );
    }
    const capture = async (page) =>
      (await page.call("Page.captureScreenshot", { format: "png", optimizeForSpeed: true })).data;

    // 1. Follow every text through the video.
    const step = Math.max(1, Math.round(fps / 6), Math.ceil(durationInFrames / 900));
    const samples = [];
    for (let frame = 0; frame < durationInFrames; frame += step) samples.push(frame);
    const seen = [];
    await each(samples, async (page, frame, index) => {
      seen[index] = await page.run(() => window.__ashlarMotionCheck.texts());
    });

    // 2. Pictures: three moments of each scene, drawn by two pages that got there differently.
    const moments = scenes.flatMap((scene) => {
      const from = scene.start + scene.overlap;
      const next = scenes[scenes.indexOf(scene) + 1];
      const to = Math.max(from, (next?.start ?? durationInFrames) - 1);
      const count = named ? 3 : 12;
      return Array.from({ length: count }, (_, i) => ({
        scene,
        frame: Math.round(from + ((i + 0.5) / count) * (to - from)),
      }));
    });
    const pictures = [];
    if (!failed)
      await each(moments, async (page, _, index, worker) => {
        pictures[index] = { png: await capture(page), worker };
      });
    // The first frame of each scene by itself, so that an entrance counts as movement.
    const starts = scenes.map((scene) => ({ scene, frame: scene.start + scene.overlap }));
    const openings = [];
    if (!failed)
      await each(starts, async (page, _, index) => {
        openings[index] = await capture(page);
      });
    if (!failed) {
      const flat = await Promise.all(
        pictures.map(({ png }, i) =>
          pages[i % pages.length].run((png) => window.__ashlarMotionCheck.flat(png), png),
        ),
      );
      await Promise.all(
        scenes.map(async (scene, n) => {
          const own = moments.flatMap((moment, i) => (moment.scene === scene ? [i] : []));
          const frames = [moments[own[0]].frame, moments[own.at(-1)].frame];
          if (frames[0] === frames[1]) return;
          const about = { level: "warning", scene: scene.name, frames };
          if (own.every((i) => flat[i])) {
            const message = "The picture is one flat color for the whole scene.";
            return problems.push({ ...about, type: "empty", message });
          }
          const end = scenes[n + 1]?.start ?? durationInFrames;
          if (textMoves(seen, samples, scene.start, end, frames)) return;
          const [one, ...rest] = [openings[n], ...own.map((i) => pictures[i].png)];
          const moves = await pages[n % pages.length].run(
            async (one, rest) => {
              for (const other of rest)
                if ((await window.__ashlarMotionCheck.difference(one, other)) > 0) return true;
              return false;
            },
            one,
            rest,
          );
          if (moves) return;
          problems.push({
            ...{ ...about, type: "still" },
            message:
              "Nothing moves in this scene. If something should, read frame() inside the JSX or in a function that the JSX calls, not once in the component's body.",
          });
        }),
      );
    }
    if (!failed) {
      const middles = scenes.map((_, i) => i * (named ? 3 : 12) + (named ? 1 : 6));
      const changed = new Map();
      // Another page, in the opposite order, so a frame cannot rely on the one before it.
      await Promise.all(
        pages.map(async (page, worker) => {
          for (const i of middles.toReversed()) {
            if ((pictures[i].worker + 1) % pages.length !== worker) continue;
            const { frame, scene } = moments[i];
            await page.run((at, ms) => window.__ashlarMotion.seek(at, ms), frame, timeout);
            const again = await capture(page);
            const share = await page.run(
              (a, b) => window.__ashlarMotionCheck.difference(a, b),
              pictures[i].png,
              again,
            );
            if (share > 0.0002) changed.set(scene, frame);
          }
        }),
      );
      for (const [scene, frame] of changed)
        problems.push({
          ...{ level: "error", type: "unstable", scene: scene.name, frames: [frame, frame] },
          message:
            "The same frame looks different when it is drawn twice. Work everything out from useCurrentFrame(), and use random(seed) in place of Math.random(), timers and CSS transitions.",
        });
    }

    // 3. Judge each text over the whole time it is on screen.
    const runs = failed ? [] : follow(seen, samples);
    const tolerance = Math.max(2, height * 0.004);
    const smallest = Math.min(width, height) * 0.02;
    const found = new Map();
    /** One problem for each scene and kind, listing its texts. */
    function report(level, type, run, message) {
      const scene = sceneAt(run.frames[run.frames.length >> 1]);
      const key = `${scene.name}|${scene.start}|${type}|${message}`;
      const [from, to] = [run.frames[0], run.frames.at(-1)];
      const known = found.get(key);
      if (!known) {
        const problem = { level, type, scene: scene.name, frames: [from, to], texts: [run.text], message };
        found.set(key, problem);
        return;
      }
      known.frames = [Math.min(known.frames[0], from), Math.max(known.frames[1], to)];
      if (!known.texts.includes(run.text)) known.texts.push(run.text);
    }
    const checks = new Map(); // Frame -> the runs whose contrast is measured there.
    for (const run of runs) {
      const clear = run.states.filter(({ opacity }) => opacity > 0.6);
      if (clear.length === 0) continue;
      const outside = ({ cut }) => Math.max(cut.left, cut.right, cut.top, cut.bottom);
      const best = clear.reduce((a, b) => (outside(b) < outside(a) ? b : a));
      const lefts = clear.map(({ left }) => left);
      const ticker =
        best.right - best.left > best.room && Math.max(...lefts) - Math.min(...lefts) > best.size;
      if (outside(best) > tolerance && !ticker) {
        const side = ["left", "right", "top", "bottom"].reduce((a, b) =>
          best.cut[b] > best.cut[a] ? b : a,
        );
        report("error", "cut-off", run, `Text is cut off at the ${side} and never fully visible.`);
      }
      const size = Math.max(...clear.map(({ size }) => size));
      if (size < smallest)
        report(
          "warning",
          "small",
          run,
          `Text is hard to read below ${Math.ceil(smallest)} px in a ${width}x${height} video.`,
        );
      const words = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(run.text)];
      const count = words.filter(({ isWordLike }) => isWordLike).length;
      const longest = ((clear.length + 1) * step) / fps;
      const needed = notice + count / pace;
      if (/\p{L}{2}/u.test(run.text) && longest < needed)
        report("warning", "brief", run, "Text leaves before most people can read it.");
      // The moment when it is most itself.
      const still = clear.reduce((a, b) => (b.opacity >= a.opacity ? b : a));
      const at = clear.filter(({ opacity }) => opacity >= still.opacity - 0.01);
      const middle = at[at.length >> 1];
      if (!checks.has(middle.frame)) checks.set(middle.frame, []);
      checks.get(middle.frame).push({ run, index: middle.index });
    }
    for (const [a, b, frames] of overlaps(seen, samples, step)) {
      const scene = sceneAt(frames[0]);
      const key = `${scene.start}|overlap|${[a, b].sort().join("|")}`;
      if (!found.has(key))
        found.set(key, {
          ...{ level: "warning", type: "overlap", scene: scene.name },
          ...{ frames: [frames[0], frames.at(-1)], texts: [a, b] },
          message: "These texts cover each other.",
        });
    }
    if (!failed)
      await each(
        [...checks].map(([frame, wanted]) => ({ frame, wanted })),
        async (page, { wanted }) => {
          await page.run(() => window.__ashlarMotionCheck.hide());
          const png = await capture(page);
          const values = await page.run((png) => window.__ashlarMotionCheck.contrast(png), png);
          for (const { run, index } of wanted)
            if (values[index] !== null && values[index] < 3)
              report("warning", "contrast", run, "Text is hard to tell from what is behind it (contrast below 3:1).");
        },
      );
    problems.push(...found.values());
    if (failed)
      problems.push({
        ...{ level: "error", type: "failed", scene: sceneAt(failed.frame).name },
        ...{ frames: [failed.frame, failed.frame], message: failed.message },
      });
    problems.sort(
      (a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1) || a.frames[0] - b.frames[0],
    );

    let written;
    if (sheet && !failed) {
      written = resolve(sheet);
      const page = await browser.openPage(server.internal);
      const image = await drawSheet(page, config, moments, pictures);
      await mkdir(dirname(written), { recursive: true });
      await writeFile(written, Buffer.from(image, "base64"));
    }
    return {
      ok: !problems.some(({ level }) => level === "error"),
      ...{ config, scenes, problems, sheet: written },
    };
  } finally {
    await browser?.close();
    server.close();
  }
}

/** Join what the samples saw into runs: one text from when it appears until it leaves. */
function follow(seen, samples) {
  const runs = [];
  let open = [];
  seen.forEach((texts, at) => {
    const next = [];
    const count = new Map();
    texts.forEach((state, index) => {
      const { text } = state;
      const nth = count.get(text) ?? 0;
      count.set(text, nth + 1);
      const free = (run) => !next.includes(run);
      // Text that is typed out letter by letter is one text.
      const run =
        open.find((run) => free(run) && run.text === text && run.nth === nth) ??
        open.find(
          (run) =>
            free(run) &&
            run.text !== text &&
            (text.startsWith(run.text) || run.text.startsWith(text)) &&
            !texts.some((other) => other.text === run.text),
        ) ??
        { text, nth, frames: [], states: [] };
      if (run.frames.length === 0) runs.push(run);
      if (text.length > run.text.length) run.text = text;
      run.frames.push(samples[at]);
      run.states.push({ ...state, frame: samples[at], index });
      next.push(run);
    });
    open = next;
  });
  return runs;
}

/** Whether a text that is there in the middle of a scene ever changes its place or opacity. */
function textMoves(seen, samples, start, end, [from, to]) {
  const inside = samples.flatMap((frame, i) => (frame >= start && frame < end ? [i] : []));
  const middle = inside.find((i) => samples[i] >= (from + to) / 2) ?? inside.at(-1);
  if (middle === undefined) return false;
  return seen[middle].some(({ text }) => {
    const states = inside.flatMap((i) => seen[i].filter((other) => other.text === text).slice(0, 1));
    return states.some(
      ({ left, top, opacity }) =>
        Math.abs(left - states[0].left) > 1 ||
        Math.abs(top - states[0].top) > 1 ||
        Math.abs(opacity - states[0].opacity) > 0.05,
    );
  });
}

/** Pairs of texts that cover each other for longer than a passing moment. */
function overlaps(seen, samples, step) {
  const pairs = new Map();
  seen.forEach((texts, at) => {
    const clear = texts.filter(({ opacity }) => opacity > 0.6);
    for (let i = 0; i < clear.length; i++)
      for (let j = i + 1; j < clear.length; j++) {
        const [a, b] = [clear[i], clear[j]];
        const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const tall = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (wide <= 0 || tall <= 0) continue;
        const area = ({ left, right, top, bottom }) => (right - left) * (bottom - top);
        if (wide * tall < 0.15 * Math.min(area(a), area(b))) continue;
        const key = JSON.stringify([a.text, b.text]);
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(samples[at]);
      }
  });
  const longest = (frames) => {
    let run = 1;
    let best = 1;
    for (let i = 1; i < frames.length; i++)
      best = Math.max(best, (run = frames[i] - frames[i - 1] === step ? run + 1 : 1));
    return best;
  };
  return [...pairs]
    .filter(([, frames]) => longest(frames) >= 3)
    .map(([key, frames]) => [...JSON.parse(key), frames]);
}

/** All pictures on one page, each under its scene and frame. */
async function drawSheet(page, { width, height }, moments, pictures) {
  const wide = Math.round(Math.min(640, (480 * width) / height));
  const size = { width: wide, height: Math.round((wide * height) / width) };
  // Chrome cannot capture a page of any height.
  const most = Math.floor(12000 / (size.height + 44)) * sheetColumns;
  const every = Math.ceil(moments.length / most);
  const shown = moments.flatMap((moment, i) => (i % every === 0 ? [{ ...moment, i }] : []));
  const sheet = {
    width: sheetColumns * (wide + 16) + 16,
    height: Math.ceil(shown.length / sheetColumns) * (size.height + 44) + 16,
  };
  await page.call("Emulation.setDeviceMetricsOverride", {
    ...{ mobile: false, deviceScaleFactor: 1, ...sheet },
  });
  await page.run((columns, wide) => {
    document.body.style.cssText = `margin:0;padding:16px;box-sizing:border-box;display:grid;gap:16px;align-content:start;grid-template-columns:repeat(${columns},${wide}px);background:#3a3a3d;color:#fff;font:15px/28px system-ui`;
  }, sheetColumns, wide);
  for (const { scene, frame, i } of shown)
    await page.run(
      async (name, png, { width, height }) => {
        const cell = document.createElement("div");
        const image = Object.assign(new Image(width, height), { src: `data:image/png;base64,${png}` });
        image.style.display = "block";
        cell.append(name, image);
        cell.style.height = `${height + 28}px`;
        document.body.append(cell);
        await image.decode();
      },
      `${scene.name}, frame ${frame}`,
      pictures[i].png,
      size,
    );
  return (await page.call("Page.captureScreenshot", { format: "png" })).data;
}
