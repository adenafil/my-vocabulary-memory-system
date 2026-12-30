import { describe, expect, test } from "vitest";
import { normalizeAiPartOfSpeech } from "./part-of-speech";
import { looksLikeAiVocabularyResult, parseAiVocabularyResult } from "./ai-result-parser";

const geminiStyle = "```markdown\n## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Utang budi juga saya miliki.\n```\n```markdown\n## 2. Bedah Kosakata dan Frasa Penting\n```\n```markdown\n### nagged\n\n- **Canonical form:** nag\n- **Exact form shown:** nagged\n- **Part of speech:** verb (transitive)\n- **Makna Kamus:**\n  - **Cambridge Dictionary:** \"to criticize or complain repeatedly\" (mengkritik atau mengeluh berulang kali). Padanan: mengomeli.\n  - **Oxford Learner's Dictionary:** \"to keep complaining to somebody\" (terus mengeluh). Padanan: mengomeli.\n- **Status Kamus:** terverifikasi\n- **Contoh Penggunaan:**\n  - \"He keeps nagging me to paint the fence.\" — **Oxford Learner's Dictionary**\n- **Sinonim:**\n  - **pester** = mengganggu terus-menerus\n- **Antonim:**\n  - **leave alone** = membiarkan\n```\n```markdown\n### fold\n\n- **Canonical form:** fold\n- **Exact form shown:** fold\n- **Part of speech:** noun (countable / singular with *the*)\n- **Makna Kamus:**\n  - **Oxford Learner's Dictionary:** \"a group of people who share the same ideas\" (sekelompok orang). Padanan: kelompok.\n- **Status Kamus:** terverifikasi\n- **Sinonim:**\n  - **group** = kelompok\n- **Antonim:**\n  - Tidak ada antonim yang jelas.\n```\n```markdown\n## 3. Tingkat Keyakinan dan Verifikasi Kamus\n\n- **Tingkat Keyakinan Makna Kamus:** Tinggi.\n```\n```markdown\n## 4. Catatan Konteks (untuk kolom Note — bukan definisi kamus)\n\n- **Catatan:** Global note that must not become an encounter note.\n```";

const deepSeekStyle = "```markdown\n## 2. Bedah Kosakata dan Frasa Penting\n```\n\n```markdown\n### complied\n- **Canonical form:** comply\n- **Exact form shown:** complied\n- **Part of speech:** verb (intransitive)\n- **Makna Kamus:**\n  - **Cambridge Dictionary:** \"to act according to an order\" (bertindak sesuai perintah). Padanan: menuruti / mematuhi\n  - **Merriam-Webster:** \"to conform, submit, or adapt\" (menyesuaikan diri). Padanan: menuruti\n- **Status Kamus:** terverifikasi\n- **Contoh Penggunaan:**\n  - \"When requested to leave, they refused to comply.\" — **Oxford Learner's Dictionary**\n- **Sinonim:**\n  - **obey** = mematuhi\n- **Antonim:**\n  - **disobey** = tidak mematuhi\n```\n";

const gptStyle = "## 2. Bedah Kosakata dan Frasa Penting\n\n### fold\n\n- **Canonical form:** fold\n- **Exact form shown:** fold\n- **Part of speech:** noun, dalam ekspresi idiomatik *the fold*\n- **Makna Kamus:**\n  - **Cambridge English Dictionary — fold noun (SHARED BELIEFS):** \"the safety or comfort of belonging to a group\" (rasa aman). Padanan: lingkungan.\n- **Status Kamus:** terverifikasi\n- **Per-word breakdown:**\n  - **the** (definite article): penentu kata benda tertentu.\n  - **fold** (noun): kelompok atau lingkungan.\n- **Makna keseluruhan:** *into the fold* menggambarkan kembali ke kelompok.\n- **Sinonim:**\n  - **group** = kelompok\n- **Antonim:**\n  - Tidak ada antonim yang jelas.\n\n## 3. Tingkat Keyakinan dan Verifikasi Kamus\n\n- **Tingkat Keyakinan Makna Kamus:** Tinggi.\n";

