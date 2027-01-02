import { describe, expect, test } from "vitest";
import type { SessionTermEntry } from "@/types/api";
import { buildSessionTermsPrompt, collectSessionPromptTerms, filterSessionPromptTerms } from "./session-terms-prompt";

function makeEntry(overrides: Partial<SessionTermEntry> & { termId?: string; canonical?: string; partOfSpeech?: string; meaning?: string | null } = {}): SessionTermEntry {
  const { termId = "term-1", canonical = "run", partOfSpeech = "verb", meaning = "move quickly on foot", ...rest } = overrides;
  return {
    id: "encounter-1",
    surfaceForm: canonical,
    meaningInContext: meaning,
    recognition: "unknown",
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    term: { id: termId, canonicalForm: canonical, normalizedForm: canonical, partOfSpeech },
    capture: {
      id: "cap-1",
      status: "curated",
      kind: "image",
      textContent: null,
      contextText: null,
      translation: null,
      personalNote: null,
      sourceType: null,
      sourceTitle: null,
      sourceDetail: null,
      sourceUrl: null,
      encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z",
      curatedAt: null,
      imageUrl: null,
    },
    ...rest,
  };
}

describe("collectSessionPromptTerms", () => {
  test("deduplicates repeated encounters by term and merges unique plain-text meanings", () => {
    const terms = collectSessionPromptTerms([
      makeEntry({ id: "e1", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "**leave the ground**" }),
      makeEntry({ id: "e2", termId: "term-2", canonical: "odd", partOfSpeech: "adjective", meaning: "unusual" }),
      makeEntry({ id: "e3", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "leave the ground" }),
      makeEntry({ id: "e4", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "become successful" }),
    ]);

    expect(terms).toEqual([
      { id: "term-1", canonicalForm: "take off", partOfSpeech: "phrasal verb", meanings: ["leave the ground", "become successful"] },
      { id: "term-2", canonicalForm: "odd", partOfSpeech: "adjective", meanings: ["unusual"] },
    ]);
  });

  test("keeps different parts of speech as separate terms and caps meanings at five", () => {
    const entries = [
      makeEntry({ termId: "term-noun", canonical: "light", partOfSpeech: "noun", meaning: "brightness" }),
      makeEntry({ termId: "term-adjective", canonical: "light", partOfSpeech: "adjective", meaning: "not heavy" }),
      ...Array.from({ length: 7 }, (_, index) => makeEntry({
        id: `e-${index}`,
        termId: "term-noun",
        canonical: "light",
        partOfSpeech: "noun",
        meaning: `sense ${index + 1}`,
      })),
    ];
    const terms = collectSessionPromptTerms(entries);

    expect(terms).toHaveLength(2);
    expect(terms[0]?.meanings).toEqual(["brightness", "sense 1", "sense 2", "sense 3", "sense 4"]);
    expect(terms[1]?.meanings).toEqual(["not heavy"]);
  });

  test("keeps terms with no recorded meaning", () => {
    const terms = collectSessionPromptTerms([makeEntry({ meaning: null })]);

    expect(terms).toEqual([{ id: "term-1", canonicalForm: "run", partOfSpeech: "verb", meanings: [] }]);
  });
});

describe("filterSessionPromptTerms", () => {
  const terms = [
    { id: "term-1", canonicalForm: "run", partOfSpeech: "verb", meanings: ["move quickly on foot"] },
    { id: "term-2", canonicalForm: "take off", partOfSpeech: "phrasal verb", meanings: ["leave the ground"] },
    { id: "term-3", canonicalForm: "odd", partOfSpeech: "adjective", meanings: ["unusual"] },
  ];

  test("matches canonical form, part of speech, and meanings with every token", () => {
    expect(filterSessionPromptTerms(terms, "take")).toEqual([terms[1]]);
    expect(filterSessionPromptTerms(terms, "phrasal verb")).toEqual([terms[1]]);
    expect(filterSessionPromptTerms(terms, "unusual")).toEqual([terms[2]]);
    expect(filterSessionPromptTerms(terms, "run move")).toEqual([terms[0]]);
    expect(filterSessionPromptTerms(terms, "take unusual")).toEqual([]);
  });

  test("returns every term for a blank filter", () => {
    expect(filterSessionPromptTerms(terms, "   ")).toEqual(terms);
  });
});

