import { after, before, describe as group, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import solid from "@solidjs/vite-plugin";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { render } from "../../renderer/index.mjs";
import { random } from "../../src/time.ts";
import { findBrowser, launch } from "../../renderer/browser.mjs";
import { createGifEncoder } from "../../renderer/gif.js";
import { serve } from "../../renderer/server.mjs";

const fixture = fileURLToPath(new URL("./fixture", import.meta.url));
let input, browser, page, server;
const at = (name) => join(input, name);
const make = (output, props, options) =>
  render({ input, output: at(output), props, workers: 2, ...options });

/** A tone in 16-bit mono WAV. */
function tone(seconds, rate = 48000) {
  const samples = Math.round(seconds * rate);
  const file = Buffer.alloc(44 + samples * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + samples * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    file.writeInt16LE(Math.round(Math.sin((i / rate) * 440 * 2 * Math.PI) * 16000), 44 + i * 2);
  return file;
}
/** Colors at some points of a picture, as [r, g, b, a]. */
async function pixels(file, points) {
  const url = `data:image/png;base64,${(await readFile(file)).toString("base64")}`;
  return page.run(
    async (url, points) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    },
    url,
    points,
  );
}
async function shownNumber(file) {
  const bits = await pixels(file, [0, 1, 2, 3, 4, 5].map((bit) => [bit * 26 + 13, 45]));
  return bits.reduce((sum, [red], bit) => sum + (red > 128 ? 1 << bit : 0), 0);
}
async function describe(file) {
  const media = new Input({
    source: new BufferSource(await readFile(file)),
    formats: ALL_FORMATS,
  });
  const video = await media.getPrimaryVideoTrack();
  const audio = await media.getPrimaryAudioTrack();
  return {
    frames: (await video.computePacketStats()).packetCount,
    video: await video.getCodec(),
    audio: audio && (await audio.getCodec()),
    seconds: await media.computeDuration(),
  };
}

before(async () => {
  input = await mkdtemp(join(tmpdir(), "ashlar-motion-test-"));
  await build({
    root: fixture,
    base: "./",
    logLevel: "error",
    plugins: [solid()],
    resolve: { dedupe: ["solid-js", "@solidjs/web"] },
    build: { outDir: input },
  });
  await writeFile(at("tone.wav"), tone(3));
  browser = await launch(findBrowser());
  // Browsers offer their media decoders only to secure pages, which local ones are.
  await writeFile(at("empty.html"), "<!doctype html>");
  server = await serve(input, () => {});
  page = await browser.openPage(`${server.page}empty.html`);
  await Promise.all([make("count.mp4"), make("picture.png", { mode: "color" })]);
});
after(async () => {
  await browser?.close();
  server?.close();
  await rm(input, { recursive: true, force: true });
});

group("render", { concurrency: 3 }, () => {
test("a browser that has to be killed does not keep the process open", { skip: process.platform === "win32" }, async () => {
  // It ignores the request to close, and leaves a helper that holds its pipes.
  const stuck = at("stuck-browser");
  await writeFile(stuck, "#!/bin/sh\nsleep 20 &\nexec sleep 30\n", { mode: 0o755 });
  const module = new URL("../../renderer/browser.mjs", import.meta.url).href;
  const script = `const { launch } = await import(${JSON.stringify(module)}); await (await launch(${JSON.stringify(stuck)})).close();`;
  const started = performance.now();
  execFileSync(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" });
  assert.ok(performance.now() - started < 15_000);
});

test("writes every frame of an MP4 at the right length", async () => {
  const { seconds, ...rest } = await describe(at("count.mp4"));
  assert.deepEqual(rest, { frames: 40, video: "avc", audio: null });
  assert.ok(Math.abs(seconds - 2) < 0.01);
});

test("captures the same pictures with one page or several", async () => {
  await make("one", {}, { workers: 1 });
  await make("four", {}, { workers: 4 });
  const names = await readdir(at("one"));
  assert.equal(names.length, 40);
  for (const name of names)
    assert.ok((await readFile(join(at("one"), name))).equals(await readFile(join(at("four"), name))));
  assert.equal(await shownNumber(join(at("four"), "37.png")), 37);
});

test("clips show the exact source frame", async () => {
  // Frame 5 is the start of the sequence, and the trim skips 0.25s: five more frames.
  await make("clip", { mode: "clip", media: "count.mp4" });
  for (const frame of [5, 6, 17, 30, 34])
    assert.equal(await shownNumber(join(at("clip"), `${String(frame).padStart(2, "0")}.png`)), frame);
});

test("sound starts, fades and stops on the right frames", async () => {
  const result = await make("sound.mp4", { mode: "sound", media: "tone.wav" });
  assert.equal(result.sound, true);
  assert.ok((await describe(at("sound.mp4"))).audio);
  const levels = await page.run(
    async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const context = new OfflineAudioContext(1, 1, 48000);
      const samples = (await context.decodeAudioData(bytes.buffer)).getChannelData(0);
      return [0.25, 0.42, 0.55, 0.9, 1.1, 1.4, 1.6].map((second) => {
        const part = samples.subarray(second * 48000, second * 48000 + 2400);
        return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
      });
    },
    (await readFile(at("sound.mp4"))).toString("base64"),
  );
  const loud = 16000 / 32768 / Math.SQRT2;
  const expected = [0, 0, loud, loud, loud / 4, loud / 4, 0];
  levels.forEach((level, i) => assert.ok(Math.abs(level - expected[i]) < 0.02, `${levels}`));
});

test("keeps colors in PNG and in MP4", async () => {
  await make("color.mp4", { mode: "color" });
  await make("color.png", { mode: "color" });
  await make("recolor.png", { mode: "clip", media: "color.mp4" }, { frame: 10 });
  assert.deepEqual(await pixels(at("color.png"), [[80, 45]]), [[200, 40, 90, 255]]);
  const [[r, g, b]] = await pixels(at("recolor.png"), [[80, 45]]);
  for (const [got, want] of [[r, 200], [g, 40], [b, 90]])
    assert.ok(Math.abs(got - want) <= 4, `${[r, g, b]}`);
});

test("keeps transparency in PNG and WebM", async () => {
  const options = { transparent: true };
  await make("clear.png", { mode: "clear" }, options);
  const points = [[40, 45], [120, 45]];
  const [solid, empty] = await pixels(at("clear.png"), points);
  assert.deepEqual([solid[3], empty[3]], [255, 0]);
  await make("clear.webm", { mode: "clear" }, options);
  await make("reclear.png", { mode: "clip", media: "clear.webm" }, { ...options, frame: 10 });
  const [kept, gone] = await pixels(at("reclear.png"), points);
  assert.ok(kept[3] > 250 && gone[3] < 5, `${kept} ${gone}`);
});

test("waits for images, and scales the output", async () => {
  await make("four-up.png", { mode: "image", media: "picture.png" }, { scale: 2 });
  assert.deepEqual(await pixels(at("four-up.png"), [[300, 170]]), [[200, 40, 90, 255]]);
});

test("a push moves both scenes together", async () => {
  // Halfway through the overlap, each scene fills half of the frame.
  await make("push.png", { mode: "push" }, { frame: 20 });
  assert.deepEqual(await pixels(at("push.png"), [[70, 45], [90, 45]]), [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
  ]);
});

test("captions appear on time and mark the spoken word", async () => {
  await make("captions", { mode: "captions" }, { from: 9, to: 30 });
  const seen = {};
  for (const frame of [9, 10, 19, 20, 29, 30]) {
    const url = `data:image/png;base64,${(await readFile(join(at("captions"), `${String(frame).padStart(2, "0")}.png`))).toString("base64")}`;
    seen[frame] = await page.run(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const marked = [];
      let box = false;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 40 && data[i + 1] < 40 && data[i + 2] > 200) box = true;
        if (data[i] < 60 && data[i + 1] > 150) marked.push((i / 4) % image.width);
      }
      return { box, x: marked.length ? marked.reduce((a, b) => a + b) / marked.length : 0 };
    }, url);
  }
  assert.deepEqual([9, 10, 29, 30].map((frame) => seen[frame].box), [false, true, true, false]);
  assert.equal(seen[10].x, seen[19].x);
  assert.ok(seen[10].x > 0 && seen[20].x > seen[19].x, JSON.stringify(seen));
});

