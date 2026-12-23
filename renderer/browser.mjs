import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const windows = ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"]
  .map((name) => process.env[name])
  .filter(Boolean)
  .map((root) => join(root, "Google/Chrome/Application/chrome.exe"));
const mac = "Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const names = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "chrome"];

export function findBrowser(explicit = process.env.ASHLAR_MOTION_BROWSER) {
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`No browser at ${explicit}`);
    return explicit;
  }
  const onPath = (process.env.PATH ?? "")
    .split(delimiter)
    .flatMap((dir) => names.map((name) => join(dir, name)));
  const found = [join("/", mac), join(homedir(), mac), ...windows, ...onPath].find((path) =>
    existsSync(path),
  );
  if (!found)
    throw new Error("Chrome was not found. Install it, or set ASHLAR_MOTION_BROWSER to its path.");
  return found;
}

/** Start a private headless Chrome and talk to it over a pipe, so no debugging port is open. */
export async function launch(executable) {
  const profile = await mkdtemp(join(tmpdir(), "ashlar-motion-"));
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--hide-scrollbars",
      // Capture as fast as frames are ready, not at the speed of a display.
      "--disable-gpu-vsync",
      "--disable-frame-rate-limit",
      "--mute-audio",
      "--force-color-profile=srgb",
      // Colored text edges suit one kind of screen, not a video.
      "--disable-lcd-text",
      "--font-render-hinting=none",
      // Captured pages share one browser, and only one of them can be in front.
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      // Chrome refuses to start its sandbox as root, which is common in containers.
      ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] },
  );
  const [, , stderr, input, output] = child.stdio;
  let log = "";
  stderr.on("data", (chunk) => (log = (log + chunk).slice(-4000)));

  let nextId = 0,
    closed;
  const calls = new Map();
  const listeners = new Set();
  function fail(error) {
    closed ??= error;
    for (const { reject } of calls.values()) reject(closed);
    calls.clear();
  }
  child.on("error", fail);
  child.on("exit", (code) => fail(new Error(`Chrome closed (code ${code}).\n${log}`)));
  input.on("error", fail);
  let parts = [];
  output.on("data", (chunk) => {
    let start = 0,
      end;
    while ((end = chunk.indexOf(0, start)) !== -1) {
      parts.push(chunk.subarray(start, end));
      receive(JSON.parse(Buffer.concat(parts).toString()));
      parts = [];
      start = end + 1;
    }
    if (start < chunk.length) parts.push(chunk.subarray(start));
  });
  function receive(message) {
    if (!message.id) return listeners.forEach((listener) => listener(message));
    const call = calls.get(message.id);
    calls.delete(message.id);
    if (message.error) call?.reject(new Error(`${call.method}: ${message.error.message}`));
    else call?.resolve(message.result);
  }
  function send(method, params = {}, sessionId) {
    if (closed) return Promise.reject(closed);
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      calls.set(id, { resolve, reject, method });
      input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }

  async function openPage(url, { viewport, script, onError } = {}) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: true });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    let loaded;
    const load = new Promise((resolve) => (loaded = resolve));
    listeners.add((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === "Page.loadEventFired") loaded();
      if (message.method === "Runtime.exceptionThrown")
        onError?.(describe(message.params.exceptionDetails));
    });
    await Promise.all([call("Page.enable"), call("Runtime.enable")]);
    if (viewport)
      await call("Emulation.setDeviceMetricsOverride", { mobile: false, ...viewport });
    if (script) await call("Page.addScriptToEvaluateOnNewDocument", { source: script });
    const { errorText } = await call("Page.navigate", { url });
    if (errorText) throw new Error(`Could not open the page: ${errorText}`);
    await load;
    return {
      call,
      /** Run a function in the page with JSON arguments, and return its JSON result. */
      async run(fn, ...args) {
        const { result, exceptionDetails } = await call("Runtime.evaluate", {
          expression: `(${fn})(...${JSON.stringify(args)})`,
          awaitPromise: true,
          returnByValue: true,
        });
        if (exceptionDetails) throw new Error(describe(exceptionDetails));
        return result.value;
      },
    };
  }

  async function close() {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      send("Browser.close").catch(() => {});
      const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
      await exited;
      clearTimeout(timer);
    }
    // A helper that outlives a killed Chrome holds these open, and Node would wait for it.
    for (const stream of child.stdio) stream?.destroy();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  return { openPage, close };
}

const describe = ({ exception, text }) =>
  (exception?.description ?? exception?.value ?? text).toString().replace(/^Error: /, "");
