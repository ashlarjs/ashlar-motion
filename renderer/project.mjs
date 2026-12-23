import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The project's own Vite: its module and its command. */
export async function findVite(root) {
  const require = createRequire(join(root, "package.json"));
  let manifest;
  try {
    manifest = require.resolve("vite/package.json");
  } catch {
    throw new Error("Vite was not found. Add it to the project: pnpm add -D vite");
  }
  const { exports, bin } = JSON.parse(await readFile(manifest, "utf8"));
  const entry = exports["."];
  const module = join(dirname(manifest), entry.default ?? entry.import?.default ?? entry);
  return {
    module: pathToFileURL(module),
    cli: join(dirname(manifest), typeof bin === "string" ? bin : bin.vite),
  };
}

/** Call `use` with a built folder. A folder with source code is built first, in a temporary place. */
export async function withBuilt(input, signal, use) {
  const root = resolve(input);
  const page = await readFile(join(root, "index.html"), "utf8").catch(() => {
    throw new Error(`No index.html in ${input}.`);
  });
  // A built page loads .js files; only source loads TypeScript or JSX.
  if (!/<script[^>]+src=["'][^"']+\.(tsx?|jsx)["']/i.test(page)) return use(root);
  const { cli } = await findVite(root);
  const built = await mkdtemp(join(tmpdir(), "ashlar-motion-build-"));
  try {
    await build(cli, root, built, signal);
    return await use(built);
  } finally {
    await rm(built, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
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
