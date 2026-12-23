// ProRes encoder, following SMPTE RDD 36: 10-bit 4:2:2, or 4:4:4 with alpha.
const scan = [
  0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28,
  29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58,
  59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
// Codebooks pack a Rice order (3 bits), an exponential order (3 bits) and a switch point (2 bits).
const firstDc = 0xb8;
const dcBooks = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70];
const runBooks = [
  0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c,
];
const levelBooks = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c];
const weight = 4;
const scales = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128];

const cosines = new Float32Array(64);
for (let u = 0; u < 8; u++)
  for (let x = 0; x < 8; x++)
    cosines[u * 8 + x] = (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);

class Bits {
  bytes = new Uint8Array(1 << 16);
  length = 0;
  hold = 0;
  count = 0;
  /** Write up to 16 bits. */
  put(value, size) {
    this.hold = (this.hold << size) | value;
    this.count += size;
    while (this.count >= 8) {
      this.count -= 8;
      if (this.length === this.bytes.length) {
        const larger = new Uint8Array(this.bytes.length * 2);
        larger.set(this.bytes);
        this.bytes = larger;
      }
      this.bytes[this.length++] = this.hold >>> this.count;
    }
    this.hold &= (1 << this.count) - 1;
  }
  long(value, size) {
    if (size > 16) this.put(value >>> 16, size - 16);
    this.put(value & 0xffff, Math.min(size, 16));
  }
  code(value, book) {
    const rice = book >> 5;
    const exponential = (book >> 2) & 7;
    const switchAt = ((book & 3) + 1) << rice;
    if (value >= switchAt) {
      value += (1 << exponential) - switchAt;
      const exponent = 31 - Math.clz32(value);
      this.long(0, exponent - exponential + (book & 3) + 1);
      this.long(value, exponent + 1);
    } else {
      this.put(1, (value >> rice) + 1);
      if (rice) this.put(value & ((1 << rice) - 1), rice);
    }
  }
  /** Finish the current byte, and return the position after it. */
  align() {
    if (this.count) this.put(0, 8 - this.count);
    return this.length;
  }
}

/** Forward transform of one block, scaled so that dividing by the slice's scale quantizes it. */
const half = new Float32Array(64);
function transform(plane, stride, at, out, to) {
  for (let y = 0; y < 8; y++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) sum += plane[at + y * stride + x] * cosines[u * 8 + x];
      half[y * 8 + u] = sum;
    }
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) sum += half[y * 8 + u] * cosines[v * 8 + y];
      out[to + v * 8 + u] = (sum * 8) / weight;
    }
}

function writePlane(bits, coefficients, blocks, scale) {
  const quantize = (value) => Math.round(value / scale);
  let previous = quantize(coefficients[0]);
  bits.code(previous >= 0 ? 2 * previous : -2 * previous - 1, firstDc);
  let code = 5,
    negative = false;
  for (let block = 1; block < blocks; block++) {
    const dc = quantize(coefficients[block * 64]);
    const change = dc - previous;
    const turned = change < 0 !== negative;
    const book = dcBooks[Math.min(code, 6)];
    code = change === 0 ? 0 : 2 * Math.abs(change) - (turned ? 1 : 0);
    negative = change < 0;
    bits.code(code, book);
    previous = dc;
  }
  let run = 0,
    lastRun = 4,
    lastLevel = 2;
  for (let i = 1; i < 64; i++)
    for (let block = 0; block < blocks; block++) {
      const value = quantize(coefficients[block * 64 + scan[i]]);
      if (value === 0) {
        run++;
        continue;
      }
      const level = Math.abs(value);
      bits.code(run, runBooks[Math.min(lastRun, 15)]);
      bits.code(level - 1, levelBooks[Math.min(lastLevel, 9)]);
      bits.put(value < 0 ? 1 : 0, 1);
      lastRun = run;
      lastLevel = level;
      run = 0;
    }
  return bits.align();
}

function writeAlpha(bits, alpha, stride, left, top, width) {
  let previous = 0xffff,
    run = 0;
  const endRun = () => {
    if (run === 0) return bits.put(1, 1);
    bits.put(0, 1);
    if (run < 16) bits.put(run, 4);
    else bits.put(run, 15);
    run = 0;
  };
  for (let i = 0; i < width * 16; i++) {
    const value = alpha[(top + (i >> 4 >> Math.log2(width / 16))) * stride + left + (i % width)];
    if (i > 0 && value === previous) {
      // Runs hold 11 bits; the longest slice has 2048 samples, one of which starts the run.
      run++;
      continue;
    }
    if (i > 0) endRun();
    const change = value - previous;
    if (change !== 0 && Math.abs(change) <= 64) {
      bits.put(0, 1);
      bits.put((Math.abs(change) - 1) * 2 + (change < 0 ? 1 : 0), 7);
    } else {
      bits.put(1, 1);
      bits.put(change & 0xffff, 16);
    }
    previous = value;
  }
  if (run) endRun();
  return bits.align();
}