/** Width of the bars at the top and in the middle of a picture. */
async function bars(file) {
  const columns = Array.from({ length: 160 }, (_, x) => x);
  const colors = await pixels(file, [...columns.map((x) => [x, 15]), ...columns.map((x) => [x, 45])]);
  const colored = colors.map(([r, g, b]) => g < 128 && (r > 128 || b > 128));
  return [colored.slice(0, 160), colored.slice(160)].map((row) => row.filter(Boolean).length);
}

test("CSS and SVG animations follow the frame, in any order", async () => {
  await make("css", { mode: "css" }, { workers: 3 });
  const widths = {};
  for (const frame of [4, 5, 10, 15, 24, 30])
    widths[frame] = await bars(join(at("css"), `${String(frame).padStart(2, "0")}.png`));
  // They start with their sequence on frame 5, and last 20 frames.
  assert.deepEqual(widths, {
    4: [0, 0],
    5: [0, 0],
    10: [25, 25],
    15: [50, 50],
    24: [95, 95],
    30: [160, 0],
  });
  // Seeking back revives an animation that had ended.
  await make("css-one", { mode: "css" }, { workers: 1 });
  for (const name of await readdir(at("css")))
    assert.ok((await readFile(join(at("css"), name))).equals(await readFile(join(at("css-one"), name))));
});

