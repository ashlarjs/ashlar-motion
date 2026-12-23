// Builds dist/ for npm: modules with JSX for Solid's Vite plugin, and a compiled browser build.
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const typescript = dirname(createRequire(import.meta.url).resolve("typescript/package.json"));
await rm(join(root, "dist"), { recursive: true, force: true });
execFileSync(process.execPath, [join(typescript, "bin/tsc"), "-p", "tsconfig.package.json"], {
  cwd: root,
  stdio: "inherit",
});
await build({
  root,
  configFile: false,
  logLevel: "warn",
  plugins: [solid()],
  build: {
    outDir: "dist/browser",
    minify: false,
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "index.js" },
    rollupOptions: { external: [/^solid-js/, /^@solidjs\//, "mediabunny"] },
  },
});
