import { markdownToPlainText } from "@/lib/markdown";
import type { Term, TimelineEncounter } from "@/types/api";

type PromptTerm = Pick<Term, "canonicalForm" | "partOfSpeech"> & { generalNote?: string | null };
type PromptEncounter = Pick<TimelineEncounter, "id" | "surfaceForm" | "meaningInContext" | "note"> & {
  threadItem?: { text: string } | null;
};
type PromptCapture = Pick<
  TimelineEncounter["capture"],
  "kind" | "textContent" | "contextText" | "sourceType" | "sourceTitle" | "sourceDetail"
>;

export const USAGE_PROMPT_LEVELS = ["a1", "a2", "b1", "b2", "c1", "c2", "mixed"] as const;
export type UsagePromptLevel = (typeof USAGE_PROMPT_LEVELS)[number];
export const DEFAULT_USAGE_PROMPT_LEVEL: UsagePromptLevel = "b2";

export const USAGE_GLOSS_MODES = ["off", "phrases", "phrases-and-words"] as const;
export type UsageGlossMode = (typeof USAGE_GLOSS_MODES)[number];
export const DEFAULT_USAGE_GLOSS_MODE: UsageGlossMode = "off";

export const USAGE_PROMPT_LEVEL_DESCRIPTIONS: Record<Exclude<UsagePromptLevel, "mixed">, string> = {
  a1: "very short, everyday phrases; the most common words; present tense and simple linking; avoid idioms",
  a2: "simple sentences about familiar, everyday topics; common vocabulary; basic past and future; avoid idioms",
  b1: "short, everyday sentences; common vocabulary; simple linking words; avoid idioms and rare phrasal verbs",
  b2: "clear, standard English; a mix of simple and some complex sentences; common collocations; a transparent idiom is fine, but avoid rare or literary language",
  c1: "fluent and nuanced; less common vocabulary and natural idioms; complex structures; avoid obscure or archaic words",
  c2: "precise, idiomatic, near-native; sophisticated phrasing and nuance; do not force obscurity or rare words just to sound advanced",
};

