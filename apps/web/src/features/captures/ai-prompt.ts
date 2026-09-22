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

function formatContextLines(capture: Capture): string[] {
  const lines: string[] = [];
  if (capture.kind === "text") {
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

export function buildAiAnalysisPrompt(capture: Capture): string {
  const contextLines = formatContextLines(capture);
  return [
    "Analyze the English dialogue or text in the attached screenshot.",
    "Explain the result in Indonesian.",
    "",
    "Follow these rules:",
    "",
    "1. Transcribe the exact visible English text first. Do not silently",
    "   correct or complete it. Mark any unreadable or uncertain words.",
    "2. Give a natural Indonesian translation, not only a word-for-word",
    "   translation.",
    "3. Explain the sentence structure, including fragments, ellipsis,",
    "   implied subjects, verbs, or objects.",
    "4. Break down important words, phrases, phrasal verbs, idioms, and",
    "   collocations. For each useful item, provide:",
    "   - canonical form",
    "   - exact form shown",
    "   - part of speech",
    "   - meaning in this specific context",
    "5. Explain the tone, intention, and pragmatics of the dialogue.",
    "6. Clearly separate:",
    "   - what is explicitly visible in the screenshot",
    "   - what is a reasonable contextual inference",
    "7. Do not invent plot details, speakers, relationships, or background",
    "   that cannot be established from the screenshot.",
    "8. Mention alternative interpretations when the text is ambiguous.",
    "9. State your confidence and tell me what should be verified in a",
    "   dictionary or another reliable source.",
    "",
    "Keep the explanation concise but detailed enough for a personal",
    "vocabulary archive.",
    "",
    "Known source information:",
    formatSourceLine(capture),
    "",
    "Existing context or notes:",
    contextLines.length > 0 ? contextLines.join("\n\n") : "None recorded yet.",
    "",
  ].join("\n");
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
