import type { Capture } from "@/types/api";

export { copyTextToClipboard } from "@/lib/clipboard";

function cleaned(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * The copied prompt can point at a dictionary MCP server. `name` is only a
 * hint for the AI client; the prompt always names the lookup_word and
 * search_terms tools so a renamed server still resolves.
 */
export type AiPromptMcp = { name: string | null };

const MAX_MCP_NAME_LENGTH = 80;

function normalizeMcpName(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  // The name is quoted inside the prompt, so quotes and control characters
  // must not reach it. They are stripped or flattened to spaces.
  const normalized = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/"/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MCP_NAME_LENGTH)
    .trim();
  return normalized ? normalized : null;
}

function mcpEvidenceLines(mcpName: string | null): string[] {
  const opening = mcpName
    ? [
        `- Use the connected dictionary MCP server named "${mcpName}" as the first`,
        "  source of dictionary truth. If that name is not available in your client,",
        "  use the MCP server that exposes lookup_word and search_terms. Do not use",
        "  unrelated MCP servers for dictionary evidence.",
      ]
    : [
        "- Use the connected dictionary MCP server as the first source of",
        "  dictionary truth. Use the server that exposes lookup_word and",
        "  search_terms. Do not use unrelated MCP servers for dictionary evidence.",
      ];
  return [
    "Dictionary evidence via MCP:",
    ...opening,
    "- For every item in section 2, call lookup_word with the exact form and",
    "  maxSenses: 4 before writing any definition.",
    "- If lookup_word reports NOT_FOUND, call search_terms with the exact form",
    "  or a shorter prefix. Only look up a candidate that is clearly the same",
    "  lemma.",
    "- Treat the JSON payload as authoritative: senses[].source is the",
    "  dictionary name, senses[].definition is the definition to quote, and",
    "  senses[].sourceUrl is the citation. headword and matchedForm show how",
    "  the exact form maps to the headword.",
    "- Never call a provider failure \"not found\". If providerStatus contains",
    "  timeout, rate_limited, blocked, error, or disabled and senses is empty,",
    "  say the lookup was incomplete.",
    "- Do not skip the lookup because you already know the word. If the MCP",
    "  tools are not available in this chat, say so once in section 3 and mark",
    "  every dictionary claim \"belum terverifikasi\".",
    "- Apply the same evidence rules to every dictionary gloss in section 1.",
    "",
  ];
}

function mcpDictionaryPolicyLines(): string[] {
  return [
    "   - When MCP is enabled, use only the dictionaries returned by the MCP",
    "     payload. List each distinct source once, up to three, in the order",
    "     returned. Do not name a dictionary that is not in the payload.",
    "   - If MCP returned senses from two or more sources, do not add dictionary",
    "     knowledge of your own. If it returned exactly one source, you may add",
    "     at most one supplementary sense only when the MCP sense does not cover",
    "     the context; label it \"Tambahan model (belum terverifikasi)\" and never",
    "     put it in quotation marks or attribute it to a dictionary.",
    "   - If MCP returned no senses and reported NOT_FOUND, write",
    "     \"Status Kamus: tidak ditemukan\". A best-effort reading from your own",
    "     knowledge is allowed only with the label \"Perkiraan model (belum",
    "     terverifikasi)\". If the tool failed or was unavailable, write",
    "     \"Status Kamus: meragukan\" and explain the failure in section 3.",
  ];
}

function dictionaryExampleLines(useMcp: boolean): string[] {
  const dictionaries = useMcp
    ? [
        "  - **Cambridge Dictionary** (via MCP): \"...\" (...). Padanan: ... / ...",
        "  - **The Free Dictionary — Idioms** (via MCP): \"...\" (...). Padanan: ... / ...",
      ]
    : [
        "  - **McGraw-Hill's Dictionary of American Idioms and Phrasal Verbs:** \"...\" (...). Padanan: ... / ...",
        "  - **The American Heritage Dictionary of Phrasal Verbs:** \"...\" (...). Padanan: ... / ...",
        "  - **Farlex Dictionary of Idioms:** \"...\" (...). Padanan: ... / ...",
      ];
  const examples = useMcp
    ? [
        "  - \"...\" — **Cambridge Dictionary** (via MCP)",
        "  - \"...\" — contoh susunan sendiri",
      ]
    : [
        "  - \"...\" — **Farlex Dictionary of Idioms**",
        "  - \"...\" — contoh susunan sendiri",
      ];
  return [
    "### resonate with",
    "- **Canonical form:** resonate with",
    "- **Exact form shown:** resonate with",
    "- **Part of speech:** phrasal verb / idiom (transitive)",
    "- **Makna Kamus:**",
    ...dictionaries,
    "- **Status Kamus:** terverifikasi",
    "- **Contoh Penggunaan:**",
    ...examples,
    "",
  ];
}

function verificationReferenceLines(useMcp: boolean): string[] {
  return useMcp
    ? [
        "   - Name the MCP source and its sourceUrl for each checked entry, and",
        "     list any provider that was blocked, timed out, or disabled.",
      ]
    : [
        "   - Name concrete references, such as Cambridge Dictionary, Oxford",
        "     Learner's Dictionaries, Merriam-Webster, or an etymology/historical",
        "     grammar source for archaic forms.",
      ];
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

function formatContextLines(capture: Capture, { includeSavedText = true, includeContextText = true }: { includeSavedText?: boolean; includeContextText?: boolean } = {}): string[] {
  const lines: string[] = [];
  if (includeSavedText && capture.kind === "text") {
    const text = cleaned(capture.textContent);
    if (text) lines.push(`Saved text:\n${text}`);
  }
  const context = includeContextText ? cleaned(capture.contextText) : null;
  if (context) lines.push(`Context:\n${context}`);
  const translation = cleaned(capture.translation);
  if (translation) lines.push(`My translation draft:\n${translation}`);
  const note = cleaned(capture.personalNote);
  if (note) lines.push(`My personal note:\n${note}`);
  return lines;
}

type AiAnalysisPromptOptions = {
  ocrText?: string | null;
  vocabularyItems?: readonly string[];
  /**
   * Image captures only. "attached" keeps the screenshot-reading prompt;
   * "none" copies the saved text into a prompt that never mentions a
   * screenshot. Text and moment captures ignore this option.
   */
  imageContext?: "attached" | "none";
  /** When set, the prompt asks the AI to check a dictionary MCP first. */
  mcp?: AiPromptMcp | null;
};

function normalizeVocabularyItems(items: readonly string[] | undefined): string[] {
  if (!items) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const value of items) {
    const item = value.replace(/\s+/g, " ").trim();
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(item);
    if (normalized.length === 20) break;
  }
  return normalized;
}

function archiveSectionLines(vocabularyItems: readonly string[] = [], mcp: AiPromptMcp | null = null): string[] {
  const useMcp = mcp !== null;
  const mcpName = mcp ? normalizeMcpName(mcp.name) : null;
  const sectionTwoIntro = vocabularyItems.length > 0
    ? [
        "   - Only break down these items selected by the user for section 2:",
        ...vocabularyItems.map(item => `     - ${item}`),
        "   - Do not add other words, phrases, phrasal verbs, idioms, or",
        "     collocations. If a selected item does not appear in the source text,",
        "     still analyze it and say that it is not in the source.",
      ]
    : [
        "   - Break down important words, phrases, phrasal verbs, idioms, and",
        "     collocations.",
      ];
  return [
    ...(useMcp ? mcpEvidenceLines(mcpName) : []),
    "Return only the following four sections, starting directly with section 1.",
    "Do not repeat the source text as a separate section and do not add other",
    "sections.",
    "",
    "Format the whole answer as GitHub-flavored Markdown so it renders cleanly",
    "in the app:",
    "- Wrap the entire answer in exactly one fenced code block tagged",
    "  \"markdown\". The fence is only a transport wrapper so chat UIs keep the",
    "  raw Markdown when copied; it is not part of the note.",
    "- Do not add any text before or after the outer fence. After the opening",
    "  fence, start directly with \"## 1. Terjemahan Bahasa Indonesia\". Do not",
    "  add a document title or a preamble.",
    "- Inside the fence, write normal Markdown and do not escape Markdown",
    "  characters. Do not add any other code fence.",
    "- Use \"##\" for the four main section headings and \"###\" for each",
    "  vocabulary item in section 2.",
    "- Use \"**Label:**\" for field names and \"-\" for list items. Indent nested",
    "  list items by two spaces.",
    "- Put a blank line before and after every heading, list, and paragraph.",
    "- Start every heading and top-level bullet at the left margin; do not",
    "  indent them.",
    "- Use standard Markdown only. Do not use MDX, JSX, HTML, tables, or custom",
    "  components.",
    "",
    "## 1. Terjemahan Bahasa Indonesia",
    "   - **Terjemahan Natural:** give a natural Indonesian translation of the",
    "     passage as written. It may flow, but it is a translation of the",
    "     passage, not evidence for the meaning of any individual word or",
    "     phrase. If a nonstandard form is understandable but not the standard",
    "     idiom, you may translate the likely intended meaning, but mark that",
    "     choice as an inference.",
    "   - **Terjemahan Kata per Kata:** put each source item on its own bullet",
    "     in the form \"- **English** = Indonesian\". Every gloss must belong to",
    "     an attested dictionary sense of the exact form or its canonical",
    "     headword. If no dictionary sense fits, write \"tidak tercatat di",
    "     kamus\" and do not invent a gloss.",
    "   - Do not repair the source. If the exact form looks like a slip or a",
    "     mixed idiom, keep the exact form as the entry (with its own canonical",
    "     headword) and put the likely intended form in section 4 only.",
    "   - For a multi-word expression that is not a phrasal verb, show both",
    "     the phrase gloss and the individual word glosses. Write the example",
    "     at the left margin, like this:",
    "",
    "- **my loaf of bread** = roti saya",
    "  - **loaf** = ...",
    "  - **bread** = ...",
    "",
    "   - Exception: keep phrasal verbs as one unit. Do not break \"keep up\"",
    "     into \"keep\" and \"up\".",
    "   - If the text has a figurative, contextual, or double meaning, mention",
    "     it briefly, but label it as context, not as a dictionary meaning.",
    "",
    "## 2. Bedah Kosakata dan Frasa Penting",
    ...sectionTwoIntro,
    "   - Give each item its own \"###\" heading named with the canonical form.",
    "   - Use this Markdown shape for every item, written at the left margin:",
    "",
    ...dictionaryExampleLines(useMcp),
    "   - **Exact form shown** copies the item exactly as it appears in the",
    "     source, including inflection; do not normalize it.",
    "   - **Part of speech** uses the label the dictionary gives. For a verb,",
    "     note transitivity; for an idiom, say idiom.",
    "   - **Makna Kamus** must name the dictionary and the sense number or",
    "     wording. Include the headword only when it differs from the canonical",
    "     form. Quote the English definition exactly, add a short Indonesian",
    "     gloss for that sense, then add \"Padanan:\" with natural Indonesian",
    "     equivalents separated by \" / \". Do not replace the definition with",
    "     an Indonesian paraphrase. Keep Makna Kamus to definitions and",
    "     glosses only; put example sentences in Contoh Penggunaan instead.",
    ...(useMcp ? mcpDictionaryPolicyLines() : [
      "   - Choose dictionaries that actually carry the headword. For idioms,",
      "     phrasal verbs, and fixed phrases, prefer idiom and phrasal-verb",
      "     dictionaries such as McGraw-Hill's Dictionary of American Idioms and",
      "     Phrasal Verbs, The American Heritage Dictionary of Phrasal Verbs, and",
      "     the Farlex Dictionary of Idioms. For single words, use general",
      "     learner's dictionaries such as Cambridge, Oxford Learner's,",
      "     Merriam-Webster, Collins, or Longman. List at most three",
      "     dictionaries, and never invent an entry for a dictionary that does",
      "     not carry the item; if only one dictionary has it, list only that",
      "     one. If you cannot reproduce a definition exactly, paraphrase it and",
      "     write \"belum terverifikasi\" instead of using quotation marks.",
    ]),
    "   - **Status Kamus** describes whether a listed dictionary sense matches",
    "     this context, not whether the headword exists. Write exactly one of:",
    "     terverifikasi (a listed sense matches), tidak ditemukan (no listed",
    "     sense matches), or meragukan (the entry or sense is uncertain). Do",
    "     not add a reason here; section 3 carries the verification detail.",
    "   - **Contoh Penggunaan** gives at most two English example sentences per",
    "     item. If more than one listed sense could fit and the context does",
    "     not select one, you may give one example per sense, up to three",
    "     total. Each example must be one complete sentence that uses the item",
    "     in the sense it illustrates. Do not translate the example sentences;",
    "     the gloss and Padanan already carry the meaning. When you quote an",
    "     example printed in a dictionary, name that dictionary after the",
    "     sentence; when you write your own, append \"contoh susunan sendiri\"",
    "     and never attribute it to a dictionary. Do not invent quotations.",
    "     If Status Kamus is \"tidak ditemukan\" or \"meragukan\", write the",
    "     field as \"**Contoh Penggunaan (ilustratif, bukan verifikasi kamus):**\"",
    "     and do not present the examples as proof of a dictionary sense.",
    "   - If more than one listed sense could fit, show the candidates and say",
    "     which one the context selects. Do not silently pick one.",
    "   - Do not substitute a different headword. For example, do not present",
    "     \"set apart\" as a sense of \"set aside\". If the context needs",
    "     \"distinguish\", analyze \"set aside\" with its own senses and put",
    "     \"set apart\" in section 4 as a likely intended form.",
    "   - For multi-word items that are not phrasal verbs (including compound",
    "     nouns, idioms, collocations, and fixed phrases), keep the whole",
    "     phrase as one entry, then add a clearly separated",
    "     \"**Per-word breakdown:**\" block with each meaningful word on its own",
    "     bullet, followed by its Indonesian meaning and part of speech. Do not",
    "     combine the per-word meanings into one sentence. Then state the meaning",
    "     of the whole item.",
    "",
    "     Example, written at the left margin:",
    "",
    "- **Per-word breakdown:**",
    "  - **loaf** (noun): ...",
    "  - **bread** (noun): ...",
    "",
    "   - Exception: treat phrasal verbs as a single lexical unit. Do not",
    "     create a per-word breakdown for them.",
    "     Example: \"keep up\" -> one entry only; do not list \"keep\" or \"up\".",
    "",
    "## 3. Tingkat Keyakinan dan Verifikasi Kamus",
    "   - **Tingkat Keyakinan Makna Kamus:** state high, medium, or low with a",
    "     short reason (a percentage is optional).",
    "   - **Tingkat Keyakinan Tafsir Konteks:** state this separately with a",
    "     short reason.",
    "   - **Hal yang Perlu Diverifikasi:** list the exact entries, sense",
    "     numbers, or transcript points to check.",
    ...verificationReferenceLines(useMcp),
    "   - Never invent a sense number or a dictionary quotation. If you cannot",
    "     verify it, write \"belum terverifikasi\" and list what to check.",
    "",
    "## 4. Catatan Konteks (untuk kolom Note — bukan definisi kamus)",
    "   - Put contextual readings, likely intended forms, slip-of-the-tongue",
    "     repairs, or personal observations here, never in section 2.",
    "   - Prefix each point with \"**Catatan:**\".",
    "   - If there is nothing to add, write \"Tidak ada catatan konteks.\"",
    "",
    "Keep the explanation concise but detailed enough for a personal",
    "vocabulary archive.",
  ];
}

function archiveContextLines(capture: Capture, label: string, { includeSavedText = true, includeContextText = true }: { includeSavedText?: boolean; includeContextText?: boolean } = {}): string[] {
  const contextLines = formatContextLines(capture, { includeSavedText, includeContextText });
  return [
    "Known source information:",
    formatSourceLine(capture),
    "",
    label,
    contextLines.length > 0 ? contextLines.join("\n\n") : "None recorded yet.",
    "",
  ];
}

function buildImageAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[], mcp: AiPromptMcp | null): string {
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
    ...archiveSectionLines(vocabularyItems, mcp),
    "",
    ...archiveContextLines(capture, "Existing context or notes:"),
  ].join("\n");
}