export type UsagePromptInput = {
  term: PromptTerm;
  encounter: PromptEncounter;
  capture: PromptCapture;
  /** Other encounters for the same term, used to name the senses to avoid. */
  otherEncounters?: Array<Pick<TimelineEncounter, "meaningInContext">> | undefined;
  /** CEFR level for the generated example sentences. Defaults to B2. */
  level?: UsagePromptLevel | undefined;
  /** Extra meaning breakdown for each example. Defaults to off. */
  glossMode?: UsageGlossMode | undefined;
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

function contextLine(capture: PromptCapture, encounter: PromptEncounter): string | null {
  const paragraph = plain(encounter.threadItem?.text);
  if (paragraph) return paragraph;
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

export function usagePromptLevelLabel(level: UsagePromptLevel): string {
  return level === "mixed" ? "Mixed (A1, A2, B1, B2, C1, C2)" : level.toUpperCase();
}

function exampleTask(canonical: string, sense: string, level: UsagePromptLevel): string {
  return level === "mixed"
    ? `2. Write 6 new, natural English example sentences that use "${canonical}" ${sense}: one at each CEFR level from A1 to C2.`
    : `2. Write 5 new, natural English example sentences that use "${canonical}" ${sense}, all at CEFR ${level.toUpperCase()}.`;
}

function glossRules(mode: UsageGlossMode): string[] {
  if (mode === "off") return [];
  const rules = [
    "- Keep the meaning breakdown inside each numbered example; it is part of the example, not an extra section.",
    "- The extra meaning breakdown is contextual, not a dictionary entry. Do not name a dictionary as the source of a gloss. If you are unsure, write \"tidak yakin\" instead of guessing.",
    "- Keep every gloss consistent with the one-line sense restatement and with the Indonesian translation.",
    "- In **Makna per frasa**, keep phrasal verbs and fixed phrases inside one chunk; do not break the target term across chunks.",
  ];
  if (mode === "phrases-and-words") {
    rules.push(
      "- In **Makna per kata**, list the content words and the target term itself. Skip other articles, pronouns, auxiliaries, and basic prepositions; they belong to the phrase gloss.",
      "- In **Makna per kata**, never split the target term when it is a phrasal verb or idiom; list it once as a whole unit.",
      "- In **Makna per kata**, do not list the same word twice; group repeated forms.",
    );
  }
  return rules;
}

function exampleFields(mode: UsageGlossMode): string[] {
  const fields = [
    "  - the English sentence,",
    "  - a natural Indonesian translation,",
  ];
  if (mode !== "off") {
    fields.push(
      "  - **Makna per frasa:** the sentence split into meaningful chunks (usually 2–5 words), one chunk per nested bullet in the form \"**chunk** = Indonesian meaning\"; do not gloss function words separately,",
    );
  }
  if (mode === "phrases-and-words") {
    fields.push(
      "  - **Makna per kata:** each content word (noun, verb, adjective, adverb) on its own nested bullet in the form \"**word** (part of speech, base form when inflected) = contextual Indonesian meaning\"; always include the target term, even when it is a phrasal verb, idiom, or function word, and list it once as a whole unit; skip other articles, pronouns, auxiliaries, and basic prepositions,",
    );
  }
  fields.push("  - one short line in Indonesian explaining why it matches the definition.");
  return fields;
}

/**
 * Build a prompt for one encounter, not for the term in general. The
 * contextual meaning is the anchor so a phrasal verb with several senses does
 * not drift into a meaning that belongs to another capture.
 */
export function buildUsagePrompt({
  term,
  encounter,
  capture,
  otherEncounters = [],
  level = DEFAULT_USAGE_PROMPT_LEVEL,
  glossMode = DEFAULT_USAGE_GLOSS_MODE,
}: UsagePromptInput): string {
  const canonical = plain(term.canonicalForm) ?? term.canonicalForm.trim();
  const surface = plain(encounter.surfaceForm) ?? canonical;
  const partOfSpeech = plain(term.partOfSpeech);
  const meaning = plain(encounter.meaningInContext);
  const generalNote = plain(term.generalNote);
  const note = plain(encounter.note);
  const context = contextLine(capture, encounter);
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

  lines.push(
    "",
    `Target CEFR level: ${usagePromptLevelLabel(level)}`,
    "",
    "Task:",
  );
  if (meaning) {
    lines.push(
      "1. Restate the intended sense in one short English line. Do not add a dictionary quote.",
      exampleTask(canonical, "in exactly that sense", level),
    );
  } else if (context) {
    lines.push(
      generalNote
        ? "1. Infer the most likely sense from the context sentence above, using the general note only as a hint. State it in one short English line and mark it as an inference. Do not present it as a confirmed dictionary definition."
        : "1. Infer the most likely sense from the context sentence above. State it in one short English line and mark it as an inference. Do not present it as a confirmed dictionary definition.",
      exampleTask(canonical, "in that inferred sense", level),
    );
  } else {
    lines.push(
      generalNote
        ? `1. No context sentence was recorded. Use the general note above only as a hint, choose the most likely sense of "${canonical}", and state it in one short English line. Mark the examples as unanchored.`
        : `1. No contextual definition or context sentence was recorded. Use the most common current sense of "${canonical}". State which sense you chose in one short English line and mark the examples as unanchored.`,
      exampleTask(canonical, "in that sense", level),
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
  );
  if (level === "mixed") {
    lines.push(
      "- Use the full range in the six examples: one A1, one A2, one B1, one B2, one C1, and one C2. Keep the same sense in all six; only the language around the target term changes.",
      "- Order the examples from easiest to hardest and prefix each numbered example with its CEFR level in brackets, e.g. [A1].",
      "- If a level would force an unnatural sentence, use the nearest natural level and say so instead of forcing it.",
    );
  } else {
    lines.push(
      `- Write every example at CEFR ${level.toUpperCase()}: ${USAGE_PROMPT_LEVEL_DESCRIPTIONS[level]}.`,
    );
  }
  lines.push(
    "- The CEFR level applies to the language around the target term. Keep the target term and its sense unchanged; do not replace it with a synonym.",
    "- The Indonesian translation should be natural Indonesian; it does not need to mirror the English CEFR level.",
    "- Do not copy or lightly reword the context sentence. Each example must be a new situation.",
    level === "mixed"
      ? "- Vary the subject, situation, and register. Include at least one spoken and one written/formal example across the six."
      : "- Vary the subject and situation. Include at least one spoken example that still fits the requested level.",
    "- If the definition is ambiguous or could cover more than one sense, say so before the examples and label each example with the sense it illustrates. Do not silently pick one.",
    "- If you cannot write examples for this exact sense, say so and stop. Do not drift to another meaning.",
    ...glossRules(glossMode),
    "- For each example, give:",
    ...exampleFields(glossMode),
    level === "mixed"
      ? "- Output only the one-line sense restatement and the numbered examples in Markdown. Prefix each numbered example with its CEFR level. No preamble, no summary, no extra sections."
      : "- Output only the one-line sense restatement and the numbered examples in Markdown. No preamble, no summary, no extra sections.",
  );

  return lines.join("\n");
}
