import { describe, expect, test } from "bun:test";
import {
  decodeSubtitleFile,
  MAX_SUBTITLE_CUE_BYTES,
  MAX_SUBTITLE_CUE_CHARACTERS,
  MAX_SUBTITLE_CUES,
  parseSrt,
  parseSrtDocument,
} from "../../src/modules/subtitle-imports/subtitle-parser";

describe("SRT parser", () => {
  test("keeps cue order, multiline text, timestamps, and cleans markup", () => {
    const cues = parseSrt(`\uFEFF1\r
00:00:01,000 --> 00:00:02,500\r
<i>Hello</i> &amp; welcome\r
\r
1\r
00:00:03.000 --> 00:00:04.000\r
Second line\r
third line\r
\r
3\r
00:00:05,000 --> 00:00:04,000\r
Broken cue\r
\r
4\r
not a timestamp\r
\r
5\r
00:00:06,000 --> 00:00:07,000\r
   [MUSIC]   \r
`);

    expect(cues).toEqual([
      { position: 0, startMs: 1_000, endMs: 2_500, text: "Hello & welcome" },
      { position: 1, startMs: 3_000, endMs: 4_000, text: "Second line\nthird line" },
      { position: 2, startMs: 6_000, endMs: 7_000, text: "[MUSIC]" },
    ]);
  });

  test("does not guess that a watermark or long cue is non-dialogue", () => {
    const cues = parseSrt(`1
00:00:01,000 --> 00:08:01,000
Telegram : CineValhalla

2
00:08:02,000 --> 00:08:03,000
What?
`);

    expect(cues).toHaveLength(2);
    expect(cues[0]?.text).toBe("Telegram : CineValhalla");
    expect(cues[0]?.endMs).toBe(481_000);
  });

  test("strips ASS overrides, decodes numeric entities, and collapses spaces", () => {
    const cues = parseSrt(`1
00:00:01,000 --> 00:00:02,000
{\\an8}<font color="#fff">Caf&#233;</font>&nbsp;&mdash;   okay
`);

    expect(cues[0]?.text).toBe("Café — okay");
  });

  test("caps very long cue text safely for the capture index", () => {
    const cues = parseSrt(`1
00:00:01,000 --> 00:00:02,000
${"a".repeat(MAX_SUBTITLE_CUE_CHARACTERS + 500)}
`);
    expect(cues[0]?.text).toHaveLength(MAX_SUBTITLE_CUE_CHARACTERS);

    const multibyte = parseSrt(`1
00:00:01,000 --> 00:00:02,000
${"😀".repeat(700)}
`);
    expect(Buffer.byteLength(multibyte[0]!.text, "utf8")).toBeLessThanOrEqual(MAX_SUBTITLE_CUE_BYTES);
    expect(multibyte[0]?.text.endsWith("…")).toBe(true);
  });

  test("reports when a file exceeds the cue limit", () => {
    const cue = (index: number) => `${index + 1}\n00:00:01,000 --> 00:00:02,000\nCue ${index + 1}`;
    const exact = parseSrtDocument(Array.from({ length: MAX_SUBTITLE_CUES }, (_, index) => cue(index)).join("\n\n"));
    expect(exact.cues).toHaveLength(MAX_SUBTITLE_CUES);
    expect(exact.truncated).toBe(false);

    const over = parseSrtDocument(Array.from({ length: MAX_SUBTITLE_CUES + 1 }, (_, index) => cue(index)).join("\n\n"));
    expect(over.cues).toHaveLength(MAX_SUBTITLE_CUES);
    expect(over.truncated).toBe(true);
  });

  test("honors a caller-provided cue limit", () => {
    const cue = (index: number) => `${index + 1}\n00:00:01,000 --> 00:00:02,000\nCue ${index + 1}`;
    const exact = parseSrtDocument(
      Array.from({ length: 2 }, (_, index) => cue(index)).join("\n\n"),
      { maxCues: 2 },
    );
    expect(exact.cues).toHaveLength(2);
    expect(exact.truncated).toBe(false);

    const over = parseSrtDocument(
      Array.from({ length: 3 }, (_, index) => cue(index)).join("\n\n"),
      { maxCues: 2 },
    );
    expect(over.cues).toHaveLength(2);
    expect(over.truncated).toBe(true);
  });

  test("decodes UTF-8 and rejects invalid UTF-8", () => {
    expect(decodeSubtitleFile(new TextEncoder().encode("\uFEFFhello"))).toBe("hello");
    expect(() => decodeSubtitleFile(new Uint8Array([0xff, 0xfe]))).toThrow();
  });
});
