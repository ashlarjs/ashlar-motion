// Builds dist/ for npm: modules with JSX for Solid's Vite plugin, and a compiled browser build.
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";

const editorOnly = process.argv.includes("--editor");
const root = fileURLToPath(new URL("..", import.meta.url));
const typescript = dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
const solidBuild = { configFile: false, logLevel: "warn", plugins: [solid()] };
if (!editorOnly) await rm(join(root, "dist"), { recursive: true, force: true });
if (!editorOnly) execFileSync(process.execPath, [join(typescript, "bin/tsc"), "-p", "tsconfig.package.json"], {
  cwd: root,
  stdio: "inherit",
});
if (!editorOnly) await build({
  root,
  ...solidBuild,
  build: {
    outDir: "dist/browser",
    minify: false,
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "index.js" },
    rollupOptions: { external: [/^solid-js/, /^@solidjs\//, "mediabunny"] },
  },
});
// The visual editor, a finished page that `ashlar-motion edit` serves.
await build({
  root: join(root, "editor"),
  ...solidBuild,
  base: "./",
  build: { outDir: join(root, "dist/editor"), emptyOutDir: true },
});
