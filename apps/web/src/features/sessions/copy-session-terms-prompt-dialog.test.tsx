import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { SessionTermEntry } from "@/types/api";
import { CopySessionTermsPromptDialog } from "./copy-session-terms-prompt-dialog";
import { listAllSessionTerms } from "./session-api";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./session-api", () => ({ listAllSessionTerms: vi.fn() }));

const mockedListAll = vi.mocked(listAllSessionTerms);

function makeEntry({
  id = "encounter-1",
  termId = "term-1",
  canonical = "take off",
  partOfSpeech = "phrasal verb",
  meaning = "leave the ground",
}: {
  id?: string;
  termId?: string;
  canonical?: string;
  partOfSpeech?: string;
  meaning?: string | null;
} = {}): SessionTermEntry {
  return {
    id,
    surfaceForm: canonical,
    meaningInContext: meaning,
    recognition: "unknown",
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    term: { id: termId, canonicalForm: canonical, normalizedForm: canonical, partOfSpeech },
    capture: {
      id: `cap-${id}`,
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
  };
}

function makeTermEntries(count: number): SessionTermEntry[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return makeEntry({
      id: `e-${number}`,
      termId: `term-${number}`,
      canonical: `term ${number}`,
      partOfSpeech: "noun",
      meaning: `meaning ${number}`,
    });
  });
}

function renderDialog(props: Partial<ComponentProps<typeof CopySessionTermsPromptDialog>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CopySessionTermsPromptDialog sessionId="session-1" sessionHeading="Trip notes" {...props} />
    </QueryClientProvider>,
  );
}

function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

async function openDialog() {
  await userEvent.click(screen.getByRole("button", { name: "Copy AI prompt for this Session" }));
  return screen.findByRole("dialog", { name: "Copy AI prompt" });
}

beforeEach(() => window.localStorage.clear());

