import { normalizeAiPartOfSpeech } from "./part-of-speech";

export const AI_IMPORT_MAX_ITEMS = 50;
export const AI_IMPORT_MAX_CANONICAL = 200;
export const AI_IMPORT_MAX_SURFACE = 200;
export const AI_IMPORT_MAX_MEANING = 10_000;
export const AI_IMPORT_MAX_NOTE = 10_000;
export const AI_IMPORT_MAX_TRANSLATION = 10_000;

export type ParsedAiVocabularyItem = {
  heading: string;
  canonicalForm: string;
  surfaceForm: string | null;
  /** Base part-of-speech option (for example "verb"), or "" when unrecognized. */
  partOfSpeech: string;
  /** The label exactly as the AI wrote it, kept for warnings and preview. */
  rawPartOfSpeech: string | null;
  meaningInContext: string | null;
  note: string | null;
  warnings: string[];
  /** Blocking problems: an included item with errors cannot be imported as-is. */
  errors: string[];
};

export type ParseAiVocabularyResult = {
  items: ParsedAiVocabularyItem[];
  issues: string[];
  /** Section 1 Markdown (including its heading), or null when section 1 is absent. */
  translation: string | null;
};

type FieldKey = "canonical" | "surface" | "partOfSpeech" | "meaning" | "status" | "examples" | "synonyms" | "antonyms" | "perWord" | "overall" | "note" | "other";

type RawField = {
  label: string;
  key: FieldKey;
  inline: string;
  bodyLines: string[];
};

const noteLabels = new Set(["catatan", "catatan konteks", "note", "notes", "context note", "context notes"]);

