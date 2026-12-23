import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, render } from "../../renderer/index.mjs";
import { create } from "../../renderer/new.mjs";

const input = fileURLToPath(new URL("check-fixture", import.meta.url));
const command = fileURLToPath(new URL("../../bin/ashlar-motion.mjs", import.meta.url));
let folder, result;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "ashlar-motion-check-"));
  result = await check({ input, sheet: join(folder, "sheet.png") });
});
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

test("finds the one mistake in each scene, and none in the good ones", () => {
  const found = result.problems.map(({ level, type, scene }) => `${scene}: ${level} ${type}`);
  assert.deepEqual(found.sort(), [
    "Brief: warning brief",
    "Covered: warning overlap",
    "Cut: error cut-off",
    "Empty: warning empty",
    "Pale: warning contrast",
    "Shaky: error unstable",
    "Still: warning still",
    "Tiny: warning small",
  ]);
  assert.equal(result.ok, false);
});

test("names the text and the frames, inside the scene", () => {
  const cut = result.problems.find(({ type }) => type === "cut-off");
  assert.deepEqual(cut.texts, ["This runs out of the picture"]);
  assert.match(cut.message, /right/);
  assert.ok(cut.frames[0] >= 140 && cut.frames[1] < 200);
  const covered = result.problems.find(({ type }) => type === "overlap");
  assert.deepEqual(covered.texts, ["First line", "Second line"]);
});

test("draws three moments of every scene on the sheet", async () => {
  const png = await readFile(join(folder, "sheet.png"));
  assert.equal(png.readUInt32BE(16), 3 * (640 + 16) + 16);
  assert.equal(png.readUInt32BE(20), 10 * (360 + 44) + 16);
});

test("reports a frame that throws, and where", async () => {
  const { ok, problems } = await check({ input, props: { broken: true } });
  assert.equal(ok, false);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].type, "failed");
  assert.ok(problems[0].frames[0] > 30 && problems[0].frames[0] <= 45);
});

test("the command prints JSON and ends with code 1 when there is an error", () => {
  const { status, stdout } = spawnSync(process.execPath, [command, "check", input, "--json"]);
  assert.equal(status, 1);
  assert.equal(JSON.parse(stdout).config.width, 640);
});

test("renders a folder with source code", async () => {
  const output = join(folder, "frame.png");
  const { width, frames } = await render({ input, output, frame: 170 });
  assert.deepEqual([width, frames], [640, 1]);
});

test("starts a project, and leaves a folder with files alone", async () => {
  const project = join(folder, "My Video!");
  await create({ folder: project, size: "tall" });
  assert.equal(JSON.parse(await readFile(join(project, "package.json"), "utf8")).name, "my-video");
  assert.match(await readFile(join(project, "main.tsx"), "utf8"), /width: 1080, height: 1920/);
  const files = await readdir(project);
  assert.ok(files.includes(".gitignore") && files.includes("AGENTS.md"));
  assert.ok(!files.includes("gitignore") && !files.includes("package.json.txt"));
  await assert.rejects(create({ folder: project }), /not empty/);
  await assert.rejects(create({ folder: join(folder, "x"), size: "huge" }), /wide, tall or square/);
});
