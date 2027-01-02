import { markdownToPlainText } from "@/lib/markdown";
import type { SessionTermEntry } from "@/types/api";
import {
  DEFAULT_USAGE_PROMPT_LEVEL,
  USAGE_PROMPT_LEVEL_DESCRIPTIONS,
  usagePromptLevelLabel,
  type UsagePromptLevel,
} from "@/features/terms/usage-prompt";

export const SESSION_PROMPT_MODES = ["essay", "sentences"] as const;
export type SessionPromptMode = (typeof SESSION_PROMPT_MODES)[number];
export const DEFAULT_SESSION_PROMPT_MODE: SessionPromptMode = "essay";

export const SESSION_PROMPT_ESSAY_LENGTHS = ["short", "medium", "long"] as const;
export type SessionPromptEssayLength = (typeof SESSION_PROMPT_ESSAY_LENGTHS)[number];
export const DEFAULT_SESSION_PROMPT_ESSAY_LENGTH: SessionPromptEssayLength = "medium";

export const SESSION_PROMPT_ESSAY_LENGTH_WORDS: Record<SessionPromptEssayLength, string> = {
  short: "150–200 words",
  medium: "250–350 words",
  long: "450–550 words",
};

export const SESSION_PROMPT_SCOPES = ["all", "search"] as const;
export type SessionPromptScope = (typeof SESSION_PROMPT_SCOPES)[number];

export type SessionEssayLevel = Exclude<UsagePromptLevel, "mixed">;
export const DEFAULT_SESSION_ESSAY_LEVEL: SessionEssayLevel = "b2";

export const MAX_SESSION_PROMPT_TERMS = 30;

const MAX_MEANINGS_PER_TERM = 5;

export type SessionPromptTerm = {
  id: string;
  canonicalForm: string;
  partOfSpeech: string | null;
  meanings: string[];
};

type SessionPromptBaseInput = {
  sessionHeading?: string | null | undefined;
  scope: SessionPromptScope;
  searchQuery?: string | null | undefined;
  terms: readonly SessionPromptTerm[];
  /** Add Indonesian translations for the generated output. Defaults to on. */
  includeTranslation?: boolean | undefined;
};

export type EssaySessionPromptInput = SessionPromptBaseInput & {
  mode: "essay";
  level?: SessionEssayLevel | undefined;
  essayTopic?: string | null | undefined;
  essayLength?: SessionPromptEssayLength | undefined;
};

export type SentencesSessionPromptInput = SessionPromptBaseInput & {
  mode: "sentences";
  level?: UsagePromptLevel | undefined;
};

export type SessionTermsPromptInput = EssaySessionPromptInput | SentencesSessionPromptInput;

function plain(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const text = markdownToPlainText(value);
  return text ? text : null;
}

/**
 * Turn the encounter rows loaded for one prompt scope into one entry per Term.
 * Repeated encounters merge their unique contextual meanings; the first-seen
 * order is kept because the API is fetched alphabetically.
 */
export function collectSessionPromptTerms(entries: readonly SessionTermEntry[]): SessionPromptTerm[] {
  const byId = new Map<string, { term: SessionPromptTerm; meaningKeys: Set<string> }>();
  for (const entry of entries) {
    const canonical = plain(entry.term.canonicalForm) ?? entry.term.canonicalForm.trim();
    if (!canonical) continue;
    let record = byId.get(entry.term.id);
    if (!record) {
      record = {
        term: {
          id: entry.term.id,
          canonicalForm: canonical,
          partOfSpeech: plain(entry.term.partOfSpeech),
          meanings: [],
        },
        meaningKeys: new Set<string>(),
      };
      byId.set(entry.term.id, record);
    }
    const meaning = plain(entry.meaningInContext);
    if (!meaning) continue;
    const key = meaning.toLowerCase();
    if (record.meaningKeys.has(key) || record.term.meanings.length >= MAX_MEANINGS_PER_TERM) continue;
    record.meaningKeys.add(key);
    record.term.meanings.push(meaning);
  }
  return [...byId.values()].map(record => record.term);
}

/**
 * Filter collected terms for the dialog's local search box. Every whitespace
 * token must appear in the canonical form, part of speech, or a meaning.
 */
export function filterSessionPromptTerms(terms: readonly SessionPromptTerm[], query: string): SessionPromptTerm[] {
  const tokens = query.toLowerCase().replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (tokens.length === 0) return [...terms];
  return terms.filter(term => {
    const haystack = [term.canonicalForm, term.partOfSpeech ?? "", ...term.meanings].join(" ").toLowerCase();
    return tokens.every(token => haystack.includes(token));
  });
}

function cleanTerm(term: SessionPromptTerm): SessionPromptTerm {
  const canonicalForm = plain(term.canonicalForm) ?? term.canonicalForm.trim();
  const partOfSpeech = plain(term.partOfSpeech);
  const meanings: string[] = [];
  const seen = new Set<string>();
  for (const value of term.meanings) {
    const meaning = plain(value);
    if (!meaning) continue;
    const key = meaning.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    meanings.push(meaning);
    if (meanings.length === MAX_MEANINGS_PER_TERM) break;
  }
  return { id: term.id, canonicalForm, partOfSpeech, meanings };
}

function scopeLine(scope: SessionPromptScope, searchQuery: string | null | undefined, count: number): string {
  const query = typeof searchQuery === "string" ? searchQuery.replace(/\s+/g, " ").trim() : "";
  const noun = count === 1 ? "term" : "terms";
  if (scope === "search" && query) {
    return `Terms included: ${count} unique ${noun} I selected from my search for "${query}".`;
  }
  return `Terms included: ${count} unique ${noun} I selected from all terms in this Session.`;
}

