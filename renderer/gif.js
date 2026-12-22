// GIF89a encoder. Every frame gets its own palette, and pixels that did not change are
// left transparent, which keeps still areas steady and files small.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
const clear = 255; // Palette entry for "keep the previous pixel".

const pack = (rgba, p) => (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];

/** All colors when they fit, or else those that fill the most pixels, such as backgrounds. */
function commonColors(rgba, used) {
  const counts = new Map();
  for (let i = 0, p = 0; i < used.length; i++, p += 4) {
    if (!used[i]) continue;
    const color = pack(rgba, p);
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  if (counts.size <= clear) return [...counts.keys()];
  const list = [...counts].filter(([, count]) => count >= 4).sort((a, b) => b[1] - a[1]);
  return list.slice(0, 64).map(([color]) => color);
}

/** Median cut over a 15-bit histogram. Returns up to `size` average colors. */
function buildPalette(rgba, used, exact, size) {
  const counts = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  for (let i = 0, p = 0; i < used.length; i++, p += 4) {
    if (!used[i] || exact.has(pack(rgba, p))) continue;
    const bin = ((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3);
    counts[bin]++;
    sums[bin * 3] += rgba[p];
    sums[bin * 3 + 1] += rgba[p + 1];
    sums[bin * 3 + 2] += rgba[p + 2];
  }
  const colors = [];
  for (let bin = 0; bin < 32768; bin++) {
    const n = counts[bin];
    if (n) colors.push({ n, c: [0, 1, 2].map((k) => sums[bin * 3 + k] / n) });
  }
  const measure = (list) => {
    let axis = 0,
      range = 0,
      weight = 0;
    for (let k = 0; k < 3; k++) {
      let low = 255,
        high = 0;
      for (const { c } of list) {
        low = Math.min(low, c[k]);
        high = Math.max(high, c[k]);
      }
      if (high - low > range) [axis, range] = [k, high - low];
    }
    for (const { n } of list) weight += n;
    // Favor wide boxes over full ones, so small bright details keep their color.
    return { list, axis, score: range * Math.log2(weight + 1) };
  };
  const boxes = colors.length ? [measure(colors)] : [];
  while (boxes.length < size) {
    let best = -1;
    boxes.forEach((box, i) => {
      if (box.list.length > 1 && (best < 0 || box.score > boxes[best].score)) best = i;
    });
    if (best < 0) break;
    const { list, axis } = boxes[best];
    list.sort((a, b) => a.c[axis] - b.c[axis]);
    const total = list.reduce((sum, { n }) => sum + n, 0);
    let cut = 1;
    for (let seen = list[0].n; cut < list.length - 1 && seen < total / 2; cut++) seen += list[cut].n;
    boxes[best] = measure(list.slice(0, cut));
    boxes.push(measure(list.slice(cut)));
  }
  return boxes.map(({ list }) => {
    const total = list.reduce((sum, { n }) => sum + n, 0);
    return [0, 1, 2].map((k) =>
      Math.round(list.reduce((sum, { c, n }) => sum + c[k] * n, 0) / total),
    );
  });
}

function compress(pixels, write) {
  // Codes are looked up as (prefix, pixel) in a table that clears when it is full.
  const table = new Int32Array(4096 * 256).fill(-1);
  const touched = [];
  let block = new Uint8Array(255),
    filled = 0,
    hold = 0,
    count = 0,
    size = 9,
    next = 258;
  const byte = (value) => {
    block[filled++] = value;
    if (filled === 255) {
      write([255]);
      write(block);
      block = new Uint8Array(255);
      filled = 0;
    }
  };
  const put = (code) => {
    hold |= code << count;
    count += size;
    while (count >= 8) {
      byte(hold & 255);
      hold >>>= 8;
      count -= 8;
    }
  };
  write([8]);
  put(256);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const key = prefix * 256 + pixels[i];
    if (table[key] >= 0) {
      prefix = table[key];
      continue;
    }
    put(prefix);
    if (next < 4096) {
      if (next === 1 << size) size++;
      table[key] = next++;
      touched.push(key);
    } else {
      put(256);
      for (const old of touched) table[old] = -1;
      touched.length = 0;
      next = 258;
      size = 9;
    }
    prefix = pixels[i];
  }
  put(prefix);
  // The decoder adds one more entry here, which can make the last code longer.
  if (next === 1 << size && size < 12) size++;
  put(257);
  if (count > 0) byte(hold & 255);
  if (filled) {
    write([filled]);
    write(block.subarray(0, filled));
  }
  write([0]);
}

export function createGifEncoder({ width, height, frameSeconds, transparent }) {
  const word = (value) => [value & 255, value >> 8];
  let previous,
    index = 0;
  return {
    header: new Uint8Array([
      ...new TextEncoder().encode("GIF89a"),
      ...word(width),
      ...word(height),
      ...[0x70, 0, 0],
      // Loop forever.
      ...[0x21, 0xff, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0],
    ]),
    trailer: new Uint8Array([0x3b]),
    encode(rgba) {
      const parts = [];
      const write = (part) => parts.push(part);
      const count = width * height;
      const used = new Uint8Array(count);
      let left = width,
        right = -1,
        top = height,
        bottom = -1;
      for (let i = 0, p = 0; i < count; i++, p += 4) {
        const shown = !transparent || rgba[p + 3] >= 128;
        const same =
          previous &&
          rgba[p] === previous[p] &&
          rgba[p + 1] === previous[p + 1] &&
          rgba[p + 2] === previous[p + 2];
        if (!shown || same) continue;
        used[i] = 1;
        const x = i % width;
        const y = (i - x) / width;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
      if (right < 0) left = right = top = bottom = 0; // Nothing changed: one clear pixel.
      // Keeping old pixels would leave trails behind moving transparent pictures.
      if (!transparent) previous = rgba;

      const common = commonColors(rgba, used);
      const exact = new Map(common.map((color, k) => [color, k]));
      const palette = [
        ...common.map((color) => [color >> 16, (color >> 8) & 255, color & 255]),
        ...buildPalette(rgba, used, exact, clear - common.length),
      ];
      const nearest = new Int16Array(32768).fill(-1);
      const find = (r, g, b) => {
        const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        if (nearest[bin] >= 0) return nearest[bin];
        let best = 0,
          distance = Infinity;
        palette.forEach(([pr, pg, pb], k) => {
          const d = 2 * (pr - r) ** 2 + 4 * (pg - g) ** 2 + (pb - b) ** 2;
          if (d < distance) [best, distance] = [k, d];
        });
        return (nearest[bin] = best);
      };
      const limit = (value) => (value < 0 ? 0 : value > 255 ? 255 : value);
      const w = right - left + 1;
      const h = bottom - top + 1;
      const pixels = new Uint8Array(w * h);
      for (let y = 0, o = 0; y < h; y++)
        for (let x = 0; x < w; x++, o++) {
          const i = (top + y) * width + left + x;
          if (!used[i]) {
            pixels[o] = clear;
            continue;
          }
          const p = i * 4;
          const same = exact.get(pack(rgba, p));
          if (same !== undefined) {
            pixels[o] = same;
            continue;
          }
          let color = find(rgba[p], rgba[p + 1], rgba[p + 2]);
          const [r, g, b] = palette[color];
          const error = Math.max(
            Math.abs(r - rgba[p]),
            Math.abs(g - rgba[p + 1]),
            Math.abs(b - rgba[p + 2]),
          );
          // Dither only where the palette misses, so flat colors stay clean.
          if (error > 2) {
            const shift =
              bayer[((top + y) & 3) * 4 + ((left + x) & 3)] * Math.min(48, error * 2 + 8);
            color = find(
              limit(rgba[p] + shift),
              limit(rgba[p + 1] + shift),
              limit(rgba[p + 2] + shift),
            );
          }
          pixels[o] = color;
        }

      // Delays are whole hundredths of a second. Carry the rounding, so the length stays right.
      const at = (n) => Math.round(n * frameSeconds * 100);
      const delay = at(index + 1) - at(index);
      index++;
      write([0x21, 0xf9, 4, (transparent ? 2 : 1) << 2 | 1, ...word(delay), clear, 0]);
      write([0x2c, ...word(left), ...word(top), ...word(w), ...word(h), 0x87]);
      const table = new Uint8Array(768);
      palette.forEach((color, k) => table.set(color, k * 3));
      write(table);
      compress(pixels, write);
      const size = parts.reduce((sum, part) => sum + part.length, 0);
      const frame = new Uint8Array(size);
      let offset = 0;
      for (const part of parts) {
        frame.set(part, offset);
        offset += part.length;
      }
      return frame;
    },
  };
}