describe("parseAiVocabularyResult", () => {
  test("reads only section 2 from fenced Gemini blocks and preserves every field", () => {
    const result = parseAiVocabularyResult(geminiStyle);
    expect(result.issues).toEqual([]);
    expect(result.translation).toBe("## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Utang budi juga saya miliki.");
    expect(result.items).toHaveLength(2);

    const [nag, fold] = result.items;
    expect(nag).toMatchObject({
      heading: "nagged",
      canonicalForm: "nag",
      surfaceForm: "nagged",
      partOfSpeech: "verb",
      rawPartOfSpeech: "verb (transitive)",
      note: null,
      errors: [],
    });
    expect(nag!.meaningInContext).toContain("**Makna Kamus:**\n  - **Cambridge Dictionary:** \"to criticize or complain repeatedly\"");
    expect(nag!.meaningInContext).toContain("**Status Kamus:** terverifikasi");
    expect(nag!.meaningInContext).toContain("**Contoh Penggunaan:**");
    expect(nag!.meaningInContext).toContain("**Sinonim:**");
    expect(nag!.meaningInContext).toContain("**Antonim:**");
    expect(nag!.meaningInContext).not.toContain("Canonical form");
    expect(nag!.meaningInContext).not.toContain("Exact form shown");
    expect(nag!.meaningInContext).not.toContain("Global note");

    expect(fold).toMatchObject({
      canonicalForm: "fold",
      surfaceForm: "fold",
      partOfSpeech: "noun",
      rawPartOfSpeech: "noun (countable / singular with *the*)",
    });
  });

  test("parses DeepSeek blocks separated by blank lines", () => {
    const result = parseAiVocabularyResult(deepSeekStyle);
    expect(result.issues).toEqual([]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      canonicalForm: "comply",
      surfaceForm: "complied",
      partOfSpeech: "verb",
      note: null,
    });
    expect(result.items[0]!.meaningInContext).toContain("**Merriam-Webster:** \"to conform, submit, or adapt\"");
    expect(result.items[0]!.meaningInContext).toContain("**Antonim:**\n  - **disobey** = tidak mematuhi");
  });

  test("parses GPT paragraph labels and extra item-level fields into the meaning", () => {
    const result = parseAiVocabularyResult(gptStyle);
    expect(result.issues).toEqual([]);
    expect(result.items).toHaveLength(1);
    const item = result.items[0]!;
    expect(item).toMatchObject({
      canonicalForm: "fold",
      surfaceForm: "fold",
      partOfSpeech: "noun",
      rawPartOfSpeech: "noun, dalam ekspresi idiomatik *the fold*",
      note: null,
    });
    expect(item.meaningInContext).toContain("**Per-word breakdown:**\n  - **the** (definite article): penentu kata benda tertentu.");
    expect(item.meaningInContext).toContain("**Makna keseluruhan:** *into the fold* menggambarkan kembali ke kelompok.");
    expect(item.meaningInContext!.indexOf("**Status Kamus:**")).toBeLessThan(item.meaningInContext!.indexOf("**Per-word breakdown:**"));
    expect(item.meaningInContext).not.toContain("Tingkat Keyakinan Makna Kamus");
  });

  test("keeps section 4 global notes out of every item's encounter note", () => {
    const result = parseAiVocabularyResult(geminiStyle);
    expect(result.items.every((item) => item.note === null)).toBe(true);
    expect(result.items.some((item) => item.meaningInContext?.includes("Global note"))).toBe(false);
  });

  test("keeps unknown fields that follow a note inside the meaning, not the encounter note", () => {
    const input = `## 2. Bedah Kosakata dan Frasa Penting

### fold

- **Canonical form:** fold
- **Part of speech:** noun
- **Makna Kamus:**
  - **Cambridge Dictionary:** "a group of people" (kelompok).
- **Catatan:** Dipakai secara kiasan.
- **Konteks Tambahan:** Muncul di paragraf pertama.
- **Status Kamus:** terverifikasi
`;
    const item = parseAiVocabularyResult(input).items[0]!;
    expect(item.note).toBe("Dipakai secara kiasan.");
    expect(item.meaningInContext).toContain("**Konteks Tambahan:** Muncul di paragraf pertama.");
    expect(item.meaningInContext).not.toContain("Dipakai secara kiasan");
    expect(item.note).not.toContain("Konteks Tambahan");
  });

  test("leaves the form shown empty when the AI omits Exact form shown", () => {
    const item = parseAiVocabularyResult("## 2. Bedah Kosakata dan Frasa Penting\n\n### nag\n\n- **Canonical form:** nag\n- **Part of speech:** verb\n- **Makna Kamus:** mengomeli\n").items[0]!;
    expect(item.surfaceForm).toBeNull();
  });

  test("warns when the AI gives idiom without a base part of speech and falls back to unspecified", () => {
    const item = parseAiVocabularyResult("## 2. Bedah Kosakata dan Frasa Penting\n\n### break a leg\n\n- **Canonical form:** break a leg\n- **Part of speech:** idiom\n- **Makna Kamus:** semoga berhasil\n").items[0]!;
    expect(item.partOfSpeech).toBe("");
    expect(item.rawPartOfSpeech).toBe("idiom");
    expect(item.warnings).toContain("Part of speech “idiom” isn't a base option — choose one or leave it unspecified.");
  });

  test("moves a per-item AI note into the encounter note without leaving it in the meaning", () => {
    const input = `## 2. Bedah Kosakata dan Frasa Penting

### fold

- **Canonical form:** fold
- **Exact form shown:** fold
- **Part of speech:** noun
- **Makna Kamus:**
  - **Cambridge Dictionary:** "a group of people" (sekelompok orang).
- **Status Kamus:** terverifikasi
- **Catatan:** Dipakai secara kiasan dalam frasa *back into the fold*.
- **Sinonim:**
  - **group** = kelompok
`;
    const result = parseAiVocabularyResult(input);
    const item = result.items[0]!;
    expect(item.note).toBe("Dipakai secara kiasan dalam frasa *back into the fold*.");
    expect(item.meaningInContext).not.toContain("Catatan");
    expect(item.meaningInContext).toContain("**Sinonim:**");
  });

  test("accepts an output without transport fences and handles bold labels written as paragraphs", () => {
    const input = `## 2. Bedah Kosakata dan Frasa Penting

### inimitable

**Canonical form:** inimitable
**Exact form shown:** inimitable
**Part of speech:** adjective
**Makna Kamus:**
- **Cambridge Dictionary:** "too unusual to be copied" (terlalu luar biasa). Padanan: tak tertirukan
**Status Kamus:** terverifikasi
`;
    const result = parseAiVocabularyResult(input);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ canonicalForm: "inimitable", surfaceForm: "inimitable", partOfSpeech: "adjective" });
    expect(result.items[0]!.meaningInContext).toContain("**Cambridge Dictionary:** \"too unusual to be copied\"");
  });

  test("falls back to the item heading and warns when canonical form is absent", () => {
    const result = parseAiVocabularyResult(`## 2. Bedah Kosakata dan Frasa Penting\n\n### shell out\n\n- **Exact form shown:** shelled out\n- **Part of speech:** phrasal verb\n- **Makna Kamus:**\n  - **Farlex Dictionary of Idioms:** "to pay" (membayar).\n`);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      heading: "shell out",
      canonicalForm: "shell out",
      surfaceForm: "shelled out",
      partOfSpeech: "phrasal verb",
    });
    expect(result.items[0]!.warnings).toContain("Canonical form was missing; using the item heading.");
  });

  test("reports blocking errors for content that exceeds the encounter limits", () => {
    const longMeaning = "x".repeat(10_001);
    const result = parseAiVocabularyResult(`## 2. Bedah Kosakata dan Frasa Penting\n\n### nag\n\n- **Canonical form:** nag\n- **Exact form shown:** nag\n- **Part of speech:** verb\n- **Makna Kamus:** ${longMeaning}\n`);
    expect(result.items[0]!.errors).toContain("Meaning is longer than 10,000 characters.");
  });

  test("extracts section 1 including its heading and nested word-by-word list", () => {
    const result = parseAiVocabularyResult("```markdown\n## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Saya percaya.\n\n- **Terjemahan Kata per Kata:**\n  - **I** = saya\n  - **a Golden Age** = sebuah Zaman Keemasan\n    - **Golden** = keemasan\n```\n```markdown\n## 2. Bedah Kosakata dan Frasa Penting\n\n### believe\n\n- **Canonical form:** believe\n- **Part of speech:** verb\n- **Makna Kamus:** percaya\n```\n");
    expect(result.issues).toEqual([]);
    expect(result.translation).toBe("## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Saya percaya.\n\n- **Terjemahan Kata per Kata:**\n  - **I** = saya\n  - **a Golden Age** = sebuah Zaman Keemasan\n    - **Golden** = keemasan");
    expect(result.items).toHaveLength(1);
  });

  test("allows a section 1 only paste and stops before later sections", () => {
    const result = parseAiVocabularyResult("## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** halo\n\n## 3. Tingkat Keyakinan dan Verifikasi Kamus\n\n- **Tingkat Keyakinan Makna Kamus:** Tinggi.\n");
    expect(result.issues).toEqual([]);
    expect(result.items).toEqual([]);
    expect(result.translation).toBe("## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** halo");
  });

  test("returns a clear issue when neither section 1 nor section 2 is present", () => {
    expect(parseAiVocabularyResult("")).toEqual({ items: [], issues: [], translation: null });
    expect(parseAiVocabularyResult("Halo.")).toEqual({
      items: [],
      issues: ["No translation or vocabulary items were found. Paste the full AI answer, including the \"## 1.\" or \"## 2.\" section."],
      translation: null,
    });
  });
});

