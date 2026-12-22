// Runs in Chrome. Pulls captured frames from the renderer, encodes them and posts the file back.
import {
  AudioBufferSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  StreamTarget,
  VideoSample,
  VideoSampleSource,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from "./mediabunny.mjs";
import { createGifEncoder } from "./gif.js";

const qualities = {
  low: QUALITY_LOW,
  medium: QUALITY_MEDIUM,
  high: QUALITY_HIGH,
  max: QUALITY_VERY_HIGH,
};
const sampleRate = 48000;

async function post(path, body) {
  const response = await fetch(path, { method: "POST", body });
  if (!response.ok) throw new Error(`Could not write the video (${response.status})`);
}

/** Mix every sound run into one stereo track, or null when nothing is audible. */
async function mix(runs, { fps, from, count }) {
  const audible = runs.filter((run) => run.volumes.some((volume) => volume > 0));
  if (audible.length === 0) return null;
  const context = new OfflineAudioContext(2, Math.ceil((count / fps) * sampleRate), sampleRate);
  const files = new Map();
  const load = async (src) => {
    const response = await fetch(src);
    if (!response.ok) throw new Error(`Could not load sound ${src} (${response.status})`);
    return context.decodeAudioData(await response.arrayBuffer());
  };
  let sounds = 0;
  for (const run of audible) {
    if (!files.has(run.src)) files.set(run.src, load(run.src).catch((error) => ({ error })));
    const buffer = await files.get(run.src);
    if (buffer.error) {
      if (run.optional) continue; // A clip without sound.
      throw new Error(`Could not read sound ${run.src}: ${buffer.error.message}`);
    }
    const offset = run.trimStart + ((run.from - run.anchor) / fps) * run.playbackRate;
    if (offset >= buffer.duration) continue;
    const start = (run.from - from) / fps;
    const source = new AudioBufferSourceNode(context, {
      buffer,
      playbackRate: run.playbackRate,
    });
    const gain = new GainNode(context, { gain: run.volumes[0] });
    run.volumes.forEach((volume, i) => {
      if (i === 0) gain.gain.setValueAtTime(volume, start);
      else if (volume !== run.volumes[i - 1] || volume !== run.volumes[i + 1])
        gain.gain.linearRampToValueAtTime(volume, start + i / fps);
    });
    source.connect(gain).connect(context.destination);
    source.start(start, offset);
    source.stop(start + run.volumes.length / fps);
    sounds++;
  }
  return sounds > 0 ? context.startRendering() : null;
}

function slice(buffer, start, length) {
  const part = new AudioBuffer({ numberOfChannels: 2, length, sampleRate });
  for (let channel = 0; channel < 2; channel++)
    part.copyToChannel(buffer.getChannelData(channel).subarray(start, start + length), channel);
  return part;
}

/**
 * Convert to the limited-range BT.709 that players expect. Left alone, Chrome writes
 * full-range video, which some players show with the wrong contrast.
 */
function converter(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  const halfWidth = Math.ceil(width / 2);
  const halfHeight = Math.ceil(height / 2);
  const luma = width * height;
  const chroma = halfWidth * halfHeight;
  const data = new Uint8Array(luma + 2 * chroma);
  return (bitmap, init) => {
    context.drawImage(bitmap, 0, 0);
    const rgba = context.getImageData(0, 0, width, height).data;
    for (let p = 0, i = 0; i < luma; i++, p += 4)
      data[i] = 16.5 + 0.182586 * rgba[p] + 0.614231 * rgba[p + 1] + 0.062007 * rgba[p + 2];
    for (let y = 0, i = luma; y < halfHeight; y++) {
      const top = 2 * y * width;
      const below = Math.min(2 * y + 1, height - 1) * width;
      for (let x = 0; x < halfWidth; x++, i++) {
        const left = 2 * x;
        const right = Math.min(left + 1, width - 1);
        const a = (top + left) * 4;
        const b = (top + right) * 4;
        const c = (below + left) * 4;
        const d = (below + right) * 4;
        const red = (rgba[a] + rgba[b] + rgba[c] + rgba[d]) / 4;
        const green = (rgba[a + 1] + rgba[b + 1] + rgba[c + 1] + rgba[d + 1]) / 4;
        const blue = (rgba[a + 2] + rgba[b + 2] + rgba[c + 2] + rgba[d + 2]) / 4;
        data[i] = 128.5 - 0.100644 * red - 0.338572 * green + 0.439216 * blue;
        data[i + chroma] = 128.5 + 0.439216 * red - 0.398942 * green - 0.040274 * blue;
      }
    }
    return new VideoSample(data, {
      ...init,
      format: "I420",
      codedWidth: width,
      codedHeight: height,
      colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
    });
  };
}

/** Fetch and decode a few pictures ahead. Browsers allow six requests at once to a server. */
async function* pictures(count) {
  const load = async (i) => {
    const response = await fetch(`frame/${i}`);
    if (!response.ok) throw new Error("Frame capture stopped");
    return createImageBitmap(await response.blob());
  };
  const ahead = [];
  for (let i = 0; i < count; i++) {
    while (ahead.length < 4 && i + ahead.length < count) {
      const picture = load(i + ahead.length);
      picture.catch(() => {}); // Reported when its turn comes.
      ahead.push(picture);
    }
    yield await ahead.shift();
  }
}

async function encodeGif({ fps, count, width, height, transparent, every }) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const gif = createGifEncoder({ width, height, frameSeconds: every / fps, transparent });
  let position = 0;
  const write = async (data) => {
    await post(`write/${position}`, data);
    position += data.length;
  };
  await write(gif.header);
  for await (const bitmap of pictures(count)) {
    context.clearRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    await write(gif.encode(context.getImageData(0, 0, width, height).data));
  }
  await write(gif.trailer);
}