test("other animation libraries are ready before the first capture", async () => {
  await make("seek.png", { mode: "seek" }, { frame: 10 });
  assert.equal((await bars(at("seek.png")))[0], 50);
});

test("Lottie follows the frame, in any order", async () => {
  await make("lottie", { mode: "lottie" }, { workers: 3 });
  for (const [frame, width] of [[0, 0], [5, 25], [10, 50], [19, 95], [30, 100]]) {
    const [got] = await bars(join(at("lottie"), `${String(frame).padStart(2, "0")}.png`));
    assert.ok(Math.abs(got - width) <= 1, `frame ${frame} is ${got} wide, not ${width}`);
  }
});

test("GIF keeps the pictures and the length", async () => {
  const result = await make("count.gif", {}, { every: 3 });
  assert.equal(result.frames, 14);
  const seen = await page.run(
    async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const decoder = new ImageDecoder({ data: bytes, type: "image/gif" });
      await decoder.tracks.ready;
      const context = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true });
      const numbers = [];
      let duration = 0;
      for (let i = 0; i < decoder.tracks.selectedTrack.frameCount; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        duration += image.duration;
        context.drawImage(image, 0, 0);
        let number = 0;
        for (let bit = 0; bit < 6; bit++)
          if (context.getImageData(bit * 26 + 13, 45, 1, 1).data[0] > 128) number += 1 << bit;
        numbers.push(number);
      }
      return { numbers, duration };
    },
    (await readFile(at("count.gif"))).toString("base64"),
  );
  assert.deepEqual(seen.numbers, Array.from({ length: 14 }, (_, i) => i * 3));
  assert.equal(seen.duration, 2_100_000);
});

