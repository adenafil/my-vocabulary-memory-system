import { describe, expect, test } from "vitest";
import { splitPassageForSpeech, splitPassageForSpeechChunks } from "./passage-speech";

describe("splitPassageForSpeech", () => {
  test("returns nothing for blank text", () => {
    expect(splitPassageForSpeech("   \n\t ")).toEqual([]);
  });

  test("keeps a short passage whole", () => {
    expect(splitPassageForSpeech("The rain finally stopped.")).toEqual(["The rain finally stopped."]);
  });

  test("packs short neighbouring sentences into one chunk", () => {
    expect(splitPassageForSpeech("The rain stopped. The sun came out.", 60)).toEqual(["The rain stopped. The sun came out."]);
  });

  test("starts a new chunk when the next sentence doesn't fit", () => {
    expect(splitPassageForSpeech("The rain stopped. The sun came out.", 20)).toEqual(["The rain stopped.", "The sun came out."]);
  });

  test("splits a long sentence at word boundaries", () => {
    const chunks = splitPassageForSpeech("The quick brown fox jumps over the lazy dog.", 20);

    expect(chunks).toEqual(["The quick brown fox", "jumps over the lazy", "dog."]);
    expect(chunks.every(chunk => chunk.length <= 20)).toBe(true);
  });

  test("hard-splits a single very long word", () => {
    const chunks = splitPassageForSpeech("x".repeat(45), 20);

    expect(chunks).toEqual(["x".repeat(20), "x".repeat(20), "x".repeat(5)]);
  });

  test("normalizes line endings and keeps every chunk inside the limit", () => {
    const text = "One two three.\r\nFour five six.\r\n\r\nSeven eight nine ten. Eleven twelve.";
    const chunks = splitPassageForSpeech(text, 24);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(chunk => chunk.length <= 24)).toBe(true);
    expect(chunks.join(" ")).not.toContain("\r");
    expect(chunks.join(" ")).toContain("Eleven twelve.");
  });

  test("never returns an empty chunk", () => {
    expect(splitPassageForSpeech("Hello.\n\n\nWorld.").every(chunk => chunk.trim().length > 0)).toBe(true);
  });
});

describe("splitPassageForSpeechChunks", () => {
  test("maps every spoken word back to its exact original slice", () => {
    const text = "  First sentence.\r\n\r\nSecond sentence, with punctuation!\r\n\r\nThird one.";
    const chunks = splitPassageForSpeechChunks(text, 24);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      for (const match of chunk.text.matchAll(/\S+/g)) {
        const offsets = chunk.offsets.slice(match.index, match.index + match[0].length);
        expect(offsets.every(offset => offset >= 0)).toBe(true);
        offsets.slice(1).forEach((offset, index) => expect(offset).toBe(offsets[index]! + 1));
        expect(text.slice(offsets[0], offsets[offsets.length - 1]! + 1)).toBe(match[0]);
      }
    }
  });

  test("marks inserted joining spaces as unmapped", () => {
    const [chunk] = splitPassageForSpeechChunks("Hello.\n\nWorld.");

    expect(chunk?.text).toBe("Hello. World.");
    expect(chunk?.offsets[0]).toBe(0);
    expect(chunk?.offsets[6]).toBe(-1);
    expect(chunk?.offsets[7]).toBe(8);
  });

  test("keeps offsets correct when hard-splitting a very long word", () => {
    const text = "prefix " + "x".repeat(45) + " suffix";
    const chunks = splitPassageForSpeechChunks(text, 20);

    for (const chunk of chunks) {
      for (const match of chunk.text.matchAll(/\S+/g)) {
        const offsets = chunk.offsets.slice(match.index, match.index + match[0].length);
        expect(offsets.every(offset => offset >= 0)).toBe(true);
        expect(text.slice(offsets[0], offsets[offsets.length - 1]! + 1)).toBe(match[0]);
      }
    }
  });
});