export function createProResEncoder(width, height, transparent) {
  const columns = Math.ceil(width / 16);
  const rows = Math.ceil(height / 16);
  const stride = columns * 16;
  const lines = rows * 16;
  const chromaWidth = transparent ? 16 : 8;
  const chromaStride = columns * chromaWidth;
  const luma = new Float32Array(stride * lines);
  const blue = new Float32Array(chromaStride * lines);
  const red = new Float32Array(chromaStride * lines);
  const alpha = transparent && new Uint16Array(stride * lines);
  const planes = [luma, blue, red];
  const coefficients = planes.map(() => new Float32Array(8 * 4 * 64));
  const slices = [];
  for (let left = 0; left < columns; ) {
    let size = 8;
    while (size > columns - left) size /= 2;
    slices.push({ left, size });
    left += size;
  }

  /** Limited-range BT.709, centered on zero, with the edges repeated to fill the last blocks. */
  function load(rgba) {
    for (let y = 0; y < lines; y++) {
      const row = Math.min(y, height - 1) * width;
      for (let x = 0; x < stride; x++) {
        const p = (row + Math.min(x, width - 1)) * 4;
        const r = rgba[p] / 255;
        const g = rgba[p + 1] / 255;
        const b = rgba[p + 2] / 255;
        const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const at = y * stride + x;
        luma[at] = 438 * light - 224;
        const cb = (448 * (b - light)) / 1.8556;
        const cr = (448 * (r - light)) / 1.5748;
        if (transparent) {
          blue[at] = cb;
          red[at] = cr;
          alpha[at] = rgba[p + 3] * 257;
        } else {
          const to = y * chromaStride + (x >> 1);
          // Two neighbours share a chroma sample.
          blue[to] = x & 1 ? blue[to] + cb / 2 : cb / 2;
          red[to] = x & 1 ? red[to] + cr / 2 : cr / 2;
        }
      }
    }
  }

  return function encode(rgba) {
    load(rgba);
    const bits = new Bits();
    const parts = [];
    let total = 0;
    for (let top = 0; top < rows; top++)
      for (const { left, size } of slices) {
        for (let mb = 0; mb < size; mb++) {
          const x = (left + mb) * 16;
          for (let i = 0; i < 4; i++)
            transform(
              luma,
              stride,
              (top * 16 + (i >> 1) * 8) * stride + x + (i & 1) * 8,
              coefficients[0],
              (mb * 4 + i) * 64,
            );
          const count = transparent ? 4 : 2;
          for (let plane = 1; plane < 3; plane++)
            for (let i = 0; i < count; i++)
              transform(
                planes[plane],
                chromaStride,
                (top * 16 + (i & 1) * 8) * chromaStride +
                  (left + mb) * chromaWidth +
                  (i >> 1) * 8,
                coefficients[plane],
                (mb * count + i) * 64,
              );
        }
        const chromaBlocks = size * (transparent ? 4 : 2);
        // Roughly the data rate of ProRes 422 HQ and 4444. Plain graphics need far less.
        const budget = size * (transparent ? 190 : 125);
        let ends, scale;
        for (scale of scales) {
          bits.length = 0;
          ends = [
            writePlane(bits, coefficients[0], size * 4, scale),
            writePlane(bits, coefficients[1], chromaBlocks, scale),
            writePlane(bits, coefficients[2], chromaBlocks, scale),
          ];
          if (bits.length <= budget) break;
        }
        if (transparent) writeAlpha(bits, alpha, stride, left * 16, top * 16, size * 16);
        const head = transparent ? 8 : 6;
        const slice = new Uint8Array(head + bits.length);
        const view = new DataView(slice.buffer);
        slice[0] = head << 3;
        slice[1] = scale;
        view.setUint16(2, ends[0]);
        view.setUint16(4, ends[1] - ends[0]);
        if (transparent) view.setUint16(6, ends[2] - ends[1]);
        slice.set(bits.bytes.subarray(0, bits.length), head);
        parts.push(slice);
        total += slice.length;
      }

    const header = 148;
    const table = 8 + header + 8;
    const frame = new Uint8Array(table + parts.length * 2 + total);
    const view = new DataView(frame.buffer);
    view.setUint32(0, frame.length);
    frame.set([0x69, 0x63, 0x70, 0x66], 4); // "icpf"
    view.setUint16(8, header);
    view.setUint16(10, transparent ? 1 : 0);
    frame.set([0x61, 0x73, 0x68, 0x6c], 12); // Who made it: "ashl"
    view.setUint16(16, width);
    view.setUint16(18, height);
    frame[20] = (transparent ? 3 : 2) << 6;
    frame.set([1, 1, 1], 22); // BT.709
    frame[25] = transparent ? 2 : 0;
    frame[27] = 3; // Both weight tables follow.
    frame.fill(weight, 28, 28 + 128);
    const picture = 8 + header;
    frame[picture] = 8 << 3;
    view.setUint32(picture + 1, frame.length - picture);
    view.setUint16(picture + 5, parts.length);
    frame[picture + 7] = 3 << 4;
    let at = table + parts.length * 2;
    parts.forEach((slice, i) => {
      view.setUint16(table + i * 2, slice.length);
      frame.set(slice, at);
      at += slice.length;
    });
    return frame;
  };
}
