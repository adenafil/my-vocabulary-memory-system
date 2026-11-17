const PROTECTED_CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/;
// A numbered item pasted into the middle of a line: "Makna:1. Harfiah ... ).2. Kiasan".
// Only a run that starts at 1 directly after a colon on the same line is a
// list. Otherwise abbreviations such as "Fig. 2. The chart" or "p. 3. It
// explains" would be split and their numbers stripped. Decimals and versions
// such as 1.2 are ignored, and code is never touched.
const INLINE_NUMBERED_ITEM = /(?<=[:.)!?])(?<![0-9][:.)!?])(\s*)(\d{1,2}[.)])(?=\s*[A-Z])/g;
const HTML_TAG = /<\/?(?:a|abbr|b|blockquote|br|code|del|div|em|h[1-6]|hr|i|img|input|li|ol|p|pre|s|span|strong|sub|sup|table|tbody|td|th|thead|tr|u|ul)\b[^>]*>/gi;
// Chat UIs render Markdown, so the AI prompt splits its answer into one
// transport fence per part to keep each part copyable. Every transport wrapper
// is removed; real code blocks keep their delimiters.
const MARKDOWN_FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*(?:markdown|md|gfm)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\1[ \t]*$/gim;

/** Give pasted one-line numbered lists the blank lines Markdown needs. */
export function normalizeInlineListMarkers(value: string): string {
  return value
    .split(PROTECTED_CODE)
    .map((part, index) => index % 2 === 1 ? part : normalizePlainSegment(part))
    .join("");
}

/**
 * Remove every fenced code block tagged as Markdown. The fences are transport
 * wrappers, not part of the note, so other code blocks and unclosed fences are
 * returned unchanged.
 */
export function stripOuterMarkdownFence(value: string): string {
  const trimmed = value.trim();
  const stripped = trimmed.replace(MARKDOWN_FENCE, (_match, _fence: string, body: string) => body.trim());
  return stripped === trimmed ? value : stripped;
}

function normalizePlainSegment(value: string): string {
  const items = [...value.matchAll(INLINE_NUMBERED_ITEM)];
  let cursor = 0;
  let normalized = "";
  let searchFrom = 0;

  while (searchFrom < items.length) {
    const start = items.findIndex((item, position) => position >= searchFrom && startsList(value, item));
    if (start === -1) break;

    let expected = 1;
    let position = start;
    for (; position < items.length; position += 1) {
      const item = items[position]!;
      const marker = item[2] ?? "";
      if ((item[1] ?? "").includes("\n") || Number.parseInt(marker, 10) !== expected) break;
      const index = item.index ?? 0;
      normalized += `${value.slice(cursor, index)}\n\n${marker}`;
      cursor = index + (item[0]?.length ?? 0);
      expected += 1;
    }
    searchFrom = position;
  }
  return normalized + value.slice(cursor);
}

function startsList(value: string, item: RegExpMatchArray): boolean {
  const index = item.index ?? 0;
  const whitespace = item[1] ?? "";
  return Number.parseInt(item[2] ?? "", 10) === 1
    && !whitespace.includes("\n")
    && value.slice(0, index).trimEnd().endsWith(":");
}

/** Remove the delimiters from a protected code span or fence, keeping its content. */
function stripCodeDelimiters(value: string): string {
  const fence = /^(```|~~~)[^\n]*\n?([\s\S]*?)\1$/.exec(value);
  if (fence) return fence[2] ?? "";
  const inline = /^`([^`\n]*)`$/.exec(value);
  return inline ? inline[1] ?? "" : value;
}

/** Strip Markdown syntax from prose. Code spans and fences are masked before this runs. */
function stripPlainSyntax(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<((?:https?|mailto):[^>]+)>/gi, "$1")
    .replace(HTML_TAG, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\*\*(?!\s)(.*?)(?<!\s)\*\*/g, "$1")
    .replace(/(?<!\w)__(?!\s)(.*?)(?<!\s)__(?!\w)/g, "$1")
    .replace(/\*(?!\s)(.*?)(?<!\s)\*/g, "$1")
    .replace(/(?<!\w)_(?!\s)(.*?)(?<!\s)_(?!\w)/g, "$1")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, "$1");
}

/**
 * Reduce Markdown to a single line of readable text for clamped previews and
 * plain-text notifications. This is deliberately conservative: it only strips
 * syntax, it never tries to render the document. Code is masked while syntax
 * is stripped so its content stays literal.
 */
export function markdownToPlainText(value: string): string {
  const code: string[] = [];
  const masked = normalizeInlineListMarkers(stripOuterMarkdownFence(value))
    .split(PROTECTED_CODE)
    .map((part, index) => {
      if (index % 2 === 0) return part;
      const token = `\uE000${code.length}\uE001`;
      code.push(stripCodeDelimiters(part));
      return token;
    })
    .join("");
  const restored = stripPlainSyntax(masked)
    .replace(/\uE000(\d+)\uE001/g, (_, index) => code[Number(index)] ?? "");
  return restored.replace(/\s+/g, " ").trim();
}
