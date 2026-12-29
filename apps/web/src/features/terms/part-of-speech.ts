export const partOfSpeechOptions = ["noun", "pronoun", "verb", "adjective", "adverb", "preposition", "conjunction", "interjection", "determiner", "phrasal verb"] as const;

export type PartOfSpeechOption = (typeof partOfSpeechOptions)[number];

const partOfSpeechWords: ReadonlyArray<[string, PartOfSpeechOption]> = [
  ["determiner", "determiner"],
  ["interjection", "interjection"],
  ["conjunction", "conjunction"],
  ["preposition", "preposition"],
  ["pronoun", "pronoun"],
  ["adjective", "adjective"],
  ["adverb", "adverb"],
  ["noun", "noun"],
  ["verb", "verb"],
];

/**
 * Maps the descriptive part-of-speech labels AI answers use ("verb (transitive)",
 * "noun, dalam ekspresi idiomatik the fold", "phrasal verb / idiom") to the base
 * options stored on Terms, so an import joins the existing timeline instead of
 * splitting it. Returns "" when no base label can be recognized.
 */
export function normalizeAiPartOfSpeech(raw: string | null | undefined): string {
  if (!raw) return "";
  const text = raw.normalize("NFKC").toLowerCase();
  if (/\bphrasal[\s-]+verb\b/.test(text)) return "phrasal verb";
  for (const [word, option] of partOfSpeechWords) {
    if (new RegExp(`\\b${word}\\b`).test(text)) return option;
  }
  return "";
}
