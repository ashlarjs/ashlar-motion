import { existsSync } from "node:fs";
import { readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "./index.mjs";
import { findVite } from "./project.mjs";
import { sendFile } from "./server.mjs";

const app = fileURLToPath(new URL("../dist/editor", import.meta.url));
const base = "/__motion/";
const formats = ["mp4", "webm", "mov", "gif"];

/**
 * Open a video folder in the editor, on this computer only. The folder is served by the project's
 * own Vite, and changes are saved in its `edits.json`.
 *
 * @param {{ input: string, port?: number, browser?: string }} options
 */
export async function edit({ input, port, browser }) {
  const root = await realpath(resolve(input)).catch(() => resolve(input));
  await stat(join(root, "index.html")).catch(() => {
    throw new Error(`No index.html in ${input}.`);
  });
  if (!existsSync(join(app, "index.html"))) throw new Error("The editor is not built.");
  const { createServer } = await import((await findVite(root)).module);

  const editsFile = join(root, "edits.json");
  const name = basename(root);
  let written;
  /** What the file held when Vite last reported a change. */
  let noticed;
  let look;
  /** The export that runs now: its stop signal, and a promise for when it has cleaned up. */
  let running;

  async function save(edits) {
    if (typeof edits !== "object" || edits === null || Array.isArray(edits))
      throw new Error("Expected an object");
    if (!existsSync(editsFile)) throw new Error("There is no edits.json next to index.html");
    written = `${JSON.stringify(edits, null, 2)}\n`;
    await writeFile(`${editsFile}.partial`, written);
    await rename(`${editsFile}.partial`, editsFile);
    // Vite reports two changes within 50 ms as one, so an outside change right after this one
    // would be missed. Look again a little later.
    clearTimeout(look);
    look = setTimeout(async () => {
      const now = await readFile(editsFile, "utf8").catch(() => written);
      if (now !== written && now !== noticed) server.watcher.emit("change", editsFile);
    }, 200);
  }

  async function exportVideo({ format, scale }, signal, report) {
    if (!formats.includes(format)) throw new Error("Unknown format");
    let file;
    for (let n = 1; !file || existsSync(file); n++)
      file = join(root, "renders", `${name}${n > 1 ? `-${n}` : ""}.${format}`);
    const result = await render({
      ...{ input: root, output: file, scale, browser, signal },
      onProgress: (done, total) => report({ done, total }),
    });
    report({ file: basename(file), ms: Math.round(result.ms) });
  }

  async function handle(request, response) {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname).slice(1);
    if (request.method === "GET") {
      if (path === "video") return json(response, { name, editable: existsSync(editsFile) });
      const folder = path.startsWith("renders/") ? root : app;
      const file = join(folder, path || "index.html");
      if (!file.startsWith(folder + sep)) return response.writeHead(403).end();
      return sendFile(file, request, response);
    }
    // Other websites can send requests here too; only the editor page may change anything.
    if (request.method !== "POST" || request.headers.origin !== `http://${request.headers.host}`)
      return response.writeHead(403).end();
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (path === "edits") {
      await save(body);
      return response.writeHead(204).end();
    }
    if (path !== "export") return response.writeHead(404).end();
    // A cancelled export needs a moment to close its browser.
    while (running?.signal.aborted) await running.ended;
    if (running) return json(response, { error: "Another export is running" }, 409);
    const stop = new AbortController();
    const { promise: ended, resolve: end } = Promise.withResolvers();
    running = { signal: stop.signal, ended };
    response.on("close", () => stop.abort(new Error("Cancelled")));
    response.writeHead(200, { "content-type": "application/x-ndjson" });
    const report = (line) => response.writable && response.write(`${JSON.stringify(line)}\n`);
    try {
      await exportVideo(body, stop.signal, report);
    } catch (error) {
      report({ error: error.message });
    } finally {
      running = undefined;
      end();
      response.end();
    }
  }

  const server = await createServer({
    root,
    server: { host: "127.0.0.1", ...(port && { port, strictPort: true }) },
    clearScreen: false,
    logLevel: "warn",
    plugins: [
      {
        name: "ashlar-motion-editor",
        configureServer({ middlewares }) {
          middlewares.use(base, (request, response) =>
            handle(request, response).catch((error) => {
              if (response.headersSent) return response.destroy();
              json(response, { error: error.message }, error.code === "ENOENT" ? 404 : 400);
            }),
          );
        },
        // The editor already shows what it saved, so only an outside change reloads the video.
        async handleHotUpdate({ file, read }) {
          if (resolve(file) !== editsFile) return;
          noticed = await read();
          if (noticed === written) return [];
        },
      },
    ],
  });
  await server.listen();
  const { port: actual } = server.httpServer.address();
  return { url: `http://127.0.0.1:${actual}${base}`, close };

  function close() {
    clearTimeout(look);
    return server.close();
  }
}

function json(response, value, status = 200) {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}
