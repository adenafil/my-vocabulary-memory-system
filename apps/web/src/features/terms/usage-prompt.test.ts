import { describe, expect, test } from "vitest";
import type { Term, TimelineEncounter } from "@/types/api";
import { buildUsagePrompt } from "./usage-prompt";

function makeTerm(overrides: Partial<Term> = {}): Term {
  return {
    id: "term-1",
    canonicalForm: "cut out",
    normalizedForm: "cut out",
    partOfSpeech: "phrasal verb",
    generalNote: null,
    ...overrides,
  };
}

function makeCapture(overrides: Partial<TimelineEncounter["capture"]> = {}): TimelineEncounter["capture"] {
  return {
    id: "capture-1",
    status: "curated",
    kind: "image",
    textContent: null,
    contextText: "I cut out sugar last month.",
    translation: null,
    personalNote: null,
    sourceType: "podcast",
    sourceTitle: "Health talk",
    sourceDetail: "Episode 4",
    sourceUrl: null,
    encounteredAt: null,
    uploadedAt: "2026-09-19T12:00:00.000Z",
    curatedAt: null,
    imageUrl: "https://cdn.example/display.webp",
    ...overrides,
  };
}

function makeEncounter(overrides: Partial<TimelineEncounter> = {}): TimelineEncounter {
  return {
    id: "encounter-1",
    surfaceForm: "cut out",
    meaningInContext: "berhenti melakukan sesuatu — to stop doing something",
    recognition: "unknown",
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    updatedAt: "2026-09-19T12:00:00.000Z",
    capture: makeCapture(),
    ...overrides,
  };
}

