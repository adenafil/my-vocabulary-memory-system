import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import type { Encounter, Term } from "@/types/api";
import { AiResultImportDialog } from "./ai-result-import-dialog";
import { importEncounters, searchTerms } from "./term-api";

vi.mock("./term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./term-api")>();
  return { ...actual, importEncounters: vi.fn(), searchTerms: vi.fn(async () => ({ terms: [] })) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedImportEncounters = vi.mocked(importEncounters);
const mockedSearchTerms = vi.mocked(searchTerms);

const existingNag: Term = { id: "term-nag", canonicalForm: "nag", normalizedForm: "nag", partOfSpeech: "verb", generalNote: null };

const answer = "```markdown\n## 2. Bedah Kosakata dan Frasa Penting\n```\n```markdown\n### nagged\n\n- **Canonical form:** nag\n- **Exact form shown:** nagged\n- **Part of speech:** verb (transitive)\n- **Makna Kamus:**\n  - **Cambridge Dictionary:** \"to criticize or complain repeatedly\" (mengkritik). Padanan: mengomeli.\n- **Status Kamus:** terverifikasi\n- **Catatan:** Nuansa bercanda dalam konteks ini.\n- **Sinonim:**\n  - **pester** = mengganggu\n```\n```markdown\n### fold\n\n- **Canonical form:** fold\n- **Exact form shown:** fold\n- **Part of speech:** noun, dalam ekspresi idiomatik *the fold*\n- **Makna Kamus:**\n  - **Oxford Learner's Dictionary:** \"a group of people who share the same ideas\" (kelompok). Padanan: kelompok.\n- **Status Kamus:** terverifikasi\n- **Sinonim:**\n  - **group** = kelompok\n```\n";

function renderDialog({ encounters = [], threadItemId = null, frameId = null }: { encounters?: Encounter[]; threadItemId?: string | null; frameId?: string | null } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>
    <AiResultImportDialog captureId="cap-1" frameId={frameId} threadItemId={threadItemId} encounters={encounters} />
  </QueryClientProvider>);
  return queryClient;
}

async function openAndPaste(text: string, options: Parameters<typeof renderDialog>[0] = {}) {
  renderDialog(options);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /paste ai result/i }));
  const textarea = screen.getByLabelText("AI answer");
  fireEvent.change(textarea, { target: { value: text } });
  return user;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockedSearchTerms.mockImplementation(async () => ({ terms: [] }));
});

