import test from "node:test";
import assert from "node:assert/strict";
import { captionAt, groupWords, parseCaptions } from "../src/captions.ts";
import { fade, push, slide, wipe, zoom } from "../src/transitions.ts";

test("reads SRT with Windows line ends, tags and two-line captions", () => {
  const srt =
    "\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n01:00:03,040 --> 01:00:04,000\r\nTom &amp; Ada\r\n";
  assert.deepEqual(parseCaptions(srt), [
    { text: "Hello\nthere", start: 1, end: 2.5 },
    { text: "Tom & Ada", start: 3603.04, end: 3604 },
  ]);
});
test("reads WebVTT with notes, settings and word times", () => {
  const vtt =
    "WEBVTT\n\nNOTE skip me\n\nintro\n00:01.000 --> 00:03.000 align:start\nOne <00:01.500>two <00:02.250>three\n";
  assert.deepEqual(parseCaptions(vtt), [
    {
      text: "One two three",
      start: 1,
      end: 3,
      words: [
        { text: "One ", start: 1, end: 1.5 },
        { text: "two ", start: 1.5, end: 2.25 },
        { text: "three", start: 2.25, end: 3 },
      ],
    },
  ]);
});
test("groups words by length, pause and sentence", () => {
  const say = (list) => list.map(([text, start]) => ({ text, start, end: start + 0.3 }));
  const lines = (list, options) => groupWords(say(list), options).map(({ text }) => text);
  const words = [[" Make", 0], [" it", 0.3], [" move.", 0.6], [" Then", 0.9], [" stop", 3]];
  assert.deepEqual(lines(words), ["Make it move.", "Then", "stop"]);
  assert.deepEqual(lines(words.slice(0, 3), { maxCharacters: 8 }), ["Make it", "move."]);
  assert.deepEqual(lines([["影", 0], ["片", 0.3]]), ["影片"]);
  const [first] = groupWords(say(words));
  assert.equal(first.words.map(({ text }) => text).join(""), first.text);
});
test("captions end when the next one starts", () => {
  const captions = parseCaptions("00:00.000 --> 00:01.000\na\n\n00:01.000 --> 00:02.000\nb\n");
  assert.deepEqual(
    [0, 0.99, 1, 2].map((time) => captionAt(captions, time)?.text),
    ["a", "a", "b", undefined],
  );
});
test("transitions start hidden and end in place", () => {
  assert.deepEqual([fade().enter(0), fade().enter(1)], [{ opacity: "0" }, { opacity: "1" }]);
  assert.equal(slide({ from: "left" }).enter(0).transform, "translate(-100%, 0)");
  assert.equal(slide({ from: "bottom" }).enter(1).transform, "translate(0, 0%)");
  assert.equal(push().exit(1).transform, "translate(-100%, 0)");
  assert.equal(wipe().enter(0)["clip-path"], "inset(0% 0% 0% 100%)");
  assert.equal(wipe({ from: "top" }).enter(0)["clip-path"], "inset(0% 0% 100% 0%)");
  assert.equal(wipe().enter(1)["clip-path"], "inset(0% 0% 0% 0%)");
  assert.deepEqual(zoom().enter(1), { opacity: "1", transform: "scale(1)" });
});