describe("buildUsagePrompt", () => {
  test("prefers an anchored Thread paragraph over capture context", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter({ threadItem: { id: "p2", position: 2, text: "A paragraph with **cut out** inside." } }),
      capture: makeCapture({ kind: "text", textContent: "Full page text.", contextText: "Capture-level context." }),
    });

    expect(prompt).toContain('Context sentence: "A paragraph with cut out inside."');
    expect(prompt).not.toContain("Full page text.");
    expect(prompt).not.toContain("Capture-level context.");
  });

  test("anchors examples to this encounter's contextual definition", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
    });

    expect(prompt).toContain("Term: cut out");
    expect(prompt).toContain("Exact form in my source: cut out");
    expect(prompt).toContain("Part of speech: phrasal verb");
    expect(prompt).toContain("Definition in this context (my own words, possibly Indonesian): berhenti melakukan sesuatu — to stop doing something");
    expect(prompt).toContain('Context sentence: "I cut out sugar last month."');
    expect(prompt).toContain("Source: podcast · Health talk · Episode 4");
    expect(prompt).toContain("Write 5 new, natural English example sentences");
    expect(prompt).toContain("natural Indonesian translation");
    expect(prompt).toContain("Do not use any other sense of the term.");
    expect(prompt).toContain("Do not copy or lightly reword the context sentence.");
    expect(prompt).toContain("Output only the one-line sense restatement");
  });

  test("defaults to B2 example sentences", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
    });

    expect(prompt).toContain("Target CEFR level: B2");
    expect(prompt).toContain("all at CEFR B2");
    expect(prompt).toContain("Write every example at CEFR B2");
  });

  test("writes every example at the requested level", () => {
    for (const level of ["a1", "a2", "b1", "c1", "c2"] as const) {
      const prompt = buildUsagePrompt({
        term: makeTerm(),
        encounter: makeEncounter(),
        capture: makeCapture(),
        level,
      });

      expect(prompt).toContain(`Target CEFR level: ${level.toUpperCase()}`);
      expect(prompt).toContain(`all at CEFR ${level.toUpperCase()}`);
      expect(prompt).toContain(`Write every example at CEFR ${level.toUpperCase()}`);
    }
  });

  test("spreads mixed examples across A1 to C2 and labels them", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      level: "mixed",
    });

    expect(prompt).toContain("Target CEFR level: Mixed (A1, A2, B1, B2, C1, C2)");
    expect(prompt).toContain("one at each CEFR level from A1 to C2");
    expect(prompt).toContain("one A1, one A2, one B1, one B2, one C1, and one C2");
    expect(prompt).toContain("Keep the same sense in all six");
    expect(prompt).toContain("prefix each numbered example with its CEFR level");
    expect(prompt).toContain("Prefix each numbered example with its CEFR level");
  });

  test("keeps the target term and sense fixed when a level is chosen", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      level: "c2",
    });

    expect(prompt).toContain("Keep the target term and its sense unchanged; do not replace it with a synonym.");
    expect(prompt).toContain("The Indonesian translation should be natural Indonesian");
  });

  test("leaves the example format unchanged by default", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
    });

    expect(prompt).not.toContain("**Makna per frasa:**");
    expect(prompt).not.toContain("**Makna per kata:**");
  });

  test("adds phrase meanings only when requested", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      glossMode: "phrases",
    });

    expect(prompt).toContain("**Makna per frasa:**");
    expect(prompt).toContain("meaningful chunks");
    expect(prompt).not.toContain("**Makna per kata:**");
  });

  test("adds phrase and content-word meanings when requested", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      glossMode: "phrases-and-words",
    });

    expect(prompt).toContain("**Makna per frasa:**");
    expect(prompt).toContain("**Makna per kata:**");
    expect(prompt).toContain("Keep the meaning breakdown inside each numbered example");
    expect(prompt).toContain("each content word (noun, verb, adjective, adverb)");
    expect(prompt).toContain("base form when inflected");
    expect(prompt).toContain("Skip other articles, pronouns, auxiliaries, and basic prepositions");
    expect(prompt).toContain("always include the target term");
    expect(prompt).toContain("never split the target term when it is a phrasal verb or idiom");
    expect(prompt).toContain('write "tidak yakin"');
  });

  test("keeps the meaning breakdown when examples span mixed levels", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      level: "mixed",
      glossMode: "phrases-and-words",
    });

    expect(prompt).toContain("one at each CEFR level from A1 to C2");
    expect(prompt).toContain("**Makna per frasa:**");
    expect(prompt).toContain("**Makna per kata:**");
  });

  test("names the other recorded senses so the AI avoids them", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture(),
      otherEncounters: [
        { meaningInContext: "to remove something by cutting" },
        { meaningInContext: "**to remove something by cutting**" },
        { meaningInContext: "to be well suited for something" },
      ],
    });

    const start = prompt.indexOf("Other recorded senses to avoid:");
    const end = prompt.indexOf("Context sentence:");
    expect(start).toBeGreaterThan(-1);
    const block = prompt.slice(start, end);
    expect(block).toContain("- to remove something by cutting");
    expect(block).toContain("- to be well suited for something");
    expect(block.match(/to remove something by cutting/g)).toHaveLength(1);
    expect(block).not.toContain("berhenti melakukan sesuatu");
    expect(prompt).toContain('including the "other recorded senses" listed above');
  });

  test("asks the AI to infer the sense when only the context sentence exists", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter({ meaningInContext: null }),
      capture: makeCapture(),
    });

    expect(prompt).toContain("Definition in this context: Not recorded.");
    expect(prompt).toContain("Infer the most likely sense from the context sentence above.");
    expect(prompt).toContain("mark it as an inference");
    expect(prompt).toContain("The context sentence above is the anchor.");
  });

  test("uses the term's general note only as a hint when the context is missing", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm({ generalNote: "Usually means to stop doing something." }),
      encounter: makeEncounter({ meaningInContext: null }),
      capture: makeCapture(),
    });

    expect(prompt).toContain("General note about this term (may cover other senses; use only as a hint): Usually means to stop doing something.");
    expect(prompt).toContain("Infer the most likely sense from the context sentence above, using the general note only as a hint.");
  });

  test("leans on the general note when there is no context sentence either", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm({ generalNote: "Usually means to stop doing something." }),
      encounter: makeEncounter({ meaningInContext: null }),
      capture: makeCapture({ contextText: null, textContent: null }),
    });

    expect(prompt).toContain("No context sentence was recorded.");
    expect(prompt).toContain("Use the general note above only as a hint");
    expect(prompt).toContain("Mark the examples as unanchored.");
  });

  test("marks examples as unanchored when neither a definition nor context exists", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter({ meaningInContext: null }),
      capture: makeCapture({ contextText: null, textContent: null }),
    });

    expect(prompt).toContain("No contextual definition or context sentence was recorded.");
    expect(prompt).toContain("mark the examples as unanchored");
    expect(prompt).toContain("Label them as unanchored");
  });

  test("uses the saved passage as context for a text capture", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture({ kind: "text", contextText: null, textContent: "I cut out sugar last month." }),
    });

    expect(prompt).toContain('Context sentence: "I cut out sugar last month."');
  });

  test("strips markdown from the definition, context, and note", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter({ meaningInContext: "**berhenti** melakukan sesuatu", note: "*catatan*" }),
      capture: makeCapture({ contextText: "I **cut out** sugar." }),
    });

    expect(prompt).toContain("Definition in this context (my own words, possibly Indonesian): berhenti melakukan sesuatu");
    expect(prompt).toContain('Context sentence: "I cut out sugar."');
    expect(prompt).toContain("My note: catatan");
    expect(prompt).not.toContain("**berhenti**");
  });

  test("falls back to placeholders when source and context are missing", () => {
    const prompt = buildUsagePrompt({
      term: makeTerm(),
      encounter: makeEncounter(),
      capture: makeCapture({ contextText: null, sourceType: null, sourceTitle: null, sourceDetail: null }),
    });

    expect(prompt).toContain("Context sentence: Not recorded.");
    expect(prompt).toContain("Source: Not recorded.");
  });
});
