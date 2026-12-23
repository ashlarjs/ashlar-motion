import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { render } from "./index.mjs";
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
  const require = createRequire(join(root, "package.json"));
  let vitePackage;
  try {
    vitePackage = require.resolve("vite/package.json");
  } catch {
    throw new Error("Vite was not found. Add it to the project: pnpm add -D vite");
  }
  const { exports, bin } = JSON.parse(await readFile(vitePackage, "utf8"));
  const entry = exports["."];
  const { createServer } = await import(
    pathToFileURL(join(dirname(vitePackage), entry.default ?? entry.import?.default ?? entry))
  );
  const cli = join(dirname(vitePackage), typeof bin === "string" ? bin : bin.vite);

  const editsFile = join(root, "edits.json");
  const name = basename(root);
  let written;
  let exporting = false;

  async function save(edits) {
    if (typeof edits !== "object" || edits === null || Array.isArray(edits))
      throw new Error("Expected an object");
    if (!existsSync(editsFile)) throw new Error("There is no edits.json next to index.html");
    written = `${JSON.stringify(edits, null, 2)}\n`;
    await writeFile(`${editsFile}.partial`, written);
    await rename(`${editsFile}.partial`, editsFile);
  }

  async function exportVideo({ format, scale }, signal, report) {
    if (!formats.includes(format)) throw new Error("Unknown format");
    const built = await mkdtemp(join(tmpdir(), "ashlar-motion-build-"));
    try {
      await build(cli, root, built, signal);
      let file;
      for (let n = 1; !file || existsSync(file); n++)
        file = join(root, "renders", `${name}${n > 1 ? `-${n}` : ""}.${format}`);
      const result = await render({
        ...{ input: built, output: file, scale, browser, signal },
        onProgress: (done, total) => report({ done, total }),
      });
      report({ file: basename(file), ms: Math.round(result.ms) });
    } finally {
      await rm(built, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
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
    if (exporting) return json(response, { error: "Another export is running" }, 409);
    exporting = true;
    const stop = new AbortController();
    response.on("close", () => stop.abort(new Error("Cancelled")));
    response.writeHead(200, { "content-type": "application/x-ndjson" });
    const report = (line) => response.writable && response.write(`${JSON.stringify(line)}\n`);
    try {
      await exportVideo(body, stop.signal, report);
    } catch (error) {
      report({ error: error.message });
    } finally {
      exporting = false;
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
          if (resolve(file) === editsFile && (await read()) === written) return [];
        },
      },
    ],
  });
  await server.listen();
  const { port: actual } = server.httpServer.address();
  return { url: `http://127.0.0.1:${actual}${base}`, close: () => server.close() };
}

function json(response, value, status = 200) {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}

/** Build in a process of its own: the editor's server runs in development mode. */
function build(cli, root, output, signal) {
  return new Promise((done, reject) => {
    const args = [cli, "build", root, "--base", "./", "--outDir", output, "--emptyOutDir"];
    const child = spawn(process.execPath, args, {
      ...{ cwd: root, signal, stdio: ["ignore", "ignore", "pipe"] },
      env: { ...process.env, NODE_ENV: "production" },
    });
    let log = "";
    child.stderr.on("data", (chunk) => (log = (log + chunk).slice(-2000)));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? done() : reject(new Error(`The video did not build.\n${log.trim()}`)),
    );
  });
}