test("GIF compression survives noise", async () => {
  // Noise fills the code table again and again. With 200 colors, nothing may be lost.
  const [width, height] = [211, 97];
  const gif = createGifEncoder({ width, height, frameSeconds: 0.1, transparent: false });
  const frames = [0, 1].map((frame) => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const color = Math.floor(random(`${frame}-${i}`) * 200);
      rgba.set([color, 255 - color, (color * 7) & 255, 255], i * 4);
    }
    return rgba;
  });
  const file = Buffer.concat([gif.header, ...frames.map(gif.encode), gif.trailer]);
  const decoded = await page.run(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const decoder = new ImageDecoder({ data: bytes, type: "image/gif" });
    await decoder.tracks.ready;
    const result = [];
    for (let frameIndex = 0; frameIndex < 2; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      const context = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext("2d");
      context.drawImage(image, 0, 0);
      result.push([...context.getImageData(0, 0, image.displayWidth, image.displayHeight).data]);
    }
    return result;
  }, file.toString("base64"));
  decoded.forEach((pixels, frame) => {
    const worst = pixels.reduce((max, v, i) => Math.max(max, Math.abs(v - frames[frame][i])), 0);
    assert.ok(worst <= 2, `frame ${frame} is off by ${worst}`);
  });
});

test("ProRes has every frame, and uncompressed sound", async () => {
  await make("sound.mov", { mode: "sound", media: "tone.wav" });
  const { seconds, ...rest } = await describe(at("sound.mov"));
  assert.deepEqual(rest, { frames: 40, video: "prores", audio: "pcm-s16" });
  assert.ok(Math.abs(seconds - 2) < 0.01);
});

const ffmpeg = process.env.ASHLAR_MOTION_FFMPEG;
const skip = !ffmpeg && "set ASHLAR_MOTION_FFMPEG to an ffmpeg to check ProRes pictures";
test("another decoder reads the ProRes pictures", { skip }, async () => {
  // Raw pixels, because FFmpeg tags its PNG files with a color space that browsers convert.
  const decode = (file, ...options) => {
    const data = execFileSync(ffmpeg, [
      ...["-v", "error", "-i", at(file), ...options, "-frames:v", "1"],
      ...["-vf", "scale=in_color_matrix=bt709:in_range=tv", "-pix_fmt", "rgba"],
      ...["-c:v", "rawvideo", "-f", "image2pipe", "-"],
    ]);
    return (x, y) => [...data.subarray((y * 160 + x) * 4, (y * 160 + x) * 4 + 4)];
  };
  await make("count.mov");
  const pixel = decode("count.mov", "-ss", "1.85");
  const bits = [0, 1, 2, 3, 4, 5].map((bit) => (pixel(bit * 26 + 13, 45)[0] > 128 ? 1 << bit : 0));
  assert.equal(bits.reduce((a, b) => a + b), 37);
  await make("clear.mov", { mode: "clear" }, { transparent: true });
  const clear = decode("clear.mov");
  assert.deepEqual([clear(40, 45), clear(120, 45)[3]], [[200, 40, 90, 255], 0]);
});

test("props can change the length, and a range renders part of it", async () => {
  await make("part.webm", { length: 60 }, { from: 45, to: 59 });
  assert.equal((await describe(at("part.webm"))).frames, 15);
});

test("reports what went wrong and leaves no broken file", async () => {
  const media = "missing.file";
  await assert.rejects(make("x.mp4", { mode: "sound", media }), /Could not load sound .*missing/);
  await assert.rejects(make("x.mp4", { mode: "clip", media }), /Could not play clip missing/);
  await assert.rejects(make("x.mp4", { mode: "image", media }), /Could not load image missing/);
  await assert.rejects(make("x.mp4", { mode: "broken" }), /scene exploded/);
  await assert.rejects(make("x.mp4", { mode: "stuck" }, { timeout: 300 }), /a slow chart/);
  await assert.rejects(make("x.mp4", {}, { from: 0, to: 40 }), /0 to 39/);
  await assert.rejects(make("x.mp4", {}, { transparent: true }), /no transparency/);
  assert.deepEqual((await readdir(input)).filter((name) => name.startsWith("x.")), []);
});
});
