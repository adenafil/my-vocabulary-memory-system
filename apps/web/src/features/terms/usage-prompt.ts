import { markdownToPlainText } from "@/lib/markdown";
import type { Term, TimelineEncounter } from "@/types/api";

type PromptTerm = Pick<Term, "canonicalForm" | "partOfSpeech" | "generalNote">;
type PromptEncounter = Pick<TimelineEncounter, "surfaceForm" | "meaningInContext" | "note">;
type PromptCapture = Pick<
  TimelineEncounter["capture"],
  "kind" | "textContent" | "contextText" | "sourceType" | "sourceTitle" | "sourceDetail"
>;

export type UsagePromptInput = {
  term: PromptTerm;
  encounter: PromptEncounter;
  capture: PromptCapture;
  /** Other encounters for the same term, used to name the senses to avoid. */
  otherEncounters?: Array<Pick<TimelineEncounter, "meaningInContext">>;
};

function plain(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const text = markdownToPlainText(value);
  return text ? text : null;
}

function sourceLine(capture: PromptCapture): string {
  const parts = [capture.sourceType, capture.sourceTitle, capture.sourceDetail]
    .map(plain)
    .filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : "Not recorded.";
}

function contextLine(capture: PromptCapture): string | null {
  return plain(capture.contextText) ?? (capture.kind === "text" ? plain(capture.textContent) : null);
}

function otherSenses(current: string | null, encounters: UsagePromptInput["otherEncounters"]): string[] {
  const seen = new Set<string>();
  if (current) seen.add(current.toLowerCase());
  const senses: string[] = [];
  for (const encounter of encounters ?? []) {
    const meaning = plain(encounter.meaningInContext);
    if (!meaning) continue;
    const key = meaning.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    senses.push(meaning);
    if (senses.length >= 5) break;
  }
  return senses;
}

/**
 * Build a prompt for one encounter, not for the term in general. The
 * contextual meaning is the anchor so a phrasal verb with several senses does
 * not drift into a meaning that belongs to another capture.
 */
export function buildUsagePrompt({ term, encounter, capture, otherEncounters = [] }: UsagePromptInput): string {
  const canonical = plain(term.canonicalForm) ?? term.canonicalForm.trim();
  const surface = plain(encounter.surfaceForm) ?? canonical;
  const partOfSpeech = plain(term.partOfSpeech);
  const meaning = plain(encounter.meaningInContext);
  const generalNote = plain(term.generalNote);
  const note = plain(encounter.note);
  const context = contextLine(capture);
  const other = otherSenses(meaning, otherEncounters);
  const source = sourceLine(capture);

  const lines: string[] = [
    "I am studying one specific sense of an English word or phrase.",
    "",
    `Term: ${canonical}`,
    `Exact form in my source: ${surface}`,
  ];

  if (partOfSpeech) lines.push(`Part of speech: ${partOfSpeech}`);
  lines.push(
    meaning
      ? `Definition in this context (my own words, possibly Indonesian): ${meaning}`
      : "Definition in this context: Not recorded.",
  );
  if (!meaning && generalNote) {
    lines.push(`General note about this term (may cover other senses; use only as a hint): ${generalNote}`);
  }
  if (other.length > 0) {
    lines.push(
      meaning
        ? "Other recorded senses to avoid:"
        : "Other senses recorded for this term (reference only; use the context to decide which one fits):",
    );
    for (const sense of other) lines.push(`- ${sense}`);
  }
  lines.push(
    `Context sentence: ${context ? `"${context}"` : "Not recorded."}`,
    `Source: ${source}`,
  );
  if (note) lines.push(`My note: ${note}`);

  lines.push("", "Task:");
  if (meaning) {
    lines.push(
      "1. Restate the intended sense in one short English line. Do not add a dictionary quote.",
      `2. Write 5 new, natural English example sentences that use "${canonical}" in exactly that sense.`,
    );
  } else if (context) {
    lines.push(
      generalNote
        ? "1. Infer the most likely sense from the context sentence above, using the general note only as a hint. State it in one short English line and mark it as an inference. Do not present it as a confirmed dictionary definition."
        : "1. Infer the most likely sense from the context sentence above. State it in one short English line and mark it as an inference. Do not present it as a confirmed dictionary definition.",
      `2. Write 5 new, natural English example sentences that use "${canonical}" in that inferred sense.`,
    );
  } else {
    lines.push(
      generalNote
        ? `1. No context sentence was recorded. Use the general note above only as a hint, choose the most likely sense of "${canonical}", and state it in one short English line. Mark the examples as unanchored.`
        : `1. No contextual definition or context sentence was recorded. Use the most common current sense of "${canonical}". State which sense you chose in one short English line and mark the examples as unanchored.`,
      `2. Write 5 new, natural English example sentences that use "${canonical}" in that sense.`,
    );
  }

  lines.push("", "Rules:");
  if (meaning) {
    lines.push(
      other.length > 0
        ? "- The definition above is the anchor. Do not use any other sense of the term, including the \"other recorded senses\" listed above."
        : "- The definition above is the anchor. Do not use any other sense of the term.",
    );
  } else if (context) {
    lines.push(
      "- The context sentence above is the anchor. Do not drift to a sense that does not fit it.",
    );
  } else {
    lines.push(
      "- No context was recorded, so the examples cannot be verified against my original encounter. Label them as unanchored and do not claim they match the sense I encountered.",
    );
  }
  lines.push(
    "- Keep the target term intact. For a phrasal verb, do not split it into separate words; inflect it naturally when the sentence needs it.",
    "- Do not copy or lightly reword the context sentence. Each example must be a new situation.",
    "- Vary the subject, situation, and register. Include at least one everyday spoken example.",
    "- If the definition is ambiguous or could cover more than one sense, say so before the examples and label each example with the sense it illustrates. Do not silently pick one.",
    "- If you cannot write examples for this exact sense, say so and stop. Do not drift to another meaning.",
    "- For each example, give:",
    "  - the English sentence,",
    "  - a natural Indonesian translation,",
    "  - one short line in Indonesian explaining why it matches the definition.",
    "- Output only the one-line sense restatement and the numbered examples in Markdown. No preamble, no summary, no extra sections.",
  );

  return lines.join("\n");
}