function normalizeLabel(label: string): string {
  return label.normalize("NFKC").replace(/:\s*$/, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function knownFieldKey(label: string): FieldKey | null {
  const normalized = normalizeLabel(label);
  if (normalized === "canonical form") return "canonical";
  if (normalized === "exact form shown") return "surface";
  if (normalized === "part of speech") return "partOfSpeech";
  if (normalized === "makna kamus") return "meaning";
  if (normalized === "status kamus") return "status";
  if (normalized.startsWith("contoh penggunaan")) return "examples";
  if (normalized === "sinonim") return "synonyms";
  if (normalized === "antonim") return "antonyms";
  if (normalized === "per-word breakdown") return "perWord";
  if (normalized === "makna keseluruhan") return "overall";
  if (noteLabels.has(normalized)) return "note";
  return null;
}

// Item fields sit at the left margin. Nested bullet labels (for example
// "  - **Cambridge Dictionary:** …") are content and must stay inside the field.
const boldFieldPattern = /^(?:[-*+]\s+)?\*\*([^*\n]+?)\*\*(.*)$/;
const plainFieldPattern = /^(?:[-*+]\s+)?([A-Za-z][A-Za-z0-9 ()/.,'&-]{1,60}?)\s*:\s*(.*)$/;

function parseFieldLine(line: string): { label: string; key: FieldKey; inline: string } | null {
  const bold = boldFieldPattern.exec(line);
  if (bold) {
    const rawLabel = bold[1]!;
    const after = bold[2] ?? "";
    const label = rawLabel.replace(/:\s*$/, "").trim();
    const key = knownFieldKey(label);
    const hadColon = /:\s*$/.test(rawLabel) || /^\s*:/.test(after);
    // A bold line without a label colon is probably emphasis inside content
    // (for example "- **pester** = mengganggu"), so only known labels can omit it.
    if (key || hadColon) {
      const inline = after.replace(/^\s*:\s*/, "").trimStart();
      return { label, key: key ?? "other", inline };
    }
    return null;
  }
  const plain = plainFieldPattern.exec(line);
  if (plain) {
    const label = plain[1]!.trim();
    const key = knownFieldKey(label);
    if (key) return { label, key, inline: plain[2] ?? "" };
  }
  return null;
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start]!.trim()) start += 1;
  while (end > start && !lines[end - 1]!.trim()) end -= 1;
  return lines.slice(start, end).map((line) => line.replace(/\s+$/, ""));
}

function fieldValue(field: RawField): string {
  const inline = field.inline.trim();
  const body = trimBlankLines(field.bodyLines).join("\n").trim();
  return [inline, body].filter(Boolean).join("\n").trim();
}

function cleanInline(value: string): string {
  let cleaned = value.trim();
  while (cleaned.length >= 2) {
    const pair = cleaned.slice(0, 2);
    if ((pair === "**" || pair === "__") && cleaned.slice(-2) === pair) {
      cleaned = cleaned.slice(2, -2).trim();
      continue;
    }
    const first = cleaned[0];
    if ((first === "`" || first === "*" || first === "_") && cleaned.at(-1) === first) {
      cleaned = cleaned.slice(1, -1).trim();
      continue;
    }
    break;
  }
  return cleaned;
}

function cleanSingleLine(value: string): string {
  return cleanInline(value).replace(/\s+/g, " ").trim();
}

function stripTransportFences(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*```/.test(line));
}

function sectionOneLines(lines: string[]): string | null {
  const start = lines.findIndex((line) => /^##\s+1\b/.test(line.trim()));
  if (start === -1) return null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s/.test(lines[index]!.trim())) {
      end = index;
      break;
    }
  }
  const markdown = trimBlankLines(lines.slice(start, end)).join("\n").trim();
  return markdown || null;
}

function sectionTwoLines(lines: string[]): string[] {
  const start = lines.findIndex((line) => /^##\s+2\b/.test(line.trim()));
  if (start === -1) return lines;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s/.test(lines[index]!.trim())) {
      end = index;
      break;
    }
  }
  return lines.slice(start + 1, end);
}

function splitItemBlocks(lines: string[]): Array<{ heading: string; lines: string[] }> {
  const blocks: Array<{ heading: string; lines: string[] }> = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    const heading = /^###\s+(.+?)\s*#*\s*$/.exec(line.trim());
    if (heading) {
      if (current) blocks.push(current);
      current = { heading: cleanSingleLine(heading[1]!), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

function readFields(lines: string[]): RawField[] {
  const fields: RawField[] = [];
  let current: RawField | null = null;
  for (const line of lines) {
    const parsed = parseFieldLine(line);
    if (parsed) {
      current = { ...parsed, bodyLines: [] };
      fields.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  return fields;
}

function renderMeaning(fields: RawField[]): string | null {
  const parts = fields
    .filter((field) => field.key !== "canonical" && field.key !== "surface" && field.key !== "partOfSpeech" && field.key !== "note")
    .map((field) => {
      const inline = field.inline.trim();
      const body = trimBlankLines(field.bodyLines).join("\n");
      const heading = `**${field.label}:**${inline ? ` ${inline}` : ""}`;
      return body ? `${heading}\n${body}` : heading;
    })
    .filter(Boolean);
  const rendered = parts.join("\n\n").trim();
  return rendered || null;
}

function renderNote(fields: RawField[]): string | null {
  const notes = fields
    .filter((field) => field.key === "note")
    .map((field) => {
      const inline = field.inline.trim();
      const body = trimBlankLines(field.bodyLines).join("\n");
      return [inline, body].filter(Boolean).join("\n").trim();
    })
    .filter(Boolean);
  const rendered = notes.join("\n\n").trim();
  return rendered || null;
}

function firstField(fields: RawField[], key: FieldKey): RawField | undefined {
  return fields.find((field) => field.key === key);
}

export function unrecognizedPartOfSpeechWarning(raw: string | null | undefined): string | null {
  const label = raw?.trim();
  if (!label) return null;
  return `Part of speech “${label}” isn't a base option — choose one or leave it unspecified.`;
}

function parseBlock(block: { heading: string; lines: string[] }): ParsedAiVocabularyItem | null {
  const fields = readFields(block.lines);
  if (fields.length === 0) return null;

  const canonicalField = firstField(fields, "canonical");
  const canonicalFromField = canonicalField ? cleanSingleLine(fieldValue(canonicalField)) : "";
  const warnings: string[] = [];
  const errors: string[] = [];

  let canonicalForm = canonicalFromField;
  if (!canonicalForm) {
    canonicalForm = block.heading;
    if (canonicalForm) warnings.push("Canonical form was missing; using the item heading.");
  }

  const surfaceField = firstField(fields, "surface");
  const surfaceValue = surfaceField ? cleanSingleLine(fieldValue(surfaceField)) : "";
  const surfaceForm = surfaceValue || null;

  const posField = firstField(fields, "partOfSpeech");
  const rawPartOfSpeech = posField ? cleanSingleLine(fieldValue(posField)) || null : null;
  const partOfSpeech = normalizeAiPartOfSpeech(rawPartOfSpeech);
  if (rawPartOfSpeech && !partOfSpeech) {
    const warning = unrecognizedPartOfSpeechWarning(rawPartOfSpeech);
    if (warning) warnings.push(warning);
  }

  const meaningInContext = renderMeaning(fields);
  const note = renderNote(fields);

  if (!canonicalForm) errors.push("Canonical form is missing.");
  else if (canonicalForm.length > AI_IMPORT_MAX_CANONICAL) errors.push(`Canonical form is longer than ${AI_IMPORT_MAX_CANONICAL} characters.`);
  if (surfaceForm && surfaceForm.length > AI_IMPORT_MAX_SURFACE) errors.push(`Form shown is longer than ${AI_IMPORT_MAX_SURFACE} characters.`);
  if (meaningInContext && meaningInContext.length > AI_IMPORT_MAX_MEANING) errors.push(`Meaning is longer than ${AI_IMPORT_MAX_MEANING.toLocaleString("en-US")} characters.`);
  if (note && note.length > AI_IMPORT_MAX_NOTE) errors.push(`Encounter note is longer than ${AI_IMPORT_MAX_NOTE.toLocaleString("en-US")} characters.`);

  if (!canonicalForm) return null;

  return {
    heading: block.heading,
    canonicalForm,
    surfaceForm,
    partOfSpeech,
    rawPartOfSpeech,
    meaningInContext,
    note,
    warnings,
    errors,
  };
}

/**
 * Reads section 1 (the Indonesian translation) and the vocabulary items out of
 * section 2 of a copied AI answer. The transport code fences are optional; one
 * item starts at each "###" heading.
 */
export function parseAiVocabularyResult(input: string): ParseAiVocabularyResult {
  if (!input.trim()) return { items: [], issues: [], translation: null };

  const lines = stripTransportFences(input);
  const translation = sectionOneLines(lines);
  const section = sectionTwoLines(lines);
  const blocks = splitItemBlocks(section);
  const items: ParsedAiVocabularyItem[] = [];
  const issues: string[] = [];

  for (const block of blocks) {
    const item = parseBlock(block);
    if (item) items.push(item);
  }

  if (items.length === 0 && translation === null) {
    issues.push("No translation or vocabulary items were found. Paste the full AI answer, including the \"## 1.\" or \"## 2.\" section.");
    return { items, issues, translation };
  }

  if (items.length > AI_IMPORT_MAX_ITEMS) {
    issues.push(`Only the first ${AI_IMPORT_MAX_ITEMS} vocabulary items are shown.`);
    return { items: items.slice(0, AI_IMPORT_MAX_ITEMS), issues, translation };
  }

  return { items, issues, translation };
}

/**
 * True when text is recognizable as a copied AI vocabulary answer: section 1
 * translation and/or at least one section 2 item with known fields. Plain text
 * and unrelated Markdown return false so clipboard auto-paste leaves it alone.
 */
export function looksLikeAiVocabularyResult(input: string): boolean {
  const result = parseAiVocabularyResult(input);
  return result.items.length > 0 || result.translation !== null;
}