function buildImageOcrAiAnalysisPrompt(capture: Capture, ocrText: string, vocabularyItems: readonly string[], mcp: AiPromptMcp | null): string {
  return [
    "Analyze the English subtitle text below. It was extracted from the",
    "screenshot with OCR. No screenshot is attached; work from the extracted",
    "text only.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Extracted subtitle text (OCR):",
    ocrText,
    "",
    "Grounding rules:",
    "",
    "1. Treat the extracted text as the primary transcription. Do not ask for",
    "   the screenshot. Mark any unreadable or uncertain words.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text.",
    "",
    ...archiveSectionLines(vocabularyItems, mcp),
    "",
    ...archiveContextLines(capture, "Existing context or notes:"),
  ].join("\n");
}

/**
 * The text a screenshot capture can fall back to when the user copies the
 * no-image prompt. Context is the saved reading; the OCR suggestion is only a
 * tentative transcription kept for readings the backfill did not trust.
 */
export function imageTextOnlySourceText(capture: Pick<Capture, "contextText" | "ocrText">): string | null {
  return cleaned(capture.contextText) ?? cleaned(capture.ocrText);
}

function buildImageTextAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[], mcp: AiPromptMcp | null): string {
  const savedText = cleaned(capture.contextText);
  const ocrSuggestion = savedText ? null : cleaned(capture.ocrText);
  const sourceLabel = savedText
    ? "Saved text:"
    : ocrSuggestion
      ? "OCR suggestion (unverified; treat it as a tentative transcription):"
      : "Saved text:";
  return [
    "Analyze the English dialogue or text below. No screenshot is attached;",
    "work only from the text saved with this capture.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    sourceLabel,
    savedText ?? ocrSuggestion ?? "None recorded. Ask the user to paste the English text before analyzing.",
    "",
    "Grounding rules:",
    "",
    "1. Treat the text above as the exact source. Do not silently rewrite or",
    "   complete it. Mark any unreadable, missing, or uncertain parts.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text.",
    "3. Do not ask for a screenshot. Analyze only the text provided here.",
    "",
    ...archiveSectionLines(vocabularyItems, mcp),
    "",
    ...archiveContextLines(capture, "Existing translation or notes:", { includeSavedText: false, includeContextText: false }),
  ].join("\n");
}

function buildTextAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[], mcp: AiPromptMcp | null): string {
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
    ...archiveSectionLines(vocabularyItems, mcp),
    "",
    ...archiveContextLines(capture, "Existing context, translation, or notes:", { includeSavedText: false }),
  ].join("\n");
}

function buildMomentAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[], mcp: AiPromptMcp | null): string {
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
    ...archiveSectionLines(vocabularyItems, mcp),
    "",
    "Known source information:",
    formatSourceLine(capture),
    "",
    "Existing translation or notes:",
    notes.length > 0 ? notes.join("\n\n") : "None recorded yet.",
    "",
  ].join("\n");
}

export function buildAiAnalysisPrompt(capture: Capture, options: AiAnalysisPromptOptions = {}): string {
  const vocabularyItems = normalizeVocabularyItems(options.vocabularyItems);
  const mcp = options.mcp ?? null;
  if (capture.kind === "text") return buildTextAiAnalysisPrompt(capture, vocabularyItems, mcp);
  if (capture.kind === "moment") return buildMomentAiAnalysisPrompt(capture, vocabularyItems, mcp);
  const ocrText = cleaned(options.ocrText);
  if (ocrText) return buildImageOcrAiAnalysisPrompt(capture, ocrText, vocabularyItems, mcp);
  return options.imageContext === "none"
    ? buildImageTextAiAnalysisPrompt(capture, vocabularyItems, mcp)
    : buildImageAiAnalysisPrompt(capture, vocabularyItems, mcp);
}
