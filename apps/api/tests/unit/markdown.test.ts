import { describe, expect, test } from "bun:test";
import { markdownToPlainText, normalizeInlineListMarkers } from "../../src/lib/markdown";

describe("markdownToPlainText", () => {
  test("strips headings, emphasis, lists, and line breaks", () => {
    expect(markdownToPlainText("**Makna:**\n\n1. Harfiah\n2. Kiasan")).toBe("Makna: Harfiah Kiasan");
  });

  test("keeps link and image labels while dropping destinations", () => {
    expect(markdownToPlainText("Read [the docs](https://example.com) and ![a chart](chart.png).")).toBe("Read the docs and a chart.");
  });

  test("strips quotes, task lists, code markers, and HTML", () => {
    expect(markdownToPlainText("> quoted\n\n- [x] done with `code`\n<br>")).toBe("quoted done with code");
  });

  test("keeps Markdown-looking characters inside code", () => {
    expect(markdownToPlainText("Use `**not bold**` here")).toBe("Use **not bold** here");
    expect(markdownToPlainText("`<em>` is a tag")).toBe("<em> is a tag");
    expect(markdownToPlainText("```\n- item\n# heading\n```")).toBe("- item # heading");
  });

  test("does not strip a list marker in the middle of a line", () => {
    expect(markdownToPlainText("prefix `code` - item")).toBe("prefix code - item");
  });

  test("flattens a numbered list pasted into one line", () => {
    expect(markdownToPlainText("Makna:1. Harfiah: membawa.2. Kiasan: memikat.")).toBe("Makna: Harfiah: membawa. Kiasan: memikat.");
  });

  test("keeps abbreviations that look like numbered items", () => {
    expect(markdownToPlainText("Fig. 2. The chart shows growth.")).toBe("Fig. 2. The chart shows growth.");
    expect(markdownToPlainText("See p. 3. It explains the rule.")).toBe("See p. 3. It explains the rule.");
  });

  test("keeps angle-bracket text that is not a known HTML tag", () => {
    expect(markdownToPlainText("<word> placeholder")).toBe("<word> placeholder");
    expect(markdownToPlainText("x < y > z")).toBe("x < y > z");
  });
});

describe("normalizeInlineListMarkers", () => {
  test("splits a numbered list pasted into one line", () => {
    expect(normalizeInlineListMarkers("Makna:1. Harfiah: membawa (misalnya arus).2. Kiasan: memikat.")).toBe("Makna:\n\n1. Harfiah: membawa (misalnya arus).\n\n2. Kiasan: memikat.");
  });

  test("does not treat abbreviations as list starts", () => {
    expect(normalizeInlineListMarkers("Fig. 2. The chart shows growth.")).toBe("Fig. 2. The chart shows growth.");
    expect(normalizeInlineListMarkers("See p. 3. It explains the rule.")).toBe("See p. 3. It explains the rule.");
    expect(normalizeInlineListMarkers("Vol. 2. The sequel is better.")).toBe("Vol. 2. The sequel is better.");
    expect(normalizeInlineListMarkers("Fig. 1. The chart shows growth.")).toBe("Fig. 1. The chart shows growth.");
  });

  test("splits every colon-anchored run, not just the first", () => {
    expect(normalizeInlineListMarkers("Makna:1. A.2. B. Catatan:1. C.2. D.")).toBe("Makna:\n\n1. A.\n\n2. B. Catatan:\n\n1. C.\n\n2. D.");
  });
});
