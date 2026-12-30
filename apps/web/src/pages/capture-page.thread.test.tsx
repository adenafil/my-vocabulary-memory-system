import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { deleteCaptureThreadItem, getCapture, listCaptures, listSessionCaptures, saveCaptureThread } from "@/features/captures/capture-api";
import { createEncounter, createTerm, importEncounters, searchTerms } from "@/features/terms/term-api";
import type { Capture, CaptureThreadItem, Encounter, TextCapture } from "@/types/api";
import { CapturePage } from "./capture-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return {
    ...actual,
    getCapture: vi.fn(),
    listCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    listSessionCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    saveCaptureThread: vi.fn(),
    deleteCaptureThreadItem: vi.fn(),
  };
});

vi.mock("@/features/terms/term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/terms/term-api")>();
  return {
    ...actual,
    createEncounter: vi.fn(),
    createTerm: vi.fn(),
    importEncounters: vi.fn(),
    searchTerms: vi.fn(async () => ({ terms: [] })),
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedGet = vi.mocked(getCapture);
const mockedSaveThread = vi.mocked(saveCaptureThread);
const mockedDeleteThreadItem = vi.mocked(deleteCaptureThreadItem);
const mockedCreateEncounter = vi.mocked(createEncounter);
const mockedCreateTerm = vi.mocked(createTerm);
const mockedImportEncounters = vi.mocked(importEncounters);
const mockedSearchTerms = vi.mocked(searchTerms);
const mockedListCaptures = vi.mocked(listCaptures);
const mockedListSessionCaptures = vi.mocked(listSessionCaptures);

const PARAGRAPH_ONE = "The first paragraph describes shelling out for a new laptop after the old one stopped charging during a busy week of work. It also mentions the annoyance of comparing prices late at night.";
const PARAGRAPH_TWO = "The second paragraph explains how a surprise bill arrived and made the whole month feel a little tighter than expected, so every small purchase needed a second thought.";

type BoundaryEvent = { name?: string; charIndex: number; charLength?: number };

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: BoundaryEvent) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function installSpeechMock() {
  const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
  const utterances: MockUtterance[] = [];
  const synth = {
    speak: vi.fn((utterance: MockUtterance) => { utterances.push(utterance); }),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    speaking: false,
    pending: false,
    getVoices: () => [googleUSEnglish],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  return { utterances };
}

function threadItem(overrides: Partial<CaptureThreadItem>): CaptureThreadItem {
  return {
    id: "item-p1",
    captureId: "cap-thread",
    position: 1,
    text: PARAGRAPH_ONE,
    translation: null,
    startOffset: 0,
    endOffset: PARAGRAPH_ONE.length,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeEncounter(overrides: Partial<Encounter> = {}): Encounter {
  const term = overrides.term ?? { id: "term-1", canonicalForm: "ledger", normalizedForm: "ledger", partOfSpeech: "noun" };
  return {
    id: "encounter-1",
    captureId: "cap-thread",
    threadItemId: null,
    termId: term.id,
    surfaceForm: null,
    meaningInContext: "A recorded meaning.",
    recognition: "unknown",
    note: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    term,
    ...overrides,
  };
}

function makeTextCapture(overrides: Partial<TextCapture> = {}): TextCapture {
  return {
    id: "cap-thread",
    status: "inbox",
    kind: "text",
    textContent: `${PARAGRAPH_ONE}\n\n${PARAGRAPH_TWO}`,
    originalFilename: null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    contextText: "Page-level context for the capture.",
    contextSource: "manual",
    ocrStatus: "not_applicable",
    ocrText: null,
    ocrConfidence: null,
    ocrWeakWords: null,
    translation: "Terjemahan halaman.",
    personalNote: "A note about the whole page.",
    sourceType: "article",
    sourceTitle: "The Source",
    sourceDetail: "Section 2",
    sourceUrl: null,
    encounteredAt: null,
    uploadedAt: "2026-10-01T00:00:00.000Z",
    curatedAt: null,
    updatedAt: "2026-10-01T00:00:00.000Z",
    imageUrl: null,
    encounters: [],
    threadItems: [],
    captureSessionId: null,
    sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
    ...overrides,
  };
}

let currentCapture: Capture;

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/captures/:captureId", Component: CapturePage }], { initialEntries: ["/captures/cap-thread"] });
  return render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

beforeEach(() => {
  mockedGet.mockImplementation(async () => ({ capture: currentCapture }));
  mockedListCaptures.mockResolvedValue({ captures: [], nextCursor: null } as never);
  mockedListSessionCaptures.mockResolvedValue({ captures: [], nextCursor: null } as never);
  mockedSearchTerms.mockResolvedValue({ terms: [] });
});

afterEach(() => {
  cleanup();
  delete (navigator as unknown as Record<string, unknown>).clipboard;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("capture page thread", () => {
  test("builds, edits, saves, and reloads ordered paragraphs", async () => {
    currentCapture = makeTextCapture();
    mockedSaveThread.mockImplementation(async (_captureId, items) => {
      const threadItems = items.map((item, index) => threadItem({
        id: item.id ?? `item-p${index + 1}`,
        position: index + 1,
        text: item.text,
        startOffset: item.startOffset ?? null,
        endOffset: item.endOffset ?? null,
      }));
      currentCapture = { ...currentCapture, status: "in_progress", threadItems };
      return { capture: currentCapture };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Build thread" }));
    const sheet = await screen.findByRole("dialog", { name: "Review this Thread" });
    const paragraphs = within(sheet).getAllByRole("textbox");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toHaveValue(PARAGRAPH_ONE);
    expect(paragraphs[1]).toHaveValue(PARAGRAPH_TWO);

    await user.clear(paragraphs[1]!);
    await user.type(paragraphs[1]!, "Edited second paragraph about a surprise bill.");
    await user.click(within(sheet).getByRole("button", { name: "Save thread" }));

    await waitFor(() => expect(mockedSaveThread).toHaveBeenCalledWith("cap-thread", [
      { text: PARAGRAPH_ONE, startOffset: 0, endOffset: PARAGRAPH_ONE.length },
      { text: "Edited second paragraph about a surprise bill." },
    ]));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Review this Thread" })).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith("Thread saved. Moved to in progress.");

    const firstSection = screen.getByRole("region", { name: "Paragraph p1" });
    const secondSection = screen.getByRole("region", { name: "Paragraph p2" });
    expect(firstSection).toHaveTextContent(PARAGRAPH_ONE);
    expect(secondSection).toHaveTextContent("Edited second paragraph about a surprise bill.");

    cleanup();
    renderPage();

    expect(await screen.findByRole("region", { name: "Paragraph p1" })).toHaveTextContent(PARAGRAPH_ONE);
    expect(screen.getByRole("region", { name: "Paragraph p2" })).toHaveTextContent("Edited second paragraph about a surprise bill.");
  });

  test("anchors a new term to its paragraph and keeps page-level terms separate", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
      encounters: [
        makeEncounter({ id: "enc-anchored", threadItemId: "item-p1", term: { id: "term-wander", canonicalForm: "wander", normalizedForm: "wander", partOfSpeech: "verb" } }),
        makeEncounter({ id: "enc-page", threadItemId: null, term: { id: "term-ledger", canonicalForm: "ledger", normalizedForm: "ledger", partOfSpeech: "noun" } }),
      ],
    });
    mockedCreateTerm.mockResolvedValue({ term: { id: "term-sprawl", canonicalForm: "sprawl", normalizedForm: "sprawl", partOfSpeech: "" } });
    mockedCreateEncounter.mockImplementation(async (captureId, input) => {
      const encounter = makeEncounter({
        id: "enc-new",
        captureId,
        threadItemId: input.threadItemId ?? null,
        termId: input.termId,
        term: { id: "term-sprawl", canonicalForm: "sprawl", normalizedForm: "sprawl", partOfSpeech: "" },
      });
      currentCapture = { ...currentCapture, encounters: [...(currentCapture.encounters ?? []), encounter] };
      return { encounter };
    });
    const user = userEvent.setup();
    renderPage();

    const firstSection = await screen.findByRole("region", { name: "Paragraph p1" });
    const secondSection = screen.getByRole("region", { name: "Paragraph p2" });
    const pageLevel = screen.getByRole("region", { name: "Page-level terms" });
    expect(within(firstSection).getByRole("link", { name: "wander" })).toBeInTheDocument();
    expect(within(pageLevel).getByRole("link", { name: "ledger" })).toBeInTheDocument();
    expect(within(pageLevel).queryByRole("button", { name: "Add term" })).not.toBeInTheDocument();
    expect(within(secondSection).queryByRole("link", { name: "wander" })).not.toBeInTheDocument();

    await user.click(within(firstSection).getByRole("button", { name: "Add term" }));
    const dialog = await screen.findByRole("dialog", { name: "Link a term" });
    await user.type(within(dialog).getByLabelText("Canonical term"), "sprawl");
    await user.click(within(dialog).getByRole("button", { name: "Create and link term" }));

    await waitFor(() => expect(mockedCreateEncounter).toHaveBeenCalledWith("cap-thread", expect.objectContaining({
      termId: "term-sprawl",
      threadItemId: "item-p1",
    })));
    expect(await within(firstSection).findByRole("link", { name: "sprawl" })).toBeInTheDocument();
    expect(within(pageLevel).queryByRole("link", { name: "sprawl" })).not.toBeInTheDocument();
  });

  test("imports pasted AI results into a paragraph from its action card", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
    });
    mockedImportEncounters.mockImplementation(async (captureId, input) => {
      const foldTerm = { id: "term-fold", canonicalForm: "fold", normalizedForm: "fold", partOfSpeech: "noun" };
      const encounter = makeEncounter({
        id: "enc-fold",
        captureId,
        threadItemId: input.threadItemId ?? null,
        termId: foldTerm.id,
        surfaceForm: "fold",
        meaningInContext: "**Makna Kamus:** kelompok",
        term: foldTerm,
      });
      currentCapture = { ...currentCapture, encounters: [...(currentCapture.encounters ?? []), encounter] };
      return {
        createdTerms: 1,
        reusedTerms: 0,
        createdEncounters: 1,
        skipped: 0,
        translationSaved: false,
        items: [{ canonicalForm: "fold", termId: foldTerm.id, termStatus: "created", encounterId: encounter.id, encounterStatus: "created" }],
      };
    });
    const user = userEvent.setup();
    renderPage();

    const firstSection = await screen.findByRole("region", { name: "Paragraph p1" });
    await user.click(within(firstSection).getByRole("button", { name: "Paste AI result" }));
    const dialog = await screen.findByRole("dialog", { name: "Paste AI result" });
    fireEvent.change(within(dialog).getByLabelText("AI answer"), {
      target: {
        value: "## 2. Bedah Kosakata dan Frasa Penting\n\n### fold\n\n- **Canonical form:** fold\n- **Exact form shown:** fold\n- **Part of speech:** noun\n- **Makna Kamus:** kelompok\n",
      },
    });
    await user.click(within(dialog).getByRole("button", { name: "Import 1 term" }));

    await waitFor(() => expect(mockedImportEncounters).toHaveBeenCalledWith("cap-thread", {
      threadItemId: "item-p1",
      items: [expect.objectContaining({ canonicalForm: "fold", partOfSpeech: "noun", surfaceForm: "fold", recognition: "unknown" })],
    }));
    expect(await within(firstSection).findByRole("link", { name: "fold" })).toBeInTheDocument();
  });

  test("hides the page-level terms card until an encounter is not anchored", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
      encounters: [makeEncounter({ id: "enc-anchored", threadItemId: "item-p1", term: { id: "term-wander", canonicalForm: "wander", normalizedForm: "wander", partOfSpeech: "verb" } })],
    });
    renderPage();

    const firstSection = await screen.findByRole("region", { name: "Paragraph p1" });
    expect(within(firstSection).getByRole("link", { name: "wander" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Page-level terms" })).not.toBeInTheDocument();
    expect(screen.queryByText("No page-level terms yet.")).not.toBeInTheDocument();
  });

  test("copies an AI prompt scoped to one paragraph", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
    });
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Copy AI prompt for paragraph 2" }));
    const dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    expect(within(dialog).getByText(PARAGRAPH_TWO)).toBeInTheDocument();
    expect(within(dialog).queryByText(PARAGRAPH_ONE)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /skip/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain(PARAGRAPH_TWO);
    expect(copied).toContain("The Source");
    expect(copied).not.toContain(PARAGRAPH_ONE);
    expect(copied).not.toContain("Page-level context for the capture.");
    expect(copied).not.toContain("Terjemahan halaman.");
    expect(copied).not.toContain("A note about the whole page.");
    expect(toast.success).toHaveBeenCalledWith("Paragraph p2 prompt copied. Paste it in your AI chat.", { id: "capture-copy" });
  });

  test("keeps paragraph prompt selections per paragraph across closing, skipping, and reopening", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Copy AI prompt for paragraph 1" }));
    let dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    await user.click(within(dialog).getByRole("option", { name: "shelling" }));
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose words for section 2" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Copy AI prompt for paragraph 2" }));
    dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    expect(within(dialog).queryByRole("button", { name: "Remove shelling" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("option", { name: "surprise" }));
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose words for section 2" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Copy AI prompt for paragraph 1" }));
    dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    expect(within(dialog).getByRole("button", { name: "Remove shelling" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Remove surprise" })).not.toBeInTheDocument();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(within(dialog).getByRole("button", { name: /skip/i }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose words for section 2" })).not.toBeInTheDocument());
    expect(writeText.mock.calls[0]?.[0]).not.toContain("Only break down these items selected by the user for section 2:");

    await user.click(screen.getByRole("button", { name: "Copy AI prompt for paragraph 1" }));
    dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    expect(within(dialog).getByRole("button", { name: "Remove shelling" })).toBeInTheDocument();
  });

  test("confirms deletion of a paragraph with linked terms and falls back to page-level", async () => {
    const anchored = makeEncounter({ id: "enc-anchored", threadItemId: "item-p1", term: { id: "term-wander", canonicalForm: "wander", normalizedForm: "wander", partOfSpeech: "verb" } });
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
      encounters: [anchored],
    });
    mockedDeleteThreadItem.mockImplementation(async (_captureId, itemId) => {
      currentCapture = {
        ...currentCapture,
        threadItems: (currentCapture.threadItems ?? []).filter(item => item.id !== itemId).map((item, index) => ({ ...item, position: index + 1 })),
        encounters: (currentCapture.encounters ?? []).map(encounter => encounter.threadItemId === itemId ? { ...encounter, threadItemId: null } : encounter),
      };
      return { capture: currentCapture };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Delete paragraph 1" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText(/This paragraph has 1 linked term/)).toBeInTheDocument();
    expect(within(confirm).getByText(/keeps that encounter on this capture as page-level term/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Delete paragraph" }));

    await waitFor(() => expect(mockedDeleteThreadItem).toHaveBeenCalledWith("cap-thread", "item-p1"));
    await waitFor(() => expect(screen.getByRole("region", { name: "Paragraph p1" })).toHaveTextContent(PARAGRAPH_TWO));
    expect(screen.queryByText(PARAGRAPH_ONE)).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Paragraph 1 deleted. 1 linked term stays on this capture as page-level.");
    const pageLevel = screen.getByRole("region", { name: "Page-level terms" });
    expect(within(pageLevel).getByRole("link", { name: "wander" })).toBeInTheDocument();
  });

  test("adds, edits, and removes a paragraph translation without touching other paragraphs", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, translation: "Terjemahan paragraf kedua.", startOffset: null, endOffset: null }),
      ],
    });
    mockedSaveThread.mockImplementation(async (_captureId, items) => {
      currentCapture = {
        ...currentCapture,
        threadItems: (currentCapture.threadItems ?? []).map((item) => {
          const saved = items.find(row => row.id === item.id);
          return saved ? { ...item, translation: saved.translation ?? null } : item;
        }),
      };
      return { capture: currentCapture };
    });
    const user = userEvent.setup();
    renderPage();

    const first = await screen.findByRole("region", { name: "Paragraph p1" });
    const second = screen.getByRole("region", { name: "Paragraph p2" });
    expect(within(first).queryByText("Translation")).not.toBeInTheDocument();
    expect(within(second).getByText("Terjemahan paragraf kedua.")).toBeInTheDocument();

    await user.click(within(first).getByRole("button", { name: "Add translation for paragraph 1" }));
    await user.type(within(first).getByLabelText("Translation for p1"), "**Paragraf pertama** diterjemahkan.");
    await user.click(within(first).getByRole("button", { name: "Save translation" }));

    await waitFor(() => expect(mockedSaveThread).toHaveBeenCalledWith("cap-thread", [
      { id: "item-p1", text: PARAGRAPH_ONE, translation: "**Paragraf pertama** diterjemahkan.", startOffset: 0, endOffset: PARAGRAPH_ONE.length },
      { id: "item-p2", text: PARAGRAPH_TWO, translation: "Terjemahan paragraf kedua.", startOffset: null, endOffset: null },
    ]));
    await waitFor(() => expect(within(first).getByText("Translation")).toBeInTheDocument());
    expect(within(first).getByText("Paragraf pertama").tagName).toBe("STRONG");
    expect(within(first).getByRole("button", { name: "Edit translation for paragraph 1" })).toBeInTheDocument();
    expect(within(second).getByText("Terjemahan paragraf kedua.")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Translation saved for p1.");

    await user.click(within(first).getByRole("button", { name: "Edit translation for paragraph 1" }));
    const editor = within(first).getByLabelText("Translation for p1");
    expect(editor).toHaveValue("**Paragraf pertama** diterjemahkan.");
    await user.clear(editor);
    await user.type(editor, "Paragraf pertama yang baru.");
    await user.click(within(first).getByRole("button", { name: "Save translation" }));
    await waitFor(() => expect(mockedSaveThread).toHaveBeenLastCalledWith("cap-thread", [
      { id: "item-p1", text: PARAGRAPH_ONE, translation: "Paragraf pertama yang baru.", startOffset: 0, endOffset: PARAGRAPH_ONE.length },
      { id: "item-p2", text: PARAGRAPH_TWO, translation: "Terjemahan paragraf kedua.", startOffset: null, endOffset: null },
    ]));

    await user.click(within(first).getByRole("button", { name: "Edit translation for paragraph 1" }));
    await user.click(within(first).getByRole("button", { name: "Remove translation" }));
    await waitFor(() => expect(mockedSaveThread).toHaveBeenLastCalledWith("cap-thread", [
      { id: "item-p1", text: PARAGRAPH_ONE, translation: null, startOffset: 0, endOffset: PARAGRAPH_ONE.length },
      { id: "item-p2", text: PARAGRAPH_TWO, translation: "Terjemahan paragraf kedua.", startOffset: null, endOffset: null },
    ]));
    await waitFor(() => expect(within(first).getByRole("button", { name: "Add translation for paragraph 1" })).toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith("Translation removed from p1.");
    expect(within(second).getByText("Terjemahan paragraf kedua.")).toBeInTheDocument();
  });

  test("collapses a long paragraph translation until the reader asks for it", async () => {
    const longTranslation = `Kalimat pembuka terjemahan. ${Array.from({ length: 12 }, (_, index) => `Kalimat lanjutan nomor ${index + 1} yang menjelaskan isi paragraf dengan cukup panjang.`).join(" ")}`;
    expect(longTranslation.length).toBeGreaterThan(320);
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE, translation: longTranslation }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, translation: "Terjemahan pendek.", startOffset: null, endOffset: null }),
      ],
    });
    const user = userEvent.setup();
    renderPage();

    const first = await screen.findByRole("region", { name: "Paragraph p1" });
    const second = screen.getByRole("region", { name: "Paragraph p2" });
    expect(within(second).queryByRole("button", { name: "Show full translation" })).not.toBeInTheDocument();

    const show = await within(first).findByRole("button", { name: "Show full translation" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    const content = document.getElementById(show.getAttribute("aria-controls") ?? "");
    expect(content).toHaveAttribute("inert");
    expect(within(first).getByText(/Kalimat pembuka terjemahan/)).toBeInTheDocument();

    await user.click(show);

    const hide = within(first).getByRole("button", { name: "Show less" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    expect(content).not.toHaveAttribute("inert");
    expect(within(first).queryByRole("button", { name: "Show full translation" })).not.toBeInTheDocument();
    expect(within(first).getByRole("button", { name: "Edit translation for paragraph 1" })).toBeInTheDocument();

    await user.click(hide);

    expect(within(first).getByRole("button", { name: "Show full translation" })).toHaveAttribute("aria-expanded", "false");
    expect(content).toHaveAttribute("inert");
  });

  test("reads a paragraph aloud and highlights the spoken word", async () => {
    const { utterances } = installSpeechMock();
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE, translation: "Terjemahan paragraf pertama." }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
    });
    const user = userEvent.setup();
    renderPage();

    const first = await screen.findByRole("region", { name: "Paragraph p1" });
    const second = screen.getByRole("region", { name: "Paragraph p2" });
    await user.click(within(first).getByRole("button", { name: "Read aloud" }));
    expect(utterances[0]?.text).toContain("The first paragraph describes shelling out");

    act(() => utterances[0]!.onstart?.());
    expect(first.querySelector("[data-read-aloud-highlight]")?.textContent).toBe("The");
    expect(second.querySelector("[data-read-aloud-highlight]")).toBeNull();

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(first.querySelector("[data-read-aloud-highlight]")?.textContent).toBe("first");
    expect(within(first).getByText("Terjemahan paragraf pertama.")).toBeInTheDocument();
    expect(first.querySelectorAll("[data-read-aloud-highlight]")).toHaveLength(1);
  });

  test("stacks each full-width paragraph above a wrapping action toolbar", async () => {
    installSpeechMock();
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE, translation: "Terjemahan paragraf pertama." })],
    });
    renderPage();

    const section = await screen.findByRole("region", { name: "Paragraph p1" });
    const paragraph = within(section).getByText(PARAGRAPH_ONE);
    const toolbar = within(section).getByRole("group", { name: "Actions for paragraph 1" });
    expect(toolbar).toHaveClass("flex-wrap");
    expect(toolbar).not.toHaveClass("shrink-0");
    expect(toolbar.parentElement).toHaveClass("flex-col");
    expect(toolbar.parentElement).not.toHaveClass("sm:flex-row");
    expect(paragraph).not.toHaveClass("max-w-[68ch]");
    expect(paragraph).toHaveClass("whitespace-pre-wrap", "break-words");
    expect(paragraph.parentElement?.nextElementSibling).toBe(toolbar);
    expect(toolbar).toContainElement(within(section).getByRole("button", { name: "Read aloud" }));
    expect(toolbar).toContainElement(within(section).getByRole("button", { name: "Edit translation for paragraph 1" }));
    expect(within(toolbar).getByRole("button", { name: "Delete paragraph 1" })).toHaveClass("ml-auto");
  });

  test("confirms removing a linked paragraph in the editor before saving", async () => {
    currentCapture = makeTextCapture({
      status: "in_progress",
      threadItems: [
        threadItem({ id: "item-p1", position: 1, text: PARAGRAPH_ONE, startOffset: null, endOffset: null }),
        threadItem({ id: "item-p2", position: 2, text: PARAGRAPH_TWO, startOffset: null, endOffset: null }),
      ],
      encounters: [makeEncounter({ id: "enc-anchored", threadItemId: "item-p2" })],
    });
    mockedSaveThread.mockImplementation(async (_captureId, items) => {
      currentCapture = {
        ...currentCapture,
        threadItems: items.map((item, index) => threadItem({ id: item.id ?? `item-new-${index}`, position: index + 1, text: item.text, startOffset: item.startOffset ?? null, endOffset: item.endOffset ?? null })),
        encounters: [],
      };
      return { capture: currentCapture };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Edit thread" }));
    const sheet = await screen.findByRole("dialog", { name: "Review this Thread" });
    await user.click(within(sheet).getByRole("button", { name: "Remove paragraph 2" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText(/This paragraph has 1 linked term/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Remove paragraph" }));
    await user.click(within(sheet).getByRole("button", { name: "Save thread" }));

    await waitFor(() => expect(mockedSaveThread).toHaveBeenCalledWith("cap-thread", [
      { id: "item-p1", text: PARAGRAPH_ONE },
    ]));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Paragraph p2" })).not.toBeInTheDocument());
  });
});