describe("buildSessionTermsPrompt", () => {
  const terms = [
    { id: "term-1", canonicalForm: "run", partOfSpeech: "verb", meanings: ["move quickly on foot"] },
    { id: "term-2", canonicalForm: "take off", partOfSpeech: "phrasal verb", meanings: ["leave the ground", "become successful"] },
    { id: "term-3", canonicalForm: "odd", partOfSpeech: null, meanings: [] },
  ];

  test("builds an essay prompt with session, terms, level, topic, length, and translation", () => {
    const prompt = buildSessionTermsPrompt({
      mode: "essay",
      level: "c1",
      sessionHeading: "Trip notes",
      scope: "all",
      terms,
      essayTopic: "  a **quiet** morning  ",
      essayLength: "short",
      includeTranslation: true,
    });

    expect(prompt).toContain("Session: Trip notes");
    expect(prompt).toContain("Terms included: 3 unique terms I selected from all terms in this Session.");
    expect(prompt).toContain("1. run (verb) — move quickly on foot");
    expect(prompt).toContain("2. take off (phrasal verb) — leave the ground; become successful");
    expect(prompt).toContain("3. odd — meaning not recorded");
    expect(prompt).toContain("Target CEFR level: C1");
    expect(prompt).toContain("1. Target CEFR level: C1: fluent and nuanced");
    expect(prompt).toContain("2. Topic: write about a quiet morning.");
    expect(prompt).toContain("3. Length: aim for 150–200 words.");
    expect(prompt).toContain("## Terjemahan Indonesia");
    expect(prompt).toContain("## Unused terms");
    expect(prompt).toContain("If a term's meaning is not recorded");
  });

  test("omits the essay translation section when disabled and lets the AI choose the topic", () => {
    const prompt = buildSessionTermsPrompt({
      mode: "essay",
      sessionHeading: null,
      scope: "all",
      terms,
      includeTranslation: false,
    });

    expect(prompt).not.toContain("Session: Untitled");
    expect(prompt).not.toContain("Session: ");
    expect(prompt).toContain("2. Topic: choose a topic that lets every term appear naturally.");
    expect(prompt).toContain("3. Length: aim for 250–350 words.");
    expect(prompt).toContain("Target CEFR level: B2");
    expect(prompt).not.toContain("## Terjemahan Indonesia");
    expect(prompt).not.toContain("10. After the essay");
  });

  test("builds a sentences prompt at one level with translations", () => {
    const prompt = buildSessionTermsPrompt({
      mode: "sentences",
      level: "b1",
      sessionHeading: "Episode 2",
      scope: "all",
      terms,
      includeTranslation: true,
    });

    expect(prompt).toContain("Terms included: 3 unique terms I selected from all terms in this Session.");
    expect(prompt).toContain("Write one new, natural English sentence for each term above, in the same numbered order.");
    expect(prompt).toContain("2. Write every sentence at CEFR B1: short, everyday sentences");
    expect(prompt).toContain("4. Bold the target term in each sentence.");
    expect(prompt).toContain("8. Under each sentence, add a natural Indonesian translation.");
    expect(prompt).toContain("Put each Indonesian translation directly under its sentence.");
  });

  test("spreads mixed sentences across levels and labels them", () => {
    const prompt = buildSessionTermsPrompt({
      mode: "sentences",
      level: "mixed",
      scope: "all",
      terms,
      includeTranslation: false,
    });

    expect(prompt).toContain("Target CEFR level: Mixed (A1, A2, B1, B2, C1, C2)");
    expect(prompt).toContain("assign each sentence a CEFR level across A1 to C2");
    expect(prompt).toContain("Cover every level when there are at least 6 terms");
    expect(prompt).toContain("Prefix each sentence with its level in brackets, e.g. [A1].");
    expect(prompt).not.toContain("Under each sentence, add a natural Indonesian translation.");
    expect(prompt).not.toContain("Put each Indonesian translation directly under its sentence.");
  });

  test("describes the active search scope and keeps query whitespace collapsed", () => {
    const prompt = buildSessionTermsPrompt({
      mode: "sentences",
      scope: "search",
      searchQuery: "  take   off ",
      terms,
    });

    expect(prompt).toContain('Terms included: 3 unique terms I selected from my search for "take off".');
    expect(prompt).not.toContain("from all terms in this Session");
  });
});
