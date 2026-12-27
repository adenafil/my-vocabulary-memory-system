import type { Capture } from "@/types/api";

export { copyTextToClipboard } from "@/lib/clipboard";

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

function archiveSectionLines(vocabularyItems: readonly string[] = []): string[] {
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
    "Return only the following four sections, starting directly with section 1.",
    "Do not repeat the source text as a separate section and do not add other",
    "sections.",
    "",
    "Format the answer as GitHub-flavored Markdown so it renders cleanly in",
    "the app:",
    "- Split the answer into one fenced code block per heading, tagged",
    "  \"markdown\", because that gives each block its own copy button in chat",
    "  UIs. The fences are only transport wrappers; they are not part of the",
    "  note.",
    "- Start a new fenced block at every \"##\" section heading and every",
    "  \"###\" vocabulary item heading. Close the previous fence immediately",
    "  before the next heading. One fence must never contain two headings.",
    "- Use exactly these blocks, in this order:",
    "  1. Block 1: section 1 only, starting directly with \"## 1. Terjemahan",
    "     Bahasa Indonesia\".",
    "  2. Block 2: only the \"## 2. Bedah Kosakata dan Frasa Penting\" heading,",
    "     with no item content in this block.",
    "  3. One block per vocabulary item in section 2, in source order. Each",
    "     block starts with that item's \"###\" heading and ends after that",
    "     item's last bullet. Do not include the \"## 2.\" heading.",
    "  4. A block with only section 3, starting with \"## 3. Tingkat Keyakinan",
    "     dan Verifikasi Kamus\".",
    "  5. A block with only section 4, starting with \"## 4. Catatan Konteks",
    "     (untuk kolom Note — bukan definisi kamus)\".",
    "- Follow this exact block layout, replacing the placeholder lines with",
    "  real content:",
    "",
    "```markdown",
    "## 1. Terjemahan Bahasa Indonesia",
    "...section 1 content...",
    "```",
    "```markdown",
    "## 2. Bedah Kosakata dan Frasa Penting",
    "```",
    "```markdown",
    "### <first vocabulary item>",
    "...that item's fields...",
    "```",
    "```markdown",
    "### <second vocabulary item>",
    "...that item's fields...",
    "```",
    "```markdown",
    "## 3. Tingkat Keyakinan dan Verifikasi Kamus",
    "...section 3 content...",
    "```",
    "```markdown",
    "## 4. Catatan Konteks (untuk kolom Note — bukan definisi kamus)",
    "...section 4 content...",
    "```",
    "",
    "- With N vocabulary items, emit exactly N + 4 fenced blocks.",
    "- Do not add any text before the first fence or after the last fence. Do",
    "  not add a document title or a preamble.",
    "- Inside each fence, write normal Markdown and do not escape Markdown",
    "  characters. Do not add any other code fence besides these transport",
    "  fences.",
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
    "   - Use this Markdown shape inside each item's own fence, written at the",
    "     left margin:",
    "",
    "### resonate with",
    "- **Canonical form:** resonate with",
    "- **Exact form shown:** resonate with",
    "- **Part of speech:** phrasal verb / idiom (transitive)",
    "- **Makna Kamus:**",
    "  - **McGraw-Hill's Dictionary of American Idioms and Phrasal Verbs:** \"...\" (...). Padanan: ... / ...",
    "  - **The American Heritage Dictionary of Phrasal Verbs:** \"...\" (...). Padanan: ... / ...",
    "  - **Farlex Dictionary of Idioms:** \"...\" (...). Padanan: ... / ...",
    "- **Status Kamus:** terverifikasi",
    "- **Contoh Penggunaan:**",
    "  - \"...\" — **Farlex Dictionary of Idioms**",
    "  - \"...\" — contoh susunan sendiri",
    "- **Sinonim:**",
    "  - **strike a chord with** = menyentuh perasaan",
    "  - **connect with** = terhubung dengan",
    "- **Antonim:**",
    "  - **leave cold** = tidak menarik bagi",
    "",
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
    "   - **Sinonim** lists English synonyms of the canonical form, each",
    "     paired with its Indonesian gloss as \"- **English** = Indonesian\",",
    "     one pair per nested bullet. List as many synonyms as genuinely fit",
    "     the dictionary sense selected in Makna Kamus; there is no fixed",
    "     limit. Do not repeat the item itself, and do not pad the list with",
    "     synonyms from another sense or with near-synonyms that change the",
    "     register or connotation. Base the list on dictionary or thesaurus",
    "     entries such as the Merriam-Webster Thesaurus, Cambridge, or Oxford",
    "     Learner's Thesaurus. Do not name a source per synonym because Makna",
    "     Kamus already carries the dictionaries; if you cannot verify a",
    "     synonym, omit it instead of inventing one.",
    "   - **Antonim** lists English antonyms of the canonical form for the same",
    "     dictionary sense selected in Makna Kamus, each paired with its",
    "     Indonesian gloss as \"- **English** = Indonesian\", one pair per nested",
    "     bullet. List only genuine opposites supported by dictionary or",
    "     thesaurus entries such as the Merriam-Webster Thesaurus, Cambridge, or",
    "     Oxford Learner's Thesaurus; do not invent one. Do not create an",
    "     antonym by negating the item with \"not\" or \"non-\". A derived form",
    "     with a negative prefix, such as \"unhappy\", is acceptable only when",
    "     it is an established dictionary word with that opposite meaning.",
    "     Do not use an opposite that belongs to another sense. Do not name a",
    "     source per antonym because Makna Kamus already carries the",
    "     dictionaries. If no genuine antonym exists, write",
    "     \"Tidak ada antonim yang jelas.\"",
    "   - For a phrasal verb, idiom, or fixed phrase, give equivalent",
    "     expressions rather than single words. Apply the same rule to",
    "     **Antonim**: give opposite expressions, not single words. If the",
    "     exact form is a slip or an archaic form, give synonyms and antonyms",
    "     of the likely intended form and explain the mismatch in section 4.",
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
    "   - Name concrete references, such as Cambridge Dictionary, Oxford",
    "     Learner's Dictionaries, Merriam-Webster, or an etymology/historical",
    "     grammar source for archaic forms.",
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

function buildImageAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[]): string {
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
    ...archiveSectionLines(vocabularyItems),
    "",
    ...archiveContextLines(capture, "Existing context or notes:"),
  ].join("\n");
}

