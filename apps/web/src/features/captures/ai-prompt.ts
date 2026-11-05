import type { Capture } from "@/types/api";

function cleaned(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function formatSourceLine(capture: Capture): string {
  const parts = [
    cleaned(capture.sourceType),
    cleaned(capture.sourceTitle),
    cleaned(capture.sourceDetail),
    cleaned(capture.sourceUrl),
    cleaned(capture.encounteredAt),
    cleaned(capture.sessionName),
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : "Not recorded.";
}

function formatContextLines(capture: Capture, { includeSavedText = true }: { includeSavedText?: boolean } = {}): string[] {
  const lines: string[] = [];
  if (includeSavedText && capture.kind === "text") {
    const text = cleaned(capture.textContent);
    if (text) lines.push(`Saved text:\n${text}`);
  }
  const context = cleaned(capture.contextText);
  if (context) lines.push(`Context:\n${context}`);
  const translation = cleaned(capture.translation);
  if (translation) lines.push(`My translation draft:\n${translation}`);
  const note = cleaned(capture.personalNote);
  if (note) lines.push(`My personal note:\n${note}`);
  return lines;
}

const archiveSectionLines = [
  "Return only the following three sections, starting directly with section 1.",
  "Do not repeat the source text as a separate section and do not add other",
  "sections.",
  "",
  "1. Terjemahan Bahasa Indonesia",
  "   - Give a natural Indonesian translation, not only a word-for-word",
  "     translation. Label it \"Terjemahan Natural\".",
  "   - Then give a word-by-word translation. Label it \"Terjemahan Kata per",
  "     Kata\". Match each Indonesian gloss to its English source. For a",
  "     multi-word expression that is not a phrasal verb, show both the",
  "     phrase gloss and the individual word glosses, for example:",
  "     \"my loaf of bread = roti saya; loaf = ...; bread = ...\".",
  "   - Exception: keep phrasal verbs as one unit. Do not break \"keep up\"",
  "     into \"keep\" and \"up\".",
  "   - If the text has a figurative, contextual, or double meaning, mention",
  "     it briefly in this section.",
  "",
  "2. Bedah Kosakata dan Frasa Penting",
  "   - Break down important words, phrases, phrasal verbs, idioms, and",
  "     collocations.",
  "   - For each item, provide:",
  "     - canonical form",
  "     - exact form shown",
  "     - part of speech",
  "     - meaning in this specific context",
  "   - For multi-word items that are not phrasal verbs (including compound",
  "     nouns, idioms, collocations, and fixed phrases), keep the whole",
  "     phrase as one entry, then add a clearly separated \"Per-word",
  "     breakdown\" with each meaningful word on its own line, followed by",
  "     its Indonesian meaning and part of speech. Do not combine the",
  "     per-word meanings into one sentence. Then state the meaning of the",
  "     whole item.",
  "     Example:",
  "       \"loaf of bread\" (noun phrase): ...",
  "         - loaf (noun): ...",
  "         - bread (noun): ...",
  "   - Exception: treat phrasal verbs as a single lexical unit. Do not",
  "     create a per-word breakdown for them.",
  "     Example: \"keep up\" -> one entry only; do not list \"keep\" or \"up\".",
  "",
  "3. Tingkat Keyakinan dan Verifikasi Kamus",
  "   - State \"Tingkat Keyakinan\" with a short reason (for example, high,",
  "     medium, or low, with a percentage if helpful).",
  "   - State \"Hal yang Perlu Diverifikasi\" with the exact points to check.",
  "   - Name concrete references, such as Cambridge Dictionary, Oxford",
  "     Learner's Dictionaries, Merriam-Webster, or an etymology/historical",
  "     grammar source for archaic forms.",
  "",
  "Keep the explanation concise but detailed enough for a personal",
  "vocabulary archive.",
];

function archiveContextLines(capture: Capture, label: string, { includeSavedText = true }: { includeSavedText?: boolean } = {}): string[] {
  const contextLines = formatContextLines(capture, { includeSavedText });
  return [
    "Known source information:",
    formatSourceLine(capture),
    "",
    label,
    contextLines.length > 0 ? contextLines.join("\n\n") : "None recorded yet.",
    "",
  ];
}

function buildImageAiAnalysisPrompt(capture: Capture): string {
  return [
    "Analyze the English dialogue or text in the attached screenshot.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Grounding rules:",
    "",
    "1. Read the visible English text in the screenshot carefully first. Do not",
    "   silently correct or complete it. Mark any unreadable or uncertain words.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the screenshot.",
    "",
    ...archiveSectionLines,
    "",
    ...archiveContextLines(capture, "Existing context or notes:"),
  ].join("\n");
}

function buildImageOcrAiAnalysisPrompt(capture: Capture, ocrText: string): string {
  return [
    "Analyze the English subtitle text below. It was extracted from the",
    "screenshot with OCR; the screenshot itself is optional.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Extracted subtitle text (OCR):",
    ocrText,
    "",
    "Grounding rules:",
    "",
    "1. Treat the extracted text as the primary transcription. If a screenshot",
    "   is attached, use it to verify the text and correct only obvious OCR",
    "   slips. Do not silently rewrite or complete it. Mark any unreadable or",
    "   uncertain words.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text or an attached screenshot.",
    "",
    ...archiveSectionLines,
    "",
    ...archiveContextLines(capture, "Existing context or notes:"),
  ].join("\n");
}

function buildTextAiAnalysisPrompt(capture: Capture): string {
  // The saved passage sits at the top here, so the context block skips it.
  return [
    "Analyze the saved English text below.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Saved text:",
    cleaned(capture.textContent) ?? "None recorded.",
    "",
    "Grounding rules:",
    "",
    "1. Treat the saved text as the exact source. Do not silently rewrite or",
    "   complete it. Mark any ambiguous or uncertain parts.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text.",
    "",
    ...archiveSectionLines,
    "",
    ...archiveContextLines(capture, "Existing context, translation, or notes:", { includeSavedText: false }),
  ].join("\n");
}

function buildMomentAiAnalysisPrompt(capture: Capture): string {
  const notes = [
    cleaned(capture.translation) ? `My translation draft:\n${capture.translation!.trim()}` : null,
    cleaned(capture.personalNote) ? `My personal note:\n${capture.personalNote!.trim()}` : null,
  ].filter((line): line is string => line !== null);

  return [
    "Analyze the English subtitle below. It was saved from a YouTube moment",
    "without a still frame.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Saved subtitle:",
    cleaned(capture.contextText) ?? "None recorded.",
    "",
    "Grounding rules:",
    "",
    "1. Treat the saved subtitle as the exact source. Do not silently rewrite",
    "   or complete it. Mark any ambiguous or uncertain parts.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text.",
    "",
    ...archiveSectionLines,
    "",
    "Known source information:",
    formatSourceLine(capture),
    "",
    "Existing translation or notes:",
    notes.length > 0 ? notes.join("\n\n") : "None recorded yet.",
    "",
  ].join("\n");
}

export function buildAiAnalysisPrompt(capture: Capture, options: { ocrText?: string | null } = {}): string {
  if (capture.kind === "text") return buildTextAiAnalysisPrompt(capture);
  if (capture.kind === "moment") return buildMomentAiAnalysisPrompt(capture);
  const ocrText = cleaned(options.ocrText);
  return ocrText ? buildImageOcrAiAnalysisPrompt(capture, ocrText) : buildImageAiAnalysisPrompt(capture);
}

export async function copyTextToClipboard(text: string): Promise<void> {
  const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (clipboard?.writeText) {
    await clipboard.writeText(text);
    return;
  }
  if (typeof document === "undefined") throw new Error("Clipboard is not available.");
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const succeeded = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!succeeded) throw new Error("Clipboard copy failed.");
}
