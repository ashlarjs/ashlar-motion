import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { edit } from "../../renderer/editor.mjs";
import { findBrowser, launch } from "../../renderer/browser.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const errors = [];
let folder, editor, browser, page;

before(async () => {
  // Next to the fixture, so that its imports still resolve.
  folder = await mkdtemp(join(here, "editor-copy-"));
  await cp(join(here, "editor-fixture"), folder, { recursive: true });
  await cp(join(here, "../../example/public/score.wav"), join(folder, "public/tone.wav"));
  editor = await edit({ input: folder });
  browser = await launch(findBrowser());
  page = await browser.openPage(editor.url, {
    viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
    onError: (error) => errors.push(error),
  });
  await until(() => document.querySelectorAll(".names button").length === 2);
  await until(() => document.querySelector(".wave canvas") !== null);
});
after(async () => {
  await browser?.close();
  await editor?.close();
  if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** Wait until a function in the page returns something true. */
async function until(check, ...args) {
  // A slow computer needs more than ten seconds for an export.
  const end = Date.now() + 90_000;
  for (;;) {
    const value = await page.run(check, ...args);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${check}\n${errors.join("\n")}`);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}
const saved = async () => JSON.parse(await readFile(join(folder, "edits.json"), "utf8"));
const settled = () =>
  until(() => document.querySelector("header [role=status]").textContent.trim() === "Saved");
const mouse = (type, x, y) =>
  page.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
async function key(name, code, modifiers = 0) {
  for (const type of ["keyDown", "keyUp"])
    await page.call("Input.dispatchKeyEvent", {
      ...{ type, key: name, code, modifiers },
      windowsVirtualKeyCode: { ArrowLeft: 37, ArrowRight: 39, KeyZ: 90, End: 35, Home: 36 }[code],
    });
}
const rect = (selector, index = 0) =>
  page.run(
    (selector, index) => document.querySelectorAll(selector)[index].getBoundingClientRect().toJSON(),
    selector,
    index,
  );
const frame = () => page.run(() => Number(document.querySelector("[data-frame]").dataset.frame));
const fill = (label, value) =>
  page.run(
    (label, value) => {
      const name = [...document.querySelectorAll("aside label")].find((l) => l.textContent === label);
      const field = document.getElementById(name.htmlFor);
      field.value = value;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    label,
    value,
  );
const names = () => page.run(() => frames.stage.document.querySelector("p")?.textContent);

test("shows scenes, captions and sound on one time scale", async () => {
  const lanes = await rect(".lanes");
  const second = await rect(".names button", 1);
  assert.ok(Math.abs(second.left - lanes.left - (15 / 35) * lanes.width) < 1);
  const caption = await rect(".captions button");
  assert.ok(Math.abs(caption.left - lanes.left - (5 / 35) * lanes.width) < 1);
  // One sound that plays four times, one after another, needs one row.
  const sounds = await page.run(() =>
    [...document.querySelectorAll(".wave")].map((row) => row.querySelectorAll("canvas").length),
  );
  assert.deepEqual(sounds, [4]);
  const third = await rect(".wave canvas", 2);
  assert.ok(Math.abs(third.left - lanes.left - (20 / 35) * lanes.width) < 1);
  const tiles = await page.run(() => frames.strip.document.querySelectorAll("[data-picture]").length);
  assert.ok(tiles > 5);
});

test("scrubs with the pointer and steps with the keyboard", async () => {
  const strip = await rect(".strip");
  const x = (at) => strip.left + ((at + 0.5) / 35) * strip.width;
  await mouse("mousePressed", x(3), strip.top + 20);
  assert.equal(await frame(), 3);
  await mouse("mouseMoved", x(25), strip.top + 20);
  await mouse("mouseReleased", x(25), strip.top + 20);
  assert.equal(await frame(), 25);
  await key("ArrowRight", "ArrowRight");
  assert.equal(await frame(), 26);
  await key("End", "End");
  assert.equal(await frame(), 34);
  await key("Home", "Home");
  assert.equal(await frame(), 0);
});

test("a setting changes the video at once, is saved, and can be undone", async () => {
  await page.run(() => document.querySelector(".names button").click());
  await fill("Words", "Good evening");
  assert.equal(await names(), "Good evening");
  await settled();
  assert.deepEqual(await saved(), {
    scenes: { opening: { settings: { words: "Good evening" } } },
  });
  await page.run(() => document.activeElement?.blur());
  await key("z", "KeyZ", 4);
  assert.equal(await names(), "Hello");
  await settled();
  assert.deepEqual(await saved(), {});
  await key("z", "KeyZ", 12);
  assert.equal(await names(), "Good evening");
  await settled();
});

test("dragging a scene's edge changes its length, within its transitions", async () => {
  const strip = await rect(".strip");
  const edge = strip.left + (15 / 35) * strip.width - 5;
  const perFrame = strip.width / 35;
  await mouse("mousePressed", edge, strip.top + 40);
  await mouse("mouseMoved", edge + 10 * perFrame, strip.top + 40);
  await mouse("mouseReleased", edge + 10 * perFrame, strip.top + 40);
  await settled();
  assert.equal((await saved()).scenes.opening.durationInFrames, 30);

  const moved = await rect(".strip");
  const from = moved.left + (25 / 45) * moved.width - 5;
  await mouse("mousePressed", from, moved.top + 40);
  await mouse("mouseMoved", 5, moved.top + 40);
  await mouse("mouseReleased", 5, moved.top + 40);
  await settled();
  assert.equal((await saved()).scenes.opening.durationInFrames, 5);
  await page.run(() => document.querySelector("header [aria-label=Undo]").click());
  await settled();
  assert.equal((await saved()).scenes.opening.durationInFrames, 30);
});

test("reads a change made to the file outside the editor", async () => {
  const next = await saved();
  next.scenes.opening.settings.words = "From the file";
  await writeFile(join(folder, "edits.json"), JSON.stringify(next));
  await until(() => frames.stage?.document.querySelector("p")?.textContent === "From the file");
  await until(() => document.querySelector("aside textarea").value === "From the file");
});

const order = () => page.run(() => [...document.querySelectorAll(".names button")].map((b) => b.textContent));

test("scenes move by dragging their name and with the keyboard", async () => {
  const before = await saved();
  const name = await rect(".names button", 0);
  const lanes = await rect(".lanes");
  await mouse("mousePressed", name.left + 10, name.top + 10);
  await mouse("mouseMoved", lanes.right - 10, name.top + 10);
  assert.equal(await page.run(() => document.querySelectorAll(".drop").length), 1);
  await mouse("mouseReleased", lanes.right - 10, name.top + 10);
  assert.deepEqual(await order(), ["Ending", "Opening"]);
  await settled();
  assert.deepEqual((await saved()).order, ["ending", "opening"]);
  // The scene that is first now has no transition, so both play in full.
  assert.equal(await page.run(() => document.querySelector("[data-length]").textContent), "0:05.00");
  assert.equal(
    await page.run(() => document.querySelector(".names [aria-pressed=true]").textContent),
    "Opening",
  );
  await key("Home", "Home");
  assert.equal(await names(), undefined);

  await page.run(() => document.querySelectorAll(".names button")[1].focus());
  await key("ArrowLeft", "ArrowLeft", 1);
  assert.deepEqual(await order(), ["Opening", "Ending"]);
  await settled();
  assert.deepEqual(await saved(), before);
  await page.run(() => document.activeElement.blur());
});

test("zooms around the playhead, draws only what is visible, and fits again", async () => {
  await key("Home", "Home");
  await key("ArrowRight", "ArrowRight");
  const playhead = async () => (await rect(".playhead")).left;
  const tiles = () => page.run(() => frames.strip.document.querySelectorAll("[data-picture]").length);
  const fitted = await rect(".lanes");
  const at = await playhead();
  const press = (label) => page.run((l) => document.querySelector(`[aria-label="${l}"]`).click(), label);
  await press("Zoom in");
  assert.ok((await rect(".lanes")).width > fitted.width);
  await press("Zoom in");
  const zoomed = await rect(".lanes");
  assert.ok(Math.abs(zoomed.width - 32 * 45) < 1, "stops at the closest zoom");
  assert.ok((await playhead()) >= fitted.left - 1 && Math.abs((await playhead()) - at) < 40);
  assert.ok((await tiles()) * 100 < 1280 + 4 * 512);
  await key("End", "End");
  assert.ok((await playhead()) < 1280, "the timeline follows the playhead");
  await press("Zoom out");
  await press("Zoom out");
  assert.ok(Math.abs((await rect(".lanes")).width - fitted.width) < 1);
});

test("a transition can be chosen, turned, removed, and reset with its scene", async () => {
  const before = await saved();
  const pick = (name) =>
    page.run((name) => {
      const options = [...document.querySelectorAll(".transitions button")];
      options.find((option) => option.textContent.endsWith(name)).click();
    }, name);
  const styles = () =>
    page.run(() => [...frames.stage.document.querySelectorAll("[style*=translate]")].length);
  await page.run(() => document.querySelectorAll(".names button")[1].click());
  await pick("Slide");
  await page.run(() => document.querySelector('[aria-label="From the top"]').click());
  await key("ArrowLeft", "ArrowLeft");
  assert.ok((await styles()) > 0, "the scene moves in");
  await settled();
  assert.deepEqual((await saved()).scenes.ending.transition, { type: "slide", from: "top" });
  await pick("Cut");
  await settled();
  assert.deepEqual((await saved()).scenes.ending.transition, { type: "none" });
  assert.equal(await page.run(() => document.querySelector("[data-length]").textContent), "0:05.00");
  await page.run(() => document.querySelector("aside .title button").click());
  await settled();
  assert.deepEqual(await saved(), before);
});

test("scenes move by dragging them in the list", async () => {
  const before = await saved();
  const row = await rect(".row", 0);
  await mouse("mousePressed", row.right - 20, row.top + 20);
  await mouse("mouseMoved", row.right - 20, row.top + 20 + row.height);
  await mouse("mouseReleased", row.right - 20, row.top + 20 + row.height);
  assert.deepEqual(await order(), ["Ending", "Opening"]);
  await page.run(() => document.querySelector("header [aria-label=Undo]").click());
  assert.deepEqual(await order(), ["Opening", "Ending"]);
  await settled();
  assert.deepEqual(await saved(), before);
});

test("playback stops at the end when loop is off, and starts again from there", async () => {
  const press = (label) => page.run((l) => document.querySelector(`[aria-label="${l}"]`).click(), label);
  await press("Loop");
  await key("End", "End");
  await key("ArrowLeft", "ArrowLeft");
  await press("Play");
  await until(() => document.querySelector(".play").getAttribute("aria-label") === "Play");
  assert.equal(await frame(), 44);
  await press("Play");
  await until(() => Number(document.querySelector("[data-frame]").dataset.frame) < 20);
  await press("Pause");
  await press("Loop");
});

test("exports the edited video", async () => {
  await page.run(() => {
    document.querySelector("header .primary").click();
    document.querySelector("dialog .primary").click();
  });
  await until(() => /ready|Export$/.test(document.querySelector("dialog h2").textContent));
  assert.equal(
    await page.run(() => document.querySelector("dialog").textContent.includes("is ready")),
    true,
    await page.run(() => document.querySelector("dialog").textContent),
  );
  const [file] = await readdir(join(folder, "renders"));
  const input = new Input({
    source: new BufferSource(await readFile(join(folder, "renders", file))),
    formats: ALL_FORMATS,
  });
  const track = await input.getPrimaryVideoTrack();
  assert.equal((await track.computePacketStats()).packetCount, 45);
  const link = await page.run(async () => (await fetch(document.querySelector("dialog a").href)).status);
  assert.equal(link, 200);
});

test("a cancelled export leaves no file, and another can start", async () => {
  await page.run(() => document.querySelector("dialog").close());
  await until(() => document.querySelector("dialog h2").textContent === "Export");
  await page.run(() => {
    document.querySelector("header .primary").click();
    document.querySelector("dialog .primary").click();
  });
  await until(() => document.querySelector("dialog h2").textContent === "Exporting");
  await page.run(() => document.querySelector("dialog .plain").click());
  await until(() => document.querySelector("dialog h2").textContent === "Export");
  const end = Date.now() + 90_000;
  let answer;
  do {
    await new Promise((resolve) => setTimeout(resolve, 200));
    answer = await fetch(`${editor.url}export`, {
      method: "POST",
      headers: { origin: new URL(editor.url).origin },
      body: JSON.stringify({ format: "nonsense" }),
    });
  } while (answer.status === 409 && Date.now() < end);
  assert.match(await answer.text(), /Unknown format/);
  assert.equal((await readdir(join(folder, "renders"))).length, 1);
});

test("refuses requests from other websites and paths outside its folders", async () => {
  const before = await readFile(join(folder, "edits.json"), "utf8");
  for (const headers of [{}, { origin: "https://example.com" }, { origin: "null" }]) {
    const answer = await fetch(`${editor.url}edits`, { method: "POST", headers, body: "{}" });
    assert.equal(answer.status, 403);
  }
  assert.equal(await readFile(join(folder, "edits.json"), "utf8"), before);
  const outside = await fetch(`${editor.url}renders/..%2f..%2f..%2f..%2fpackage.json`);
  assert.notEqual(outside.status, 200);
});

test("ran without page errors", () => assert.deepEqual(errors, []));