function buildImageOcrAiAnalysisPrompt(capture: Capture, ocrText: string, vocabularyItems: readonly string[]): string {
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
    ...archiveSectionLines(vocabularyItems),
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

function buildImageTextAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[]): string {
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
    ...archiveSectionLines(vocabularyItems),
    "",
    ...archiveContextLines(capture, "Existing translation or notes:", { includeSavedText: false, includeContextText: false }),
  ].join("\n");
}

function buildTextAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[]): string {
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
    ...archiveSectionLines(vocabularyItems),
    "",
    ...archiveContextLines(capture, "Existing context, translation, or notes:", { includeSavedText: false }),
  ].join("\n");
}

function buildMomentAiAnalysisPrompt(capture: Capture, vocabularyItems: readonly string[]): string {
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
    ...archiveSectionLines(vocabularyItems),
    "",
    "Known source information:",
    formatSourceLine(capture),
    "",
    "Existing translation or notes:",
    notes.length > 0 ? notes.join("\n\n") : "None recorded yet.",
    "",
  ].join("\n");
}

/**
 * Paragraph-scoped prompt for one Thread paragraph. It mirrors the text
 * capture prompt and uses only that paragraph's text as the source, so the
 * whole-page context, translation, and notes never leak in.
 */
export function buildThreadParagraphAiPrompt(capture: Capture, paragraphText: string, vocabularyItems: readonly string[] = []): string {
  const normalizedItems = normalizeVocabularyItems(vocabularyItems);
  return [
    "Analyze the saved English text below.",
    "Explain the result in Indonesian. Keep the English words and phrases",
    "being analyzed in their original form.",
    "",
    "Saved text:",
    cleaned(paragraphText) ?? "None recorded.",
    "",
    "Grounding rules:",
    "",
    "1. Treat the saved text as the exact source. Do not silently rewrite or",
    "   complete it. Mark any ambiguous or uncertain parts.",
    "2. Do not invent plot details, speakers, relationships, or background that",
    "   cannot be established from the text.",
    "",
    ...archiveSectionLines(normalizedItems),
    "",
    "Known source information:",
    formatSourceLine(capture),
    "",
  ].join("\n");
}

export function buildAiAnalysisPrompt(capture: Capture, options: AiAnalysisPromptOptions = {}): string {
  const vocabularyItems = normalizeVocabularyItems(options.vocabularyItems);
  if (capture.kind === "text") return buildTextAiAnalysisPrompt(capture, vocabularyItems);
  if (capture.kind === "moment") return buildMomentAiAnalysisPrompt(capture, vocabularyItems);
  const ocrText = cleaned(options.ocrText);
  if (ocrText) return buildImageOcrAiAnalysisPrompt(capture, ocrText, vocabularyItems);
  return options.imageContext === "none"
    ? buildImageTextAiAnalysisPrompt(capture, vocabularyItems)
    : buildImageAiAnalysisPrompt(capture, vocabularyItems);
}