describe("looksLikeAiVocabularyResult", () => {
  test("accepts copied answers with section 1, section 2, or both", () => {
    expect(looksLikeAiVocabularyResult(geminiStyle)).toBe(true);
    expect(looksLikeAiVocabularyResult(gptStyle)).toBe(true);
    expect(looksLikeAiVocabularyResult("## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** halo")).toBe(true);
    expect(looksLikeAiVocabularyResult("### vacuous\n\n- **Canonical form:** vacuous\n- **Part of speech:** adjective\n- **Makna Kamus:** kosong\n")).toBe(true);
  });

  test("rejects plain text and unrelated Markdown", () => {
    expect(looksLikeAiVocabularyResult("")).toBe(false);
    expect(looksLikeAiVocabularyResult("Just a copied paragraph from another app.")).toBe(false);
    expect(looksLikeAiVocabularyResult("### Meeting notes\n\nSome **bold** text and a list:\n- one\n- two")).toBe(false);
    expect(looksLikeAiVocabularyResult("## 3. Other section\n\n- **Foo:** bar")).toBe(false);
  });
});

describe("normalizeAiPartOfSpeech", () => {
  test.each([
    ["verb (transitive)", "verb"],
    ["verb [I or T]", "verb"],
    ["noun (countable / singular with *the*)", "noun"],
    ["noun, dalam ekspresi idiomatik *the fold*", "noun"],
    ["adjective", "adjective"],
    ["phrasal verb / idiom (transitive)", "phrasal verb"],
    ["idiom (noun)", "noun"],
    ["idiom", ""],
    [null, ""],
  ])("maps %j to %j", (raw, expected) => {
    expect(normalizeAiPartOfSpeech(raw)).toBe(expected);
  });
});