describe("AiResultImportDialog", () => {
  test("parses section 2, reuses an existing term, and imports the mapped fields", async () => {
    mockedSearchTerms.mockImplementation(async (query) => ({ terms: query === "nag" ? [existingNag] : [] }));
    mockedImportEncounters.mockResolvedValue({
      createdTerms: 1,
      reusedTerms: 1,
      createdEncounters: 2,
      skipped: 0,
      items: [
        { canonicalForm: "nag", termId: existingNag.id, termStatus: "reused", encounterId: "enc-1", encounterStatus: "created" },
        { canonicalForm: "fold", termId: "term-fold", termStatus: "created", encounterId: "enc-2", encounterStatus: "created" },
      ],
    });
    const user = await openAndPaste(answer);

    expect(await screen.findByText("Existing term")).toBeInTheDocument();
    expect(screen.getByText("New term")).toBeInTheDocument();
    await waitFor(() => expect(mockedSearchTerms.mock.calls.some(([query]) => query === "nag")).toBe(true));
    expect(mockedSearchTerms.mock.calls.some(([query]) => query === "fold")).toBe(true);

    const importButton = await screen.findByRole("button", { name: "Import 2 terms" });
    await user.click(importButton);

    await waitFor(() => expect(mockedImportEncounters).toHaveBeenCalledWith("cap-1", {
      items: [
        {
          termId: existingNag.id,
          canonicalForm: "nag",
          partOfSpeech: "verb",
          surfaceForm: "nagged",
          meaningInContext: expect.stringContaining("**Makna Kamus:**"),
          recognition: "unknown",
          note: "Nuansa bercanda dalam konteks ini.",
        },
        {
          canonicalForm: "fold",
          partOfSpeech: "noun",
          surfaceForm: "fold",
          meaningInContext: expect.stringContaining("**Status Kamus:** terverifikasi"),
          recognition: "unknown",
          note: null,
        },
      ],
    }));
    expect(mockedImportEncounters.mock.calls[0]![1].items[0]!.meaningInContext).not.toContain("Catatan");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Imported 2 encounters (1 new term)."));
  });

  test("surfaces AI part-of-speech labels and lets the user reuse an existing term with another POS", async () => {
    const foldVerb: Term = { id: "term-fold-verb", canonicalForm: "fold", normalizedForm: "fold", partOfSpeech: "verb", generalNote: null };
    mockedSearchTerms.mockImplementation(async () => ({ terms: [foldVerb] }));
    mockedImportEncounters.mockResolvedValue({
      createdTerms: 0,
      reusedTerms: 1,
      createdEncounters: 1,
      skipped: 0,
      items: [{ canonicalForm: "fold", termId: foldVerb.id, termStatus: "reused", encounterId: "enc-1", encounterStatus: "created" }],
    });
    const user = await openAndPaste("## 2. Bedah Kosakata dan Frasa Penting\n\n### fold\n\n- **Canonical form:** fold\n- **Exact form shown:** fold\n- **Part of speech:** noun, dalam ekspresi idiomatik *the fold*\n- **Makna Kamus:** \"a group of people\" (kelompok).\n");

    expect(await screen.findByText("AI label: noun, dalam ekspresi idiomatik *the fold*")).toBeInTheDocument();
    expect(screen.getByText(/This spelling already exists with another part of speech/)).toBeInTheDocument();
    expect(screen.getByText("New term")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Term match for fold" }));
    await user.click(await screen.findByRole("option", { name: "fold · verb" }));
    expect(await screen.findByText("Existing term")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Import 1 term" }));
    await waitFor(() => expect(mockedImportEncounters).toHaveBeenCalledWith("cap-1", {
      items: [expect.objectContaining({ termId: foldVerb.id, canonicalForm: "fold", partOfSpeech: "noun" })],
    }));
  });

  test("skips an encounter that is already linked at the same capture anchor", async () => {
    mockedSearchTerms.mockImplementation(async () => ({ terms: [existingNag] }));
    const alreadyLinked: Encounter = {
      id: "enc-existing",
      captureId: "cap-1",
      captureMediaId: null,
      threadItemId: null,
      termId: existingNag.id,
      surfaceForm: "nagged",
      meaningInContext: "lama",
      recognition: "unknown",
      note: null,
      createdAt: "2026-12-29T10:00:00.000Z",
      updatedAt: "2026-12-29T10:00:00.000Z",
      term: existingNag,
    };
    await openAndPaste("## 2. Bedah Kosakata dan Frasa Penting\n\n### nagged\n\n- **Canonical form:** nag\n- **Exact form shown:** nagged\n- **Part of speech:** verb (transitive)\n- **Makna Kamus:** mengomeli\n", { encounters: [alreadyLinked] });

    expect(await screen.findByText("Already linked")).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", { name: "Include nag" });
    expect(checkbox).toBeDisabled();
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Import 0 terms" })).toBeDisabled();
    expect(screen.getByText(/already linked at this moment/)).toBeInTheDocument();
    expect(mockedImportEncounters).not.toHaveBeenCalled();
  });

  test("flags a second copy of the same term within one paste and imports only the first", async () => {
    mockedImportEncounters.mockResolvedValue({
      createdTerms: 1,
      reusedTerms: 0,
      createdEncounters: 1,
      skipped: 0,
      items: [{ canonicalForm: "nag", termId: "term-nag", termStatus: "created", encounterId: "enc-1", encounterStatus: "created" }],
    });
    const user = await openAndPaste("## 2. Bedah Kosakata dan Frasa Penting\n\n### nag\n\n- **Canonical form:** nag\n- **Exact form shown:** nagged\n- **Part of speech:** verb\n- **Makna Kamus:** mengomeli\n\n### nagging\n\n- **Canonical form:** nag\n- **Exact form shown:** nagging\n- **Part of speech:** verb\n- **Makna Kamus:** mengomeli terus\n");

    expect(await screen.findByText("Duplicate in paste")).toBeInTheDocument();
    expect(screen.getByText(/This repeats a term earlier in this paste/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import 1 term" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Import 1 term" }));
    await waitFor(() => expect(mockedImportEncounters).toHaveBeenCalledWith("cap-1", {
      items: [expect.objectContaining({ canonicalForm: "nag", surfaceForm: "nagged" })],
    }));
  });

  test("anchors the import to the Thread paragraph and shows a clear issue when section 2 is absent", async () => {
    mockedImportEncounters.mockResolvedValue({
      createdTerms: 1,
      reusedTerms: 0,
      createdEncounters: 1,
      skipped: 0,
      items: [{ canonicalForm: "nag", termId: "term-nag", termStatus: "created", encounterId: "enc-1", encounterStatus: "created" }],
    });
    renderDialog({ threadItemId: "para-1" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /paste ai result/i }));
    const textarea = screen.getByLabelText("AI answer");
    // Kept separate from openAndPaste so the no-section-2 state is visible before pasting items.
    fireEvent.change(textarea, { target: { value: "## 1. Terjemahan Bahasa Indonesia\n\nHalo." } });
    expect(await screen.findByText(/No vocabulary items were found in section 2/)).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "## 2. Bedah Kosakata dan Frasa Penting\n\n### nagged\n\n- **Canonical form:** nag\n- **Exact form shown:** nagged\n- **Part of speech:** verb\n- **Makna Kamus:** mengomeli\n" } });
    await user.click(screen.getByRole("button", { name: "Import 1 term" }));
    await waitFor(() => expect(mockedImportEncounters).toHaveBeenCalledWith("cap-1", expect.objectContaining({ threadItemId: "para-1" })));
  });
});