function termLine(term: SessionPromptTerm, index: number): string {
  const partOfSpeech = term.partOfSpeech ? ` (${term.partOfSpeech})` : "";
  const meanings = term.meanings.length > 0 ? term.meanings.join("; ") : "meaning not recorded";
  return `${index + 1}. ${term.canonicalForm}${partOfSpeech} — ${meanings}`;
}

function essayTaskLines(input: EssaySessionPromptInput, includeTranslation: boolean): string[] {
  const level = input.level ?? DEFAULT_SESSION_ESSAY_LEVEL;
  const length = input.essayLength ?? DEFAULT_SESSION_PROMPT_ESSAY_LENGTH;
  const topic = plain(input.essayTopic);
  const lines = [
    `Target CEFR level: ${usagePromptLevelLabel(level)}`,
    "",
    "Task:",
    "Write one coherent English essay that naturally uses every term above in its recorded meaning.",
    `1. Target CEFR level: ${level.toUpperCase()}: ${USAGE_PROMPT_LEVEL_DESCRIPTIONS[level]}.`,
    topic
      ? `2. Topic: write about ${topic}.`
      : "2. Topic: choose a topic that lets every term appear naturally.",
    `3. Length: aim for ${SESSION_PROMPT_ESSAY_LENGTH_WORDS[length]}.`,
    "4. Use every listed term at least once in the recorded sense shown above. Do not replace a term with a synonym.",
    "5. Keep phrasal verbs, idioms, and fixed phrases intact; inflect single words naturally.",
    "6. Bold each target term at least on its first use.",
    "7. If a term genuinely cannot fit the essay naturally, leave it out and list it under \"## Unused terms\" at the end with a one-line reason instead of forcing it.",
    "8. If a term's meaning is not recorded, use its most common current sense and mark that use as unanchored.",
    "9. Write new situations; do not copy or lightly reword lines from my source captures.",
  ];
  if (includeTranslation) {
    lines.push(
      "10. After the essay, add a section headed \"## Terjemahan Indonesia\" with a natural Indonesian translation of the whole essay.",
    );
  }
  lines.push(
    "",
    "Output:",
    "- Return only the essay in Markdown, starting with a short title as a \"##\" heading.",
    "- Add \"## Unused terms\" only when a term could not be used naturally.",
  );
  if (includeTranslation) lines.push("- Put \"## Terjemahan Indonesia\" after the essay.");
  lines.push("- Do not add a preamble, explanation, or any other sections.");
  return lines;
}

function sentencesTaskLines(input: SentencesSessionPromptInput, includeTranslation: boolean): string[] {
  const level = input.level ?? DEFAULT_USAGE_PROMPT_LEVEL;
  const lines = [
    `Target CEFR level: ${usagePromptLevelLabel(level)}`,
    "",
    "Task:",
    "Write one new, natural English sentence for each term above, in the same numbered order.",
    "1. Use each term in the recorded meaning shown above.",
  ];
  if (level === "mixed") {
    lines.push(
      "2. Mixed levels: assign each sentence a CEFR level across A1 to C2. Cover every level when there are at least 6 terms; otherwise cover as many distinct levels as possible. Prefix each sentence with its level in brackets, e.g. [A1].",
    );
  } else {
    lines.push(`2. Write every sentence at CEFR ${level.toUpperCase()}: ${USAGE_PROMPT_LEVEL_DESCRIPTIONS[level]}.`);
  }
  lines.push(
    "3. Keep phrasal verbs, idioms, and fixed phrases intact; inflect single words naturally.",
    "4. Bold the target term in each sentence.",
    "5. Vary subjects, situations, and register; avoid repeating sentence patterns, and include at least one spoken example when there are enough terms.",
    "6. Write new situations; do not copy or lightly reword lines from my source captures.",
    "7. If a term's meaning is not recorded, use its most common current sense and append \"(unanchored)\" to that item.",
  );
  if (includeTranslation) lines.push("8. Under each sentence, add a natural Indonesian translation.");
  lines.push(
    "",
    "Output:",
    "- Return only the numbered items in Markdown, matching the numbers in the terms list above.",
    "- For each numbered item, write the English sentence and bold the target term inside it.",
  );
  if (includeTranslation) lines.push("- Put each Indonesian translation directly under its sentence.");
  lines.push("- Do not add a preamble, summary, heading, or extra sections.");
  return lines;
}

/**
 * Build a clipboard prompt for a Session's collected terms. The prompt asks
 * an external AI chat for either one connected essay or one sentence per term;
 * no AI service is called by the app.
 */
export function buildSessionTermsPrompt(input: SessionTermsPromptInput): string {
  const terms = input.terms
    .map(cleanTerm)
    .filter(term => term.canonicalForm.length > 0);
  const includeTranslation = input.includeTranslation ?? true;
  const heading = plain(input.sessionHeading);
  const lines: string[] = [
    "I am studying English vocabulary from one Session.",
    "",
  ];
  if (heading) lines.push(`Session: ${heading}`);
  lines.push(scopeLine(input.scope, input.searchQuery, terms.length), "", "Terms:");
  if (terms.length === 0) lines.push("(none)");
  else terms.forEach((term, index) => lines.push(termLine(term, index)));
  lines.push("");
  if (input.mode === "essay") lines.push(...essayTaskLines(input, includeTranslation));
  else lines.push(...sentencesTaskLines(input, includeTranslation));
  return lines.join("\n");
}
