import { afterEach, describe, expect, test, vi } from "vitest";
import { buildAiAnalysisPrompt, buildThreadParagraphAiPrompt, copyTextToClipboard } from "./ai-prompt";
import type { Capture } from "@/types/api";

afterEach(() => {
  vi.restoreAllMocks();
});

function makeCapture(overrides: Partial<Capture> = {}): Capture {
  return {
    id: "cap-1",
    status: "inbox",
    kind: "image",
    textContent: null,
    originalFilename: "shot.jpeg",
    mimeType: "image/webp",
    byteSize: 100,
    width: 100,
    height: 50,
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
    updatedAt: "2026-09-19T12:00:00.000Z",
    imageUrl: "https://cdn.example/shot-display.webp",
    encounters: [],
    captureSessionId: null,
    sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
    ...overrides,
  } as Capture;
}

describe("buildAiAnalysisPrompt", () => {
  test("asks for screenshot-grounded analysis in Indonesian with hallucination guards", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("Read the visible English text in the screenshot carefully first");
    expect(prompt).toContain("Explain the result in Indonesian");
    expect(prompt).toContain("Do not invent plot details");
    expect(prompt).toContain("Return only the following four sections");
    expect(prompt).toContain("1. Terjemahan Bahasa Indonesia");
    expect(prompt).toContain("2. Bedah Kosakata dan Frasa Penting");
    expect(prompt).toContain("3. Tingkat Keyakinan dan Verifikasi Kamus");
    expect(prompt).toContain("4. Catatan Konteks");
    expect(prompt).toContain("Hal yang Perlu Diverifikasi");
  });

  test("embeds available source metadata and context", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      sourceType: "Series",
      sourceTitle: "Shameless",
      sourceDetail: "S01E02",
      contextText: "Towel and robe upstairs. Go.",
      personalNote: "Heard while watching with mom.",
    }));
    expect(prompt).toContain("Series · Shameless · S01E02");
    expect(prompt).toContain("Towel and robe upstairs. Go.");
    expect(prompt).toContain("Heard while watching with mom.");
  });

  test("falls back to empty placeholders when nothing is recorded", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("Not recorded.");
    expect(prompt).toContain("None recorded yet.");
  });

  test("embeds extracted OCR text and asks for the three archive sections", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({ contextText: "Towel and robe upstairs. Go." }), { ocrText: "  Isn't that swell?  " });
    expect(prompt).toContain("No screenshot is attached; work from the extracted");
    expect(prompt).toContain("Extracted subtitle text (OCR):\nIsn't that swell?");
    expect(prompt).toContain("Treat the extracted text as the primary transcription");
    expect(prompt).not.toContain("If a screenshot");
    expect(prompt).toContain("Towel and robe upstairs. Go.");
    expect(prompt).toContain("Return only the following four sections");
    expect(prompt).toContain("1. Terjemahan Bahasa Indonesia");
    expect(prompt).toContain("2. Bedah Kosakata dan Frasa Penting");
    expect(prompt).toContain("3. Tingkat Keyakinan dan Verifikasi Kamus");
    expect(prompt).toContain("4. Catatan Konteks");
    expect(prompt).not.toContain("Transcribe the exact visible English text first");
    expect(prompt).not.toContain("Explain the sentence structure");
    expect(prompt).not.toContain("tone, intention, and pragmatics");
  });

  test("copies a screenshot prompt that assumes the image is attached by default", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({ contextText: "Towel and robe upstairs. Go." }));
    expect(prompt).toContain("Analyze the English dialogue or text in the attached screenshot.");
    expect(prompt).toContain("Read the visible English text in the screenshot carefully first");
    expect(prompt).toContain("Towel and robe upstairs. Go.");
    expect(prompt).not.toContain("No screenshot is attached");
  });

  test("copies a text-only image prompt that never mentions a screenshot", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({ contextText: "Towel and robe upstairs. Go." }), { imageContext: "none", vocabularyItems: ["set aside"] });
    expect(prompt).toContain("No screenshot is attached;");
    expect(prompt).toContain("work only from the text saved with this capture.");
    expect(prompt).toContain("Saved text:\nTowel and robe upstairs. Go.");
    expect(prompt).toContain("Only break down these items selected by the user for section 2:");
    expect(prompt).toContain("     - set aside");
    expect(prompt).not.toContain("attached screenshot");
    expect(prompt).not.toContain("Read the visible English text in the screenshot");
    expect(prompt).not.toContain("cannot be established from the screenshot");
    expect(prompt).not.toContain("If a screenshot");
    expect(prompt).toContain("Return only the following four sections");
  });

  test("falls back to the OCR suggestion in the text-only image prompt", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({ contextText: null, ocrText: "  Isn't that swell?  " }), { imageContext: "none" });
    expect(prompt).toContain("OCR suggestion (unverified; treat it as a tentative transcription):");
    expect(prompt).toContain("Isn't that swell?");
    expect(prompt).not.toContain("Context:\nIsn't that swell?");
    expect(prompt).not.toContain("attached screenshot");
    expect(prompt).not.toContain("Read the visible English text in the screenshot");
  });

  test("keeps translation and notes in the text-only image prompt without repeating the source", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      contextText: "Towel and robe upstairs. Go.",
      translation: "Handuk dan jubah di lantai atas. Ayo.",
      personalNote: "Heard while watching with mom.",
    }), { imageContext: "none" });
    expect(prompt.match(/Towel and robe upstairs\. Go\./g)).toHaveLength(1);
    expect(prompt).toContain("My translation draft:\nHanduk dan jubah di lantai atas. Ayo.");
    expect(prompt).toContain("My personal note:\nHeard while watching with mom.");
  });

  test("asks for per-word glosses in the translation and vocabulary breakdown", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { ocrText: "And look, my loaf of bread riseth." });
    expect(prompt).toContain("- **my loaf of bread** = roti saya");
    expect(prompt).toContain("- **loaf** = ...");
    expect(prompt).toContain("- **bread** = ...");
    expect(prompt).toContain("\"**Per-word breakdown:**\"");
    expect(prompt).toContain("each meaningful word on its own");
    expect(prompt).toContain("**loaf** (noun): ...");
    expect(prompt).toContain("**bread** (noun): ...");
    expect(prompt).toContain("treat phrasal verbs as a single lexical unit");
    expect(prompt).toContain("\"keep up\" -> one entry only; do not list \"keep\" or \"up\"");
  });

  test("asks for GitHub-flavored Markdown that renders in the app", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("Format the answer as GitHub-flavored Markdown");
    expect(prompt).toContain("Split the answer into one fenced code block per heading");
    expect(prompt).toContain("because that gives each block its own copy button in chat");
    expect(prompt).toContain("fences are only transport wrappers; they are not part of the");
    expect(prompt).toContain("Start a new fenced block at every \"##\" section heading and every");
    expect(prompt).toContain("One fence must never contain two headings");
    expect(prompt).toContain("Block 1: section 1 only, starting directly with \"## 1. Terjemahan");
    expect(prompt).toContain("Block 2: only the \"## 2. Bedah Kosakata dan Frasa Penting\" heading,");
    expect(prompt).toContain("with no item content in this block");
    expect(prompt).toContain("One block per vocabulary item in section 2, in source order");
    expect(prompt).toContain("Do not include the \"## 2.\" heading");
    expect(prompt).toContain("A block with only section 3");
    expect(prompt).toContain("A block with only section 4");
    expect(prompt).toContain("emit exactly N + 4 fenced blocks");
    expect(prompt).toContain("```markdown\n## 2. Bedah Kosakata dan Frasa Penting\n```");
    expect(prompt).toContain("```markdown\n### <first vocabulary item>");
    expect(prompt).toContain("Do not add any text before the first fence or after the last fence");
    expect(prompt).toContain("Inside each fence, write normal Markdown");
    expect(prompt).toContain("Do not add any other code fence besides these transport");
    expect(prompt).toContain("starting directly with \"## 1. Terjemahan");
    expect(prompt).not.toContain("Do not wrap the answer in a code fence");
    expect(prompt).toContain("Use \"##\" for the four main section headings");
    expect(prompt).toContain("\"###\" for each");
    expect(prompt).toContain("**Canonical form:**");
    expect(prompt).toContain("**Makna Kamus:**");
    expect(prompt).toContain("**Status Kamus:**");
    expect(prompt).toContain("\"**Per-word breakdown:**\"");
    expect(prompt).toContain("Do not use MDX, JSX, HTML, tables, or custom");
    expect(prompt).toContain("Start every heading and top-level bullet at the left margin");
  });

  test("asks for dictionary-attributed senses and at most two usage examples", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("Padanan:");
    expect(prompt).toContain("**Contoh Penggunaan:**");
    expect(prompt).toContain("**Status Kamus:** terverifikasi");
    expect(prompt).toContain("Keep Makna Kamus to definitions");
    expect(prompt).toContain("at most two English example sentences");
    expect(prompt).toContain("Do not translate the example sentences");
    expect(prompt).toContain("up to three");
    expect(prompt).toContain("contoh susunan sendiri");
    expect(prompt).toContain("never attribute it to");
    expect(prompt).toContain("only when it differs from the canonical");
    expect(prompt).toContain("McGraw-Hill's Dictionary of American Idioms");
    expect(prompt).toContain("The American Heritage Dictionary of Phrasal Verbs");
    expect(prompt).toContain("Farlex Dictionary of Idioms");
    expect(prompt).toContain("List at most three");
    expect(prompt).toContain("if only one dictionary has it");
    expect(prompt).toContain("never invent an entry");
    expect(prompt).toContain("bukan verifikasi kamus");
  });

  test("asks for as many paired English and Indonesian synonyms as fit the selected sense", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("- **Sinonim:**");
    expect(prompt).toContain("  - **strike a chord with** = menyentuh perasaan");
    expect(prompt).toContain("  - **connect with** = terhubung dengan");
    expect(prompt).toContain("List as many synonyms as genuinely fit");
    expect(prompt).toContain("there is no fixed");
    expect(prompt).toContain("Do not repeat the item itself");
    expect(prompt).toContain("do not pad the list with");
    expect(prompt).toContain("synonyms from another sense");
    expect(prompt).toContain("synonym, omit it instead of inventing one");
    expect(prompt).toContain("expressions rather than single words");
    expect(prompt).toContain("explain the mismatch in section 4");
  });

  test("asks for paired antonyms for the same sense with an explicit no-antonym fallback", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).toContain("- **Antonim:**");
    expect(prompt).toContain("  - **leave cold** = tidak menarik bagi");
    expect(prompt).toContain("**Antonim** lists English antonyms");
    expect(prompt).toContain("dictionary sense selected in Makna Kamus");
    expect(prompt).toContain("Do not create an");
    expect(prompt).toContain("antonym by negating the item with \"not\" or \"non-\"");
    expect(prompt).toContain("established dictionary word with that opposite meaning");
    expect(prompt).toContain("use an opposite that belongs to another sense");
    expect(prompt).toContain("Tidak ada antonim yang jelas.");
    expect(prompt).toContain("Apply the same rule to");
    expect(prompt).toContain("**Antonim**: give opposite expressions, not single words");
  });

  test("separates dictionary senses from contextual interpretation and refuses silent idiom substitution", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      kind: "moment",
      contextText: "There's not that much that sets them aside from the people I knew growing up.",
    } as Partial<Capture>));
    expect(prompt).toContain("Every gloss must belong");
    expect(prompt).toContain("an attested dictionary sense");
    expect(prompt).toContain("tidak tercatat di");
    expect(prompt).toContain("do not invent a gloss");
    expect(prompt).toContain("you may translate the likely intended meaning");
    expect(prompt).toContain("Do not substitute a different headword");
    expect(prompt).toContain("\"set apart\" as a sense of \"set aside\"");
    expect(prompt).toContain("Tingkat Keyakinan Makna Kamus");
    expect(prompt).toContain("Tingkat Keyakinan Tafsir Konteks");
    expect(prompt).toContain("Never invent a sense number");
    expect(prompt).toContain("4. Catatan Konteks");
    expect(prompt).toContain("bukan definisi kamus");
  });

  test("uses the normal image prompt when the OCR text is blank", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { ocrText: "   " });
    expect(prompt).toContain("Read the visible English text in the screenshot carefully first");
    expect(prompt).not.toContain("Extracted subtitle text (OCR):");
  });

  test("includes saved text for text captures", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      kind: "text",
      textContent: "I had to shell out for a new laptop.",
    } as Partial<Capture>));
    expect(prompt).toContain("I had to shell out for a new laptop.");
  });

  test("uses the saved subtitle for timestamp-only moments without asking for a screenshot", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      kind: "moment",
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      contextText: "Va-t'en, espèce de crétin.",
      sourceType: "YouTube",
      sourceTitle: "A French film scene",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s",
      translation: "Get out of here, you idiot.",
      personalNote: "Said while running away.",
    } as Partial<Capture>));
    expect(prompt).toContain("saved from a YouTube moment");
    expect(prompt).toContain("Saved subtitle:\nVa-t'en, espèce de crétin.");
    expect(prompt).toContain("Treat the saved subtitle as the exact source");
    expect(prompt).toContain("Get out of here, you idiot.");
    expect(prompt).toContain("Said while running away.");
    expect(prompt).toContain("youtube.com/watch?v=dQw4w9WgXcQ&t=12s");
    expect(prompt).not.toContain("screenshot");
  });

  test("keeps the same four-section output across image, OCR, text-only, text, and moment prompts", () => {
    const imagePrompt = buildAiAnalysisPrompt(makeCapture());
    const ocrPrompt = buildAiAnalysisPrompt(makeCapture(), { ocrText: "Isn't that swell?" });
    const imageTextPrompt = buildAiAnalysisPrompt(makeCapture({ contextText: "Towel and robe upstairs. Go." }), { imageContext: "none" });
    const textPrompt = buildAiAnalysisPrompt(makeCapture({
      kind: "text",
      textContent: "I had to shell out for a new laptop.",
    } as Partial<Capture>));
    const momentPrompt = buildAiAnalysisPrompt(makeCapture({
      kind: "moment",
      contextText: "There's not that much that sets them aside.",
    } as Partial<Capture>));
    const start = "Return only the following four sections";
    const end = "Keep the explanation concise but detailed enough for a personal\nvocabulary archive.";
    const sharedSection = (prompt: string) => prompt.slice(prompt.indexOf(start), prompt.indexOf(end) + end.length);

    expect(sharedSection(imagePrompt)).toBe(sharedSection(ocrPrompt));
    expect(sharedSection(imageTextPrompt)).toBe(sharedSection(ocrPrompt));
    expect(sharedSection(textPrompt)).toBe(sharedSection(ocrPrompt));
    expect(sharedSection(momentPrompt)).toBe(sharedSection(ocrPrompt));
    expect(sharedSection(ocrPrompt)).toContain("- **Antonim:**");
    expect(sharedSection(ocrPrompt)).toContain("Tidak ada antonim yang jelas.");
  });

  test("asks for the same four archive sections without screenshot wording for text captures", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture({
      kind: "text",
      textContent: "I had to shell out for a new laptop.",
      contextText: "Talking about a surprise bill.",
      sourceTitle: "Friends",
    } as Partial<Capture>));
    expect(prompt).toContain("Analyze the saved English text below.");
    expect(prompt).toContain("Treat the saved text as the exact source");
    expect(prompt).toContain("I had to shell out for a new laptop.");
    expect(prompt).toContain("Talking about a surprise bill.");
    expect(prompt).toContain("Explain the result in Indonesian");
    expect(prompt).toContain("Friends");
    expect(prompt).toContain("Return only the following four sections");
    expect(prompt).toContain("1. Terjemahan Bahasa Indonesia");
    expect(prompt).toContain("2. Bedah Kosakata dan Frasa Penting");
    expect(prompt).toContain("3. Tingkat Keyakinan dan Verifikasi Kamus");
    expect(prompt).toContain("4. Catatan Konteks");
    expect(prompt).toContain("- **my loaf of bread** = roti saya");
    expect(prompt).toContain("\"**Per-word breakdown:**\"");
    expect(prompt).toContain("treat phrasal verbs as a single lexical unit");
    expect(prompt).not.toContain("screenshot");
    expect(prompt).not.toContain("OCR");
    expect(prompt).not.toContain("Transcribe");
  });

  test("scopes a Thread paragraph prompt to that paragraph without leaking page context", () => {
    const prompt = buildThreadParagraphAiPrompt(makeCapture({
      kind: "text",
      textContent: "First paragraph about a laptop.\n\nSecond paragraph about a surprise bill.",
      contextText: "Whole-page context that belongs to the page.",
      translation: "Terjemahan halaman.",
      personalNote: "A note about the whole page.",
      sourceType: "Article",
      sourceTitle: "Tech weekly",
    } as Partial<Capture>), "Second paragraph about a surprise bill.", ["surprise bill"]);

    expect(prompt).toContain("Analyze the saved English text below.");
    expect(prompt).toContain("Saved text:\nSecond paragraph about a surprise bill.");
    expect(prompt).toContain("Explain the result in Indonesian");
    expect(prompt).toContain("Only break down these items selected by the user for section 2:");
    expect(prompt).toContain("     - surprise bill");
    expect(prompt).toContain("Article · Tech weekly");
    expect(prompt).toContain("Return only the following four sections");
    expect(prompt).not.toContain("First paragraph about a laptop.");
    expect(prompt).not.toContain("Whole-page context that belongs to the page.");
    expect(prompt).not.toContain("Terjemahan halaman.");
    expect(prompt).not.toContain("A note about the whole page.");
    expect(prompt).not.toContain("screenshot");
  });

  test("restricts section 2 to the vocabulary items the user picked", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { vocabularyItems: ["set aside", "loaf of bread"] });
    expect(prompt).toContain("Only break down these items selected by the user for section 2:");
    expect(prompt).toContain("     - set aside");
    expect(prompt).toContain("     - loaf of bread");
    expect(prompt).toContain("Do not add other words, phrases, phrasal verbs, idioms, or");
    expect(prompt).toContain("still analyze it and say that it is not in the source");
    expect(prompt).not.toContain("Break down important words, phrases, phrasal verbs, idioms, and");
  });

  test("keeps the AI's own vocabulary picks when no items are selected", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { vocabularyItems: [] });
    expect(prompt).toContain("Break down important words, phrases, phrasal verbs, idioms, and");
    expect(prompt).not.toContain("Only break down these items selected");
  });

  test("trims duplicate and blank vocabulary picks before adding them to the prompt", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { vocabularyItems: ["  set aside  ", "SET ASIDE", "", "keep up"] });
    expect(prompt).toContain("     - set aside");
    expect(prompt).toContain("     - keep up");
    expect(prompt.match(/     - set aside/g)).toHaveLength(1);
    expect(prompt).not.toContain("     - SET ASIDE");
  });
});

describe("copyTextToClipboard", () => {
  test("uses the async clipboard API when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      await copyTextToClipboard("hello");
      expect(writeText).toHaveBeenCalledWith("hello");
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
  });
});
