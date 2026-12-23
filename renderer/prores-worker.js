import { createProResEncoder } from "./prores.js";

let context, encode;
onmessage = ({ data: { bitmap, transparent } }) => {
  const { width, height } = bitmap;
  if (!context) {
    context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    encode = createProResEncoder(width, height, transparent);
  }
  context.clearRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const frame = encode(context.getImageData(0, 0, width, height).data);
  postMessage(frame, [frame.buffer]);
};
