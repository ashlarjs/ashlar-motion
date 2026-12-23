// Runs inside the video page during `ashlar-motion check`.
{
  const canvas = new OffscreenCanvas(1, 1);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  /** Any CSS color as [red, green, blue, alpha], or nothing for a gradient. */
  function rgba(color) {
    if (!CSS.supports("color", color)) return;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  }

  /** Every piece of text on screen that has some visible part. */
  function texts() {
    const { width, height } = window.__ashlarMotion.config;
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.data.replace(/\s+/g, " ").trim();
      const element = node.parentElement;
      if (!text || !element || element.closest("script, style, title, desc, defs")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0);
      if (boxes.length === 0) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== "visible") continue;
      let left = Math.min(...boxes.map((box) => box.left));
      let right = Math.max(...boxes.map((box) => box.right));
      let top = Math.min(...boxes.map((box) => box.top));
      let bottom = Math.max(...boxes.map((box) => box.bottom));
      const line = Math.min(...boxes.map((box) => box.height));

      let opacity = 1;
      const view = { left: 0, top: 0, right: width, bottom: height };
      for (let at = element; at && at !== document.body; at = at.parentElement) {
        const own = getComputedStyle(at);
        opacity *= Number(own.opacity);
        if (own.overflowX === "visible" && own.overflowY === "visible") continue;
        if (at instanceof SVGElement && at.ownerSVGElement) continue;
        const box = at.getBoundingClientRect();
        if (own.overflowX !== "visible") {
          view.left = Math.max(view.left, box.left);
          view.right = Math.min(view.right, box.right);
        }
        if (own.overflowY !== "visible") {
          view.top = Math.max(view.top, box.top);
          view.bottom = Math.min(view.bottom, box.bottom);
        }
      }
      // Hidden, or only there for screen readers.
      if (view.right - view.left <= 2 || view.bottom - view.top <= 2) continue;
      if (right <= view.left || left >= view.right || bottom <= view.top || top >= view.bottom) continue;
      // A line box is taller than its letters.
      top += line * 0.18;
      bottom -= line * 0.18;
      const svg = element instanceof SVGElement;
      const color = rgba(svg ? style.fill : style.webkitTextFillColor);
      const matrix = svg ? element.getScreenCTM() : undefined;
      const size = parseFloat(style.fontSize);
      const scale = matrix ? Math.hypot(matrix.c, matrix.d) : scaleOf(element);
      found.push({
        ...{ text, left, right, top, bottom, opacity },
        cut: {
          left: Math.max(0, view.left - left),
          right: Math.max(0, right - view.right),
          top: Math.max(0, view.top - top),
          bottom: Math.max(0, bottom - view.bottom),
        },
        size: size * scale,
        room: view.right - view.left,
        color: color && color[3] > 0 && style.backgroundClip !== "text" ? color : undefined,
        node,
      });
    }
    return found;
  }
  /** How much transforms enlarge an element. */
  function scaleOf(element) {
    const own = element.offsetHeight;
    return own ? element.getBoundingClientRect().height / own : 1;
  }

  const luminance = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  async function pixels(png) {
    const bytes = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const picture = await createImageBitmap(bytes);
    const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d", {
      willReadFrequently: true,
    });
    context.drawImage(picture, 0, 0);
    return context.getImageData(0, 0, picture.width, picture.height);
  }

  let hidden = [];
  window.__ashlarMotionCheck = {
    texts: () => texts().map(({ node, color, ...rest }) => rest),
    /** Make the letters disappear, and keep everything behind them. */
    hide() {
      for (const { node } of texts()) {
        const element = node.parentElement;
        const name = element instanceof SVGElement ? "fill" : "-webkit-text-fill-color";
        hidden.push([element, name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]);
        element.style.setProperty(name, "transparent", "important");
      }
    },
    /** Contrast of each text with the picture behind it, and put the letters back. */
    async contrast(png) {
      for (const [element, name, value, priority] of hidden.reverse())
        element.style.setProperty(name, value, priority);
      hidden = [];
      const { data, width, height } = await pixels(png);
      return texts().map(({ color, opacity, left, right, top, bottom }) => {
        if (!color) return null;
        const values = [];
        for (let i = 0; i < 12; i++)
          for (let j = 0; j < 5; j++) {
            const x = Math.round(left + ((i + 0.5) / 12) * (right - left));
            const y = Math.round(top + ((j + 0.5) / 5) * (bottom - top));
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            const at = (y * width + x) * 4;
            const behind = [data[at], data[at + 1], data[at + 2]];
            const share = color[3] * opacity;
            const front = behind.map((value, k) => color[k] * share + value * (1 - share));
            const [a, b] = [luminance(front), luminance(behind)].sort((a, b) => b - a);
            values.push((a + 0.05) / (b + 0.05));
          }
        if (values.length === 0) return null;
        // The harder quarter decides: text can cross a light and a dark part.
        return values.sort((a, b) => a - b)[Math.floor(values.length / 4)];
      });
    },
    /** Whether a picture is one flat color. */
    async flat(png) {
      const { data } = await pixels(png);
      for (let i = 4; i < data.length; i += 4)
        for (let k = 0; k < 3; k++) if (Math.abs(data[i + k] - data[k]) > 6) return false;
      return true;
    },
    /** The share of pixels that differ between two pictures of the same frame. */
    async difference(first, second) {
      const [a, b] = await Promise.all([pixels(first), pixels(second)]);
      let count = 0;
      for (let i = 0; i < a.data.length; i += 4)
        if ([0, 1, 2].some((k) => Math.abs(a.data[i + k] - b.data[i + k]) > 24)) count++;
      return count / (a.data.length / 4);
    },
  };
}