afterEach(() => {
  cleanup();
  delete (navigator as unknown as Record<string, unknown>).clipboard;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("CopySessionTermsPromptDialog", () => {
  test("does not load terms until the dialog opens, then selects a small scope by default", async () => {
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    expect(mockedListAll).not.toHaveBeenCalled();

    const dialog = await openDialog();

    expect(await within(dialog).findByText("1 of 1 term selected.")).toBeInTheDocument();
    expect(mockedListAll).toHaveBeenCalledTimes(1);
    const input = mockedListAll.mock.calls[0]?.[0];
    expect(input).toMatchObject({ sessionId: "session-1" });
    expect(input?.signal).toBeInstanceOf(AbortSignal);
    expect(input).not.toHaveProperty("query");
  });

  test("shows term checkboxes with parts of speech and plain-text meanings", async () => {
    mockedListAll.mockResolvedValue([
      makeEntry({ id: "e1", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "**leave the ground**" }),
      makeEntry({ id: "e2", termId: "term-2", canonical: "odd", partOfSpeech: "adjective", meaning: "unusual" }),
    ]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("2 of 2 terms selected.");

    expect(within(dialog).getByText("2 / 30 selected")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /take off/ })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /odd/ })).toBeChecked();
    expect(within(dialog).getByText("phrasal verb")).toBeInTheDocument();
    expect(within(dialog).getByText("leave the ground")).toBeInTheDocument();
    expect(within(dialog).getByText("unusual")).toBeInTheDocument();
  });

  test("starts with nothing selected and disables copying when more than 30 terms load", async () => {
    mockedListAll.mockResolvedValue(makeTermEntries(31));
    renderDialog();
    const dialog = await openDialog();

    expect(await within(dialog).findByText("31 unique terms loaded. Select at least one to copy.")).toBeInTheDocument();
    expect(within(dialog).getByText("0 / 30 selected")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /^term 01/ })).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  });

  test("enforces the 30-term limit with Select all shown and Clear", async () => {
    mockedListAll.mockResolvedValue(makeTermEntries(35));
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("35 unique terms loaded. Select at least one to copy.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Select all shown" }));

    expect(within(dialog).getByText("30 / 30 selected")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /^term 01/ })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /^term 30/ })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /^term 31/ })).toBeDisabled();
    expect(within(dialog).getByRole("checkbox", { name: /^term 31/ })).not.toBeChecked();
    expect(within(dialog).getByRole("button", { name: "Select all shown" })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Clear" }));

    expect(within(dialog).getByText("0 / 30 selected")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /^term 01/ })).not.toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /^term 31/ })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  });

  test("filters terms locally and keeps selected terms while filtering", async () => {
    mockedListAll.mockResolvedValue([
      makeEntry({ id: "e1", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "leave the ground" }),
      makeEntry({ id: "e2", termId: "term-2", canonical: "odd", partOfSpeech: "adjective", meaning: "unusual" }),
      makeEntry({ id: "e3", termId: "term-3", canonical: "run", partOfSpeech: "verb", meaning: "move quickly" }),
    ]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("3 of 3 terms selected.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    const filter = within(dialog).getByRole("searchbox", { name: "Search terms" });
    await userEvent.type(filter, "unusual");
    expect(within(dialog).getByRole("checkbox", { name: /odd/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox", { name: /take off/ })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /odd/ }));
    expect(within(dialog).getByText("1 / 30 selected")).toBeInTheDocument();

    await userEvent.clear(filter);
    await userEvent.type(filter, "take off");
    expect(within(dialog).getByRole("checkbox", { name: /take off/ })).not.toBeChecked();
    expect(within(dialog).getByText("1 / 30 selected")).toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox", { name: /odd/ })).not.toBeInTheDocument();

    await userEvent.clear(filter);
    await userEvent.type(filter, "missing");
    expect(within(dialog).getByText("No terms match “missing”.")).toBeInTheDocument();
    expect(mockedListAll).toHaveBeenCalledTimes(1);
  });

  test("copies only the selected terms in order", async () => {
    const writeText = mockClipboard();
    mockedListAll.mockResolvedValue([
      makeEntry({ id: "e1", termId: "term-1", canonical: "apple", partOfSpeech: "noun", meaning: "a fruit" }),
      makeEntry({ id: "e2", termId: "term-2", canonical: "banana", partOfSpeech: "noun", meaning: "a yellow fruit" }),
      makeEntry({ id: "e3", termId: "term-3", canonical: "cherry", partOfSpeech: "noun", meaning: "a red fruit" }),
    ]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("3 of 3 terms selected.");

    await userEvent.click(within(dialog).getByRole("checkbox", { name: /banana/ }));
    expect(within(dialog).getByText("2 / 30 selected")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Terms included: 2 unique terms I selected from all terms in this Session.");
    expect(prompt).toContain("1. apple (noun) — a fruit");
    expect(prompt).toContain("2. cherry (noun) — a red fruit");
    expect(prompt).not.toContain("banana");
    expect(toast.success).toHaveBeenCalledWith(
      "AI prompt copied for 2 terms at B2. Paste it into your AI chat.",
      { id: "session-ai-prompt-session-1" },
    );
  });

  test("keeps selections across scope changes and drops missing terms", async () => {
    mockedListAll.mockImplementation(async (input) => {
      if (input.query) {
        return [
          makeEntry({ id: "e1", termId: "term-1", canonical: "alpha", partOfSpeech: "noun", meaning: "first" }),
          makeEntry({ id: "e2", termId: "term-2", canonical: "beta", partOfSpeech: "noun", meaning: "second" }),
        ];
      }
      return [
        makeEntry({ id: "e1", termId: "term-1", canonical: "alpha", partOfSpeech: "noun", meaning: "first" }),
        makeEntry({ id: "e3", termId: "term-3", canonical: "gamma", partOfSpeech: "noun", meaning: "third" }),
      ];
    });
    renderDialog({ searchQuery: "alpha" });
    const dialog = await openDialog();
    await within(dialog).findByText("2 of 2 terms selected.");

    await userEvent.click(within(dialog).getByRole("radio", { name: "All session terms" }));

    expect(await within(dialog).findByText("1 of 2 terms selected.")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /alpha/ })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /gamma/ })).not.toBeChecked();
    expect(within(dialog).queryByRole("checkbox", { name: /beta/ })).not.toBeInTheDocument();
  });

  test("resets selections to the defaults when the dialog is reopened", async () => {
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    let dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect(within(dialog).getByRole("checkbox", { name: /take off/ })).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openDialog();

    expect(await within(dialog).findByText("1 of 1 term selected.")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: /take off/ })).toBeChecked();
  });

  test("shows every option and defaults to an essay at B2 with translation on", async () => {
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    expect(within(dialog).getByRole("radio", { name: "Essay" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "Sentences" })).toBeInTheDocument();
    for (const level of ["A1", "A2", "B1", "B2", "C1", "C2"]) {
      expect(within(dialog).getByRole("radio", { name: level })).toBeInTheDocument();
    }
    expect(within(dialog).queryByRole("radio", { name: "Mixed" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "B2" })).toBeChecked();
    expect(within(dialog).getByRole("textbox", { name: "Essay topic (optional)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "Essay length" })).toHaveTextContent("Medium (250–350 words)");
    expect(within(dialog).getByRole("switch", { name: "Include Indonesian translation" })).toHaveAttribute("aria-checked", "true");
  });

  test("switches between essay and sentences options and remembers the chosen level", async () => {
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    await userEvent.click(within(dialog).getByRole("radio", { name: "Sentences" }));
    expect(within(dialog).getByRole("radio", { name: "Mixed" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: "Essay topic (optional)" })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("radio", { name: "Mixed" }));
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("mixed");

    await userEvent.click(within(dialog).getByRole("radio", { name: "Essay" }));
    expect(within(dialog).queryByRole("radio", { name: "Mixed" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "B2" })).toBeChecked();
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("mixed");

    await userEvent.click(within(dialog).getByRole("radio", { name: "C1" }));
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("c1");
  });

  test("falls back to B2 for a stored mixed level in essay mode without overwriting storage", async () => {
    window.localStorage.setItem("wordkeep-usage-prompt-level", "mixed");
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    expect(within(dialog).getByRole("radio", { name: "B2" })).toBeChecked();
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("mixed");
  });

  test("offers search and all-session scopes when a search is active", async () => {
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog({ searchQuery: "alpha" });
    const dialog = await openDialog();

    const searchScope = within(dialog).getByRole("radio", { name: "Search results for “alpha”" });
    expect(searchScope).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "All session terms" })).not.toBeChecked();
    await waitFor(() => expect(mockedListAll).toHaveBeenCalledTimes(1));
    expect(mockedListAll.mock.calls[0]?.[0]).toMatchObject({ sessionId: "session-1", query: "alpha" });

    await userEvent.click(within(dialog).getByRole("radio", { name: "All session terms" }));
    await waitFor(() => expect(mockedListAll).toHaveBeenCalledTimes(2));
    expect(mockedListAll.mock.calls[1]?.[0]).not.toHaveProperty("query");
  });

  test("copies an essay prompt with topic, length, deduped meanings, and translation turned off", async () => {
    const writeText = mockClipboard();
    mockedListAll.mockResolvedValue([
      makeEntry({ id: "e1", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "**leave the ground**" }),
      makeEntry({ id: "e2", termId: "term-1", canonical: "take off", partOfSpeech: "phrasal verb", meaning: "leave the ground" }),
      makeEntry({ id: "e3", termId: "term-2", canonical: "odd", partOfSpeech: "adjective", meaning: null }),
    ]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("2 of 2 terms selected.");

    await userEvent.type(within(dialog).getByRole("textbox", { name: "Essay topic (optional)" }), "a bumpy flight");
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Essay length" }));
    await userEvent.click(await screen.findByRole("option", { name: "Short (150–200 words)" }));
    await userEvent.click(within(dialog).getByRole("switch", { name: "Include Indonesian translation" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Session: Trip notes");
    expect(prompt).toContain("Terms included: 2 unique terms I selected from all terms in this Session.");
    expect(prompt).toContain("1. take off (phrasal verb) — leave the ground");
    expect(prompt).toContain("2. odd (adjective) — meaning not recorded");
    expect(prompt).not.toContain("**leave the ground**");
    expect(prompt).toContain("2. Topic: write about a bumpy flight.");
    expect(prompt).toContain("3. Length: aim for 150–200 words.");
    expect(prompt).not.toContain("## Terjemahan Indonesia");
    expect(toast.success).toHaveBeenCalledWith(
      "AI prompt copied for 2 terms at B2. Paste it into your AI chat.",
      { id: "session-ai-prompt-session-1" },
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("copies a sentences prompt with mixed levels and translations", async () => {
    const writeText = mockClipboard();
    mockedListAll.mockResolvedValue([
      makeEntry({ id: "e1", termId: "term-1" }),
      makeEntry({ id: "e2", termId: "term-2", canonical: "odd", partOfSpeech: "adjective", meaning: "unusual" }),
    ]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("2 of 2 terms selected.");

    await userEvent.click(within(dialog).getByRole("radio", { name: "Sentences" }));
    await userEvent.click(within(dialog).getByRole("radio", { name: "Mixed" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Target CEFR level: Mixed (A1, A2, B1, B2, C1, C2)");
    expect(prompt).toContain("Write one new, natural English sentence for each term above");
    expect(prompt).toContain("assign each sentence a CEFR level across A1 to C2");
    expect(prompt).toContain("Under each sentence, add a natural Indonesian translation.");
    expect(toast.success).toHaveBeenCalledWith(
      "AI prompt copied for 2 terms at mixed levels. Paste it into your AI chat.",
      { id: "session-ai-prompt-session-1" },
    );
  });

  test("uses the remembered CEFR level for the copied prompt", async () => {
    window.localStorage.setItem("wordkeep-usage-prompt-level", "c1");
    const writeText = mockClipboard();
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    expect(within(dialog).getByRole("radio", { name: "C1" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("Target CEFR level: C1");
    expect(toast.success).toHaveBeenCalledWith(
      "AI prompt copied for 1 term at C1. Paste it into your AI chat.",
      { id: "session-ai-prompt-session-1" },
    );
  });

  test("shows loading and disables copying until terms arrive", async () => {
    let resolveTerms!: (terms: SessionTermEntry[]) => void;
    mockedListAll.mockReturnValue(new Promise(resolve => { resolveTerms = resolve; }));
    renderDialog();
    const dialog = await openDialog();

    expect(await within(dialog).findByText("Loading terms…")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();

    resolveTerms([makeEntry()]);
    expect(await within(dialog).findByText("1 of 1 term selected.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeEnabled();
  });

  test("shows an error with Try again and recovers", async () => {
    mockedListAll.mockRejectedValueOnce(new Error("Could not load Session terms.")).mockResolvedValueOnce([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();

    expect(await within(dialog).findByText("Could not load Session terms.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));

    expect(await within(dialog).findByText("1 of 1 term selected.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeEnabled();
  });

  test("shows empty states and disables copying", async () => {
    mockedListAll.mockResolvedValue([]);
    renderDialog();
    let dialog = await openDialog();
    expect(await within(dialog).findByText("This Session has no terms yet.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();

    cleanup();
    vi.clearAllMocks();
    mockedListAll.mockResolvedValue([]);
    renderDialog({ searchQuery: "missing" });
    dialog = await openDialog();
    expect(await within(dialog).findByText("No terms match “missing” in this Session.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  });

  test("reports clipboard failure and keeps the dialog open", async () => {
    const writeText = mockClipboard();
    writeText.mockRejectedValue(new Error("Clipboard denied"));
    mockedListAll.mockResolvedValue([makeEntry()]);
    renderDialog();
    const dialog = await openDialog();
    await within(dialog).findByText("1 of 1 term selected.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "Could not copy the prompt. Try again.",
      { id: "session-ai-prompt-session-1" },
    ));
    expect(screen.getByRole("dialog", { name: "Copy AI prompt" })).toBeInTheDocument();
  });
});
