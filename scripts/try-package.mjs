// Packs the package, installs it in a new project, type-checks a video and renders it. Then does
// what the skill tells an AI tool to do, with a project made by `ashlar-motion new`.
import { execSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { devDependencies, packageManager } = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);
const project = await mkdtemp(join(tmpdir(), "ashlar-motion-package-"));
/** Start the installed editor, and load its page and the video in it. */
async function openEditor() {
  const command = join(project, "node_modules/@ashlarjs/motion/bin/ashlar-motion.mjs");
  const editor = spawn(process.execPath, [command, "edit", "."], {
    ...{ cwd: project, stdio: ["ignore", "pipe", "inherit"] },
  });
  try {
    const url = await new Promise((resolve, reject) => {
      editor.on("exit", (code) => reject(new Error(`The editor stopped (${code})`)));
      let text = "";
      editor.stdout.on("data", (chunk) => {
        const found = /Editor: (\S+)\s/.exec((text += chunk));
        if (found) resolve(found[1]);
      });
    });
    for (const address of [url, new URL("/", url), new URL("/main.tsx", url)]) {
      const { status } = await fetch(address);
      if (status !== 200) throw new Error(`${address} answered ${status}`);
    }
  } finally {
    const stopped = new Promise((resolve) => editor.once("close", resolve));
    editor.kill();
    await stopped;
  }
}
const run = (command, cwd = project) => execSync(command, { cwd, stdio: "inherit" });
try {
  await mkdir(join(project, "packed"));
  run(`pnpm pack --pack-destination "${join(project, "packed")}"`, root);
  const [tarball] = await readdir(join(project, "packed"));
  const pick = (...names) => Object.fromEntries(names.map((name) => [name, devDependencies[name]]));
  const files = {
    "package.json": JSON.stringify({
      private: true,
      type: "module",
      packageManager,
      dependencies: {
        "@ashlarjs/motion": `file:./packed/${tarball}`,
        ...pick("solid-js", "@solidjs/web"),
      },
      devDependencies: pick("@solidjs/vite-plugin", "typescript", "vite"),
    }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        ...{ target: "ES2023", module: "ESNext", moduleResolution: "bundler", strict: true },
        ...{ noEmit: true, jsx: "preserve", jsxImportSource: "@solidjs/web", types: [] },
      },
      include: ["*.tsx"],
    }),
    "vite.config.js": `import solid from "@solidjs/vite-plugin";
export default { base: "./", plugins: [solid()] };`,
    "index.html": `<!doctype html><script type="module" src="./main.tsx"></script>`,
    "main.tsx": `import { Captions, defineVideo, interpolate, startVideo, useCurrentFrame } from "@ashlarjs/motion";
function Bar() {
  const frame = useCurrentFrame();
  return <div style={{ height: "90px", background: "#f60", width: \`\${interpolate(frame(), [0, 9], [0, 160])}px\` }} />;
}
startVideo(defineVideo({ fps: 10, width: 160, height: 90, durationInFrames: 10 }, () => (
  <><Bar /><Captions captions={[{ text: "Hi", start: 0, end: 1 }]} /></>
)));`,
    "render.js": `import { render } from "@ashlarjs/motion/renderer";
const { frames } = await render({ input: "dist", output: "node.png", frame: 9 });
if (frames !== 1) throw new Error("Expected one frame");`,
  };
  for (const [name, text] of Object.entries(files)) await writeFile(join(project, name), text);
  run("pnpm install --no-frozen-lockfile");
  run("pnpm exec tsc");
  run("pnpm exec vite build");
  run("pnpm exec ashlar-motion render dist video.mp4");
  run("node render.js");
  await openEditor();
  for (const name of ["video.mp4", "node.png"])
    if ((await stat(join(project, name))).size === 0) throw new Error(`${name} is empty`);
  const made = join(project, "made");
  run("pnpm exec ashlar-motion new made --size tall");
  const manifest = JSON.parse(await readFile(join(made, "package.json"), "utf8"));
  manifest.dependencies["@ashlarjs/motion"] = `file:../packed/${tarball}`;
  await writeFile(join(made, "package.json"), JSON.stringify({ ...manifest, packageManager }));
  run("pnpm install --no-frozen-lockfile --ignore-workspace", made);
  run("pnpm run check", made);
  run("pnpm exec ashlar-motion render . renders/frame.png --frame 60", made);
  const guide = join(made, "node_modules/@ashlarjs/motion/skills/ashlar-motion/SKILL.md");
  const samples = [...(await readFile(guide, "utf8")).matchAll(/```tsx\n([\s\S]*?)```/g)];
  const scenes = samples.map(([, code]) => code).find((code) => code.includes("export const scenes"));
  await writeFile(join(made, "scenes.tsx"), scenes);
  run("pnpm run check", made);
  console.log("The packed package installs, type-checks, renders, opens the editor and starts a project.");
} finally {
  if (process.env.KEEP) console.log(project);
  else await rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