/** Each frame stands alone in ProRes, so workers can encode several at once. */
function proResVideo({ fps, width, height, transparent }) {
  const source = new EncodedVideoPacketSource("prores");
  const colorSpace = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false };
  const decoderConfig = {
    codec: transparent ? "ap4h" : "apch",
    codedWidth: width,
    codedHeight: height,
    colorSpace,
  };
  const size = Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2)));
  const workers = Array.from({ length: size }, () => {
    const worker = new Worker("prores-worker.js", { type: "module" });
    return { worker, free: Promise.resolve() };
  });
  let written = Promise.resolve();
  return {
    source,
    async add(bitmap, i) {
      const slot = workers[i % size];
      await slot.free;
      const encoded = new Promise((resolve, reject) => {
        slot.worker.onmessage = ({ data }) => resolve(data);
        slot.worker.onerror = (event) => reject(new Error(`ProRes: ${event.message}`));
      });
      slot.worker.postMessage({ bitmap, transparent }, [bitmap]);
      const before = written;
      slot.free = written = (async () => {
        const data = await encoded;
        await before;
        await source.add(new EncodedPacket(data, "key", i / fps, 1 / fps), { decoderConfig });
      })();
      written.catch(() => {}); // The next await reports it.
    },
    finish: () => written,
  };
}

function browserVideo({ fps, width, height, transparent, format, quality }) {
  const source = new VideoSampleSource({
    codec: format === "mp4" ? "avc" : "vp9",
    quality: qualities[quality],
    latencyMode: "quality",
    // Software encoding looked better and ran faster here than the hardware encoder.
    hardwareAcceleration: "prefer-software",
    alpha: transparent ? "keep" : "discard",
  });
  const convert = transparent
    ? (bitmap, init) => new VideoSample(bitmap, init)
    : converter(width, height);
  return {
    source,
    async add(bitmap, i) {
      const sample = convert(bitmap, { timestamp: i / fps, duration: 1 / fps });
      await source.add(sample);
      sample.close();
      bitmap.close();
    },
    finish: async () => {},
  };
}

const containers = { mp4: Mp4OutputFormat, webm: WebMOutputFormat, mov: MovOutputFormat };

window.encode = async (job) => {
  if (job.format === "gif") {
    await encodeGif(job);
    return { sound: false };
  }
  const { fps, count, width, height, format } = job;
  const quality = qualities[job.quality];
  if (format !== "mov") {
    const codec = format === "mp4" ? "avc" : "vp9";
    if (!(await canEncodeVideo(codec, { width, height, quality })))
      throw new Error(
        format === "mp4"
          ? "This browser cannot encode H.264 at this size. Use Google Chrome, or render to .webm."
          : "This browser cannot encode VP9 at this size.",
      );
  }
  const track = await mix(job.sounds, job);
  const target = new StreamTarget(
    new WritableStream({ write: ({ data, position }) => post(`write/${position}`, data) }),
    { chunked: true, chunkSize: 4 * 1024 * 1024 },
  );
  const output = new Output({ format: new containers[format](), target });
  const video = format === "mov" ? proResVideo(job) : browserVideo(job);
  output.addVideoTrack(video.source, { frameRate: fps });
  let audio;
  if (track) {
    // Chrome on some systems has no AAC encoder. MP4 can carry Opus as well.
    const aac = format === "mp4" && (await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate }));
    audio = new AudioBufferSource(
      format === "mov" ? { codec: "pcm-s16" } : { codec: aac ? "aac" : "opus", quality },
    );
    output.addAudioTrack(audio);
  }
  await output.start();
  let written = 0,
    i = 0;
  for await (const bitmap of pictures(count)) {
    const adding = [video.add(bitmap, i)];
    // Feed sound alongside the picture, so that neither waits in memory for the other.
    const end = Math.min(track?.length ?? 0, Math.ceil(((i + 1) / fps) * sampleRate));
    if (audio && (end - written >= sampleRate / 2 || i === count - 1) && end > written) {
      adding.push(audio.add(slice(track, written, end - written)));
      written = end;
    }
    await Promise.all(adding);
    i++;
  }
  await video.finish();
  await output.finalize();
  return { sound: Boolean(track) };
};
