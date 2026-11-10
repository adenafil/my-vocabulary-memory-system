import { afterEach, describe, expect, test, vi } from "vitest";
import { buildAiAnalysisPrompt, copyTextToClipboard } from "./ai-prompt";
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
    expect(prompt).toContain("Format the whole answer as GitHub-flavored Markdown");
    expect(prompt).toContain("Wrap the entire answer in exactly one fenced code block tagged");
    expect(prompt).toContain("\"markdown\". The fence is only a transport wrapper");
    expect(prompt).toContain("Do not add any text before or after the outer fence");
    expect(prompt).toContain("Inside the fence, write normal Markdown");
    expect(prompt).toContain("Do not add any other code fence");
    expect(prompt).toContain("fence, start directly with \"## 1. Terjemahan Bahasa Indonesia\"");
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

  test("keeps the same four-section output across image, OCR, and text prompts", () => {
    const imagePrompt = buildAiAnalysisPrompt(makeCapture());
    const ocrPrompt = buildAiAnalysisPrompt(makeCapture(), { ocrText: "Isn't that swell?" });
    const textPrompt = buildAiAnalysisPrompt(makeCapture({
      kind: "text",
      textContent: "I had to shell out for a new laptop.",
    } as Partial<Capture>));
    const start = "Return only the following four sections";
    const end = "Keep the explanation concise but detailed enough for a personal\nvocabulary archive.";
    const sharedSection = (prompt: string) => prompt.slice(prompt.indexOf(start), prompt.indexOf(end) + end.length);

    expect(sharedSection(imagePrompt)).toBe(sharedSection(ocrPrompt));
    expect(sharedSection(textPrompt)).toBe(sharedSection(ocrPrompt));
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

  test("keeps MCP guidance out of the prompt when no MCP is selected", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture());
    expect(prompt).not.toContain("Dictionary evidence via MCP:");
    expect(prompt).not.toContain("lookup_word");
    expect(prompt).not.toContain("search_terms");
    expect(prompt).not.toContain("(via MCP)");
  });

  test("names the configured dictionary MCP and its tools", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "lexicon" } });
    expect(prompt).toContain("Dictionary evidence via MCP:");
    expect(prompt).toContain("dictionary MCP server named \"lexicon\"");
    expect(prompt).toContain("lookup_word");
    expect(prompt).toContain("search_terms");
    expect(prompt).toContain("maxSenses: 4");
    expect(prompt).toContain("NOT_FOUND");
    expect(prompt).toContain("providerStatus");
    expect(prompt).toContain("(via MCP)");
    expect(prompt).toContain("Status Kamus: tidak ditemukan");
    expect(prompt).toContain("Tambahan model (belum terverifikasi)");
    expect(prompt).toContain("Perkiraan model (belum");
    expect(prompt).toContain("Status Kamus: meragukan");
    expect(prompt).not.toContain("McGraw-Hill's Dictionary of American Idioms and");
  });

  test("uses generic MCP wording when no server name is configured", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: null } });
    expect(prompt).toContain("Use the connected dictionary MCP server as the first source");
    expect(prompt).toContain("lookup_word");
    expect(prompt).toContain("search_terms");
    expect(prompt).not.toContain("server named \"");
  });

  test("normalizes the MCP server name and treats blank names as generic", () => {
    const spaced = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "  my   lexicon \n remote  " } });
    expect(spaced).toContain("dictionary MCP server named \"my lexicon remote\"");

    const blank = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "   " } });
    expect(blank).toContain("Use the connected dictionary MCP server as the first source");
    expect(blank).not.toContain("server named \"");
  });

  test("strips quotes and control characters from the MCP server name", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "  lex\"icon\u0000 remote  " } });
    expect(prompt).toContain("dictionary MCP server named \"lexicon remote\"");
    expect(prompt).not.toContain("lex\"icon");
  });

  test("marks provider failures as incomplete instead of not found", () => {
    const prompt = buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "lexicon" } });
    expect(prompt).toContain("Never call a provider failure \"not found\"");
    expect(prompt).toContain("timeout, rate_limited, blocked, error, or disabled");
    expect(prompt).toContain("say the lookup was incomplete");
  });

  test("adds MCP guidance to every capture kind", () => {
    const prompts = [
      buildAiAnalysisPrompt(makeCapture(), { mcp: { name: "lexicon" } }),
      buildAiAnalysisPrompt(makeCapture(), { ocrText: "Isn't that swell?", mcp: { name: "lexicon" } }),
      buildAiAnalysisPrompt(makeCapture({ contextText: "Towel and robe upstairs. Go." }), { imageContext: "none", mcp: { name: "lexicon" } }),
      buildAiAnalysisPrompt(makeCapture({ kind: "text", textContent: "I had to shell out." } as Partial<Capture>), { mcp: { name: "lexicon" } }),
      buildAiAnalysisPrompt(makeCapture({ kind: "moment", imageUrl: null, contextText: "Va-t'en." } as Partial<Capture>), { mcp: { name: "lexicon" } }),
    ];
    for (const prompt of prompts) {
      expect(prompt).toContain("Dictionary evidence via MCP:");
      expect(prompt).toContain("dictionary MCP server named \"lexicon\"");
      expect(prompt).toContain("lookup_word");
    }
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
