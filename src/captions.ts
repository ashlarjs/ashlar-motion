/** Times are in seconds. */
export type CaptionWord = { text: string; start: number; end: number };
export type Caption = { text: string; start: number; end: number; words?: CaptionWord[] };

const stamp = String.raw`(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;
const timing = new RegExp(String.raw`^\s*${stamp}\s+-->\s+${stamp}`);
const inline = new RegExp(`<${stamp}>`);

function seconds([hours = "0", minutes, rest, fraction]: (string | undefined)[]) {
  return (
    Number(hours) * 3600 + Number(minutes) * 60 + Number(rest) + Number(`0.${fraction}`)
  );
}
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: "\u00a0", quot: '"' };
const plain = (text: string) =>
  text
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|nbsp|quot);/g, (_, name: string) => entities[name]!);

/** Read SRT or WebVTT. Word times inside WebVTT cues, such as `<00:01.500>`, become `words`. */
export function parseCaptions(file: string): Caption[] {
  const captions: Caption[] = [];
  const blocks = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => timing.test(line));
    if (at === -1) continue; // A header, note or style block.
    const match = timing.exec(lines[at]!)!;
    const start = seconds(match.slice(1, 5));
    const end = seconds(match.slice(5, 9));
    const body = lines.slice(at + 1).join("\n").trim();
    const text = plain(body);
    if (!text.trim() || !(end > start)) continue;
    captions.push({ text, start, end, ...(inline.test(body) && { words: words(body, start, end) }) });
  }
  return captions.sort((a, b) => a.start - b.start);
}

function words(body: string, start: number, end: number) {
  // Splitting on a pattern with four groups puts them between the pieces of text.
  const parts = body.split(inline);
  const result: CaptionWord[] = [];
  for (let i = 0, from = start; i < parts.length; i += 5) {
    const to = i + 5 < parts.length ? seconds(parts.slice(i + 1, i + 5)) : end;
    const text = plain(parts[i]!);
    if (text.trim()) result.push({ text, start: from, end: to });
    from = to;
  }
  return result;
}

/** Turn word timings, such as a speech transcript, into captions of a readable length. */
export function groupWords(
  transcript: readonly CaptionWord[],
  { maxCharacters = 32, maxGap = 0.8 }: { maxCharacters?: number; maxGap?: number } = {},
): Caption[] {
  const captions: (Caption & { words: CaptionWord[] })[] = [];
  for (const word of transcript) {
    const text = word.text.trim();
    if (!text) continue;
    const open = captions.at(-1);
    // Languages without spaces mark no gap between words, so keep the transcript's own spacing.
    const spaced = /^\s/.test(word.text) ? ` ${text}` : text;
    const fits = open && open.text.length + spaced.length <= maxCharacters;
    if (fits && word.start - open.end <= maxGap && !/[.!?。！？]$/.test(open.text)) {
      open.text += spaced;
      open.end = word.end;
      open.words.push({ ...word, text: spaced });
    } else {
      captions.push({ text, start: word.start, end: word.end, words: [{ ...word, text }] });
    }
  }
  return captions;
}

/** The caption on screen at a time. When two overlap, the later one wins. */
export function captionAt(captions: readonly Caption[], time: number) {
  return captions.findLast((caption) => time >= caption.start && time < caption.end);
}
