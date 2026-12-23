import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { extname, join, resolve, sep } from "node:path";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".wasm": "application/wasm",
};

/**
 * Serve a built video on this computer only. `internal` handles the renderer's own requests,
 * which live under a random path that the video cannot guess.
 */
export async function serve(directory, internal) {
  const root = resolve(directory);
  const secret = `/${randomUUID()}/`;
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (path.startsWith(secret))
        return await internal(path.slice(secret.length), request, response);
      const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
      if (!file.startsWith(root + sep)) return response.writeHead(403).end();
      await sendFile(file, request, response);
    } catch (error) {
      if (response.headersSent) return response.destroy();
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
    }
  });
  await new Promise((done, reject) => {
    server.once("error", reject).listen(0, "127.0.0.1", done);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    page: `${origin}/`,
    internal: origin + secret,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

export async function sendFile(file, request, response) {
  const info = await stat(file);
  if (!info.isFile()) return response.writeHead(404).end();
  const headers = {
    "content-type": types[extname(file).toLowerCase()] ?? "application/octet-stream",
    "accept-ranges": "bytes",
  };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = Math.min(range?.[2] ? Number(range[2]) : Infinity, info.size - 1);
  if (range && start > end)
    return response.writeHead(416, { "content-range": `bytes */${info.size}` }).end();
  headers["content-length"] = end - start + 1;
  if (range) headers["content-range"] = `bytes ${start}-${end}/${info.size}`;
  response.writeHead(range ? 206 : 200, headers);
  if (info.size === 0) return response.end();
  createReadStream(file, { start, end })
    .on("error", () => response.destroy())
    .pipe(response);
}

export async function sendText(file, type, response) {
  response.writeHead(200, { "content-type": type }).end(await readFile(file));
}
