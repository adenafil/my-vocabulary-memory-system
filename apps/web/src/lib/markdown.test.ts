import { describe, expect, test } from "vitest";
import { markdownToPlainText, normalizeInlineListMarkers, stripOuterMarkdownFence } from "./markdown";

describe("markdownToPlainText", () => {
  test("strips headings, emphasis, lists, and line breaks for a one-line preview", () => {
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

  test("keeps plain prose intact", () => {
    expect(markdownToPlainText("Membawa atau menghanyutkan seseorang.")).toBe("Membawa atau menghanyutkan seseorang.");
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

  test("keeps snake_case words and unmatched markers intact", () => {
    expect(markdownToPlainText("Check snake_case and __dunder__ but keep 2 * 3.")).toBe("Check snake_case and dunder but keep 2 * 3.");
  });

  test("unwraps a markdown transport fence before flattening", () => {
    expect(markdownToPlainText("```markdown\n**Makna:**\n\n1. Harfiah\n2. Kiasan\n```")).toBe("Makna: Harfiah Kiasan");
  });
});

describe("normalizeInlineListMarkers", () => {
  test("splits a numbered list pasted into one line", () => {
    expect(normalizeInlineListMarkers("Makna:1. Harfiah: membawa (misalnya arus).2. Kiasan: memikat.")).toBe("Makna:\n\n1. Harfiah: membawa (misalnya arus).\n\n2. Kiasan: memikat.");
  });

  test("accepts a space after the punctuation", () => {
    expect(normalizeInlineListMarkers("Makna: 1. Harfiah. 2. Kiasan.")).toBe("Makna:\n\n1. Harfiah.\n\n2. Kiasan.");
  });

  test("does not treat abbreviations as list starts", () => {
    expect(normalizeInlineListMarkers("Fig. 2. The chart shows growth.")).toBe("Fig. 2. The chart shows growth.");
    expect(normalizeInlineListMarkers("See p. 3. It explains the rule.")).toBe("See p. 3. It explains the rule.");
    expect(normalizeInlineListMarkers("Vol. 2. The sequel is better.")).toBe("Vol. 2. The sequel is better.");
    expect(normalizeInlineListMarkers("Fig. 1. The chart shows growth.")).toBe("Fig. 1. The chart shows growth.");
  });

  test("only splits a run that starts at 1 after a colon", () => {
    expect(normalizeInlineListMarkers("Note: 1. First. 2. Second.")).toBe("Note:\n\n1. First.\n\n2. Second.");
    expect(normalizeInlineListMarkers("Note: 1. First. 3. Third.")).toBe("Note:\n\n1. First. 3. Third.");
  });

  test("splits every colon-anchored run, not just the first", () => {
    expect(normalizeInlineListMarkers("Makna:1. A.2. B. Catatan:1. C.2. D.")).toBe("Makna:\n\n1. A.\n\n2. B. Catatan:\n\n1. C.\n\n2. D.");
  });

  test("leaves decimals, versions, scores, and fenced code alone", () => {
    expect(normalizeInlineListMarkers("Version 1.2. Next stays.")).toBe("Version 1.2. Next stays.");
    expect(normalizeInlineListMarkers("The score was 2. We won.")).toBe("The score was 2. We won.");
    expect(normalizeInlineListMarkers("```\nMakna:1. Harfiah\n```")).toBe("```\nMakna:1. Harfiah\n```");
    expect(normalizeInlineListMarkers("Use `Makna:1. Harfiah` as a label.")).toBe("Use `Makna:1. Harfiah` as a label.");
  });
});

describe("stripOuterMarkdownFence", () => {
  test("removes one outer markdown fence and keeps the inner source", () => {
    expect(stripOuterMarkdownFence("```markdown\n## 2. Bedah\n- **Makna:** ...\n```")).toBe("## 2. Bedah\n- **Makna:** ...");
  });

  test("removes every markdown transport fence in a multi-block answer", () => {
    const answer = [
      "```markdown",
      "## 1. Terjemahan Bahasa Indonesia",
      "",
      "## 2. Bedah Kosakata dan Frasa Penting",
      "```",
      "```markdown",
      "### capable of",
      "- **Makna Kamus:** ...",
      "```",
      "```markdown",
      "### sever",
      "- **Makna Kamus:** ...",
      "```",
      "```markdown",
      "## 3. Tingkat Keyakinan dan Verifikasi Kamus",
      "",
      "## 4. Catatan Konteks",
      "```",
    ].join("\n");
    expect(stripOuterMarkdownFence(answer)).toBe([
      "## 1. Terjemahan Bahasa Indonesia",
      "",
      "## 2. Bedah Kosakata dan Frasa Penting",
      "### capable of",
      "- **Makna Kamus:** ...",
      "### sever",
      "- **Makna Kamus:** ...",
      "## 3. Tingkat Keyakinan dan Verifikasi Kamus",
      "",
      "## 4. Catatan Konteks",
    ].join("\n"));
  });

  test("accepts tilde fences and md or gfm tags", () => {
    expect(stripOuterMarkdownFence("~~~md\n## 2. Bedah\n~~~")).toBe("## 2. Bedah");
    expect(stripOuterMarkdownFence("```gfm\n## 2. Bedah\n```")).toBe("## 2. Bedah");
  });

  test("strips a fence that sits inside surrounding text", () => {
    expect(stripOuterMarkdownFence("Here is the answer:\n```markdown\n## 2. Bedah\n```")).toBe("Here is the answer:\n## 2. Bedah");
  });

  test("leaves other code blocks and unclosed fences alone", () => {
    const js = "```js\nconst x = 1;\n```";
    expect(stripOuterMarkdownFence(js)).toBe(js);
    const unclosed = "```markdown\n## 2. Bedah";
    expect(stripOuterMarkdownFence(unclosed)).toBe(unclosed);
  });

  test("trims only the fence and its adjacent blank line", () => {
    expect(stripOuterMarkdownFence("```markdown\n\n## 2. Bedah\n\n```")).toBe("## 2. Bedah");
  });
});

