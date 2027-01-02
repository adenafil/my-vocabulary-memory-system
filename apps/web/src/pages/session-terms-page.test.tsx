import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { getSession, getSessionTermPosition, getSessionTermSort, listAllSessionTerms, listSessionTerms, saveSessionTermPosition, saveSessionTermSort } from "@/features/sessions/session-api";
import { SessionTermsPage } from "./session-terms-page";
import type { CaptureFrame, SessionTermEntry } from "@/types/api";

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return {
    ...actual,
    getSession: vi.fn(),
    listSessionTerms: vi.fn(),
    listAllSessionTerms: vi.fn(),
    getSessionTermPosition: vi.fn(),
    saveSessionTermPosition: vi.fn(),
    getSessionTermSort: vi.fn(),
    saveSessionTermSort: vi.fn(),
  };
});

const mockedSession = vi.mocked(getSession);
const mockedTerms = vi.mocked(listSessionTerms);
const mockedAllTerms = vi.mocked(listAllSessionTerms);
const mockedGetPosition = vi.mocked(getSessionTermPosition);
const mockedSavePosition = vi.mocked(saveSessionTermPosition);
const mockedGetSort = vi.mocked(getSessionTermSort);
const mockedSaveSort = vi.mocked(saveSessionTermSort);

function makeEntry(overrides: Partial<SessionTermEntry> = {}): SessionTermEntry {
  return {
    id: "encounter-1",
    surfaceForm: "alpha form",
    meaningInContext: "A **meaning** recorded here.",
    recognition: "familiar",
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    term: { id: "term-1", canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "noun" },
    capture: {
      id: "cap-1",
      status: "curated",
      kind: "image",
      textContent: null,
      contextText: "The alpha passage.",
      translation: null,
      personalNote: null,
      sourceType: null,
      sourceTitle: "A source page",
      sourceDetail: null,
      sourceUrl: null,
      subtitleStartMs: null,
      subtitleEndMs: null,
      encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z",
      curatedAt: "2026-09-19T12:00:00.000Z",
      imageUrl: "https://cdn.example/cap-1.webp",
    },
    ...overrides,
  };
}

function setupMocks() {
  mockedSession.mockResolvedValue({
    session: {
      id: "session-1",
      name: "Term session",
      sourceType: null,
      sourceTitle: null,
      sourceDetail: null,
      sourceUrl: null,
      encounteredAt: null,
      createdAt: "2026-09-19T12:00:00.000Z",
      updatedAt: "2026-09-19T12:00:00.000Z",
    },
  } as never);
  mockedTerms.mockResolvedValue({
    entries: [makeEntry()],
    counts: { termCount: 1, encounterCount: 1, captureCount: 1 },
    nextCursor: null,
  } as never);
  mockedAllTerms.mockResolvedValue([makeEntry()]);
  mockedGetPosition.mockResolvedValue({ position: null });
  mockedSavePosition.mockResolvedValue({
    position: { encounterId: "encounter-1", updatedAt: "2026-09-19T12:00:00.000Z" },
  });
  mockedGetSort.mockResolvedValue({ sort: "recent" });
  mockedSaveSort.mockImplementation(async (_sessionId, sort) => ({ sort }));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function makeFrame(id: string, imageUrl: string | null, isPrimary = false): CaptureFrame {
  return {
    id,
    isPrimary,
    sourceCaptureId: `source-${id}`,
    imageUrl,
    mimeType: imageUrl ? "image/webp" : null,
    width: imageUrl ? 100 : null,
    height: imageUrl ? 50 : null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    sourceUrl: null,
  };
}

function renderPage(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/sessions/:sessionId/terms", Component: SessionTermsPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

function namedEntry(id: string, label: string): SessionTermEntry {
  return makeEntry({
    id,
    term: { id: `term-${id}`, canonicalForm: label, normalizedForm: label, partOfSpeech: "" },
    capture: { ...makeEntry().capture, id: `cap-${id}`, sourceTitle: `${label} source` },
  });
}

/** Lays rows out vertically so the hook's reading line can pick a top row. */
function mockRowLayout() {
  let bottoms: Record<string, number> = {};
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const id = this.getAttribute("data-session-term-id");
    const bottom = (id && bottoms[id]) || 0;
    const top = bottom - 100;
    return { x: 0, y: top, top, bottom, left: 0, right: 800, width: 800, height: 100, toJSON: () => ({}) } as DOMRect;
  });
  return {
    set(next: Record<string, number>) {
      bottoms = next;
    },
  };
}

describe("session terms page", () => {
  test("lists one row per encounter with term and capture links", async () => {
    setupMocks();
    renderPage("/sessions/session-1/terms");

    expect(await screen.findByRole("heading", { level: 1, name: "Terms from this Session." })).toBeInTheDocument();
    expect(await screen.findByText("1 term")).toBeInTheDocument();
    expect(screen.getByText("1 encounter")).toBeInTheDocument();
    expect(screen.getByText("1 capture")).toBeInTheDocument();
    expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "recent", limit: 20 });

    const termLink = screen.getByRole("link", { name: "alpha" });
    expect(termLink).toHaveAttribute("href", "/terms/term-1?from=session-terms&sessionId=session-1");

    const captureLink = [...document.querySelectorAll("a")].find((link) => link.getAttribute("href") === "/captures/cap-1?from=session&sessionId=session-1");
    expect(captureLink).toBeDefined();
    expect(screen.getByAltText("The alpha passage.")).toBeInTheDocument();
    expect(screen.getByText("A source page")).toBeInTheDocument();
    expect(screen.getByText("meaning").tagName).toBe("STRONG");
  });

  test("offers the AI prompt dialog and follows the active search scope", async () => {
    setupMocks();
    renderPage("/sessions/session-1/terms?q=alpha");
    await screen.findByRole("heading", { level: 1, name: "Terms from this Session." });
    await waitFor(() => expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "recent", limit: 20, query: "alpha" }));
    const user = (await import("@testing-library/user-event")).default.setup();

    await user.click(screen.getByRole("button", { name: "Copy AI prompt for this Session" }));

    const dialog = await screen.findByRole("dialog", { name: "Copy AI prompt" });
    expect(within(dialog).getByRole("radio", { name: "Search results for “alpha”" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "All session terms" })).toBeInTheDocument();
    await waitFor(() => expect(mockedAllTerms).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", query: "alpha" })));
    expect(await within(dialog).findByRole("checkbox", { name: /alpha/ })).toBeChecked();
  });

  test("previews the anchored paragraph instead of the full text capture", async () => {
    setupMocks();
    mockedTerms.mockResolvedValue({
      entries: [makeEntry({
        threadItem: { id: "p2", position: 2, text: "Anchored paragraph for this row." },
        capture: {
          ...makeEntry().capture,
          kind: "text",
          textContent: "Full page text that should not be previewed.",
        },
      })],
      counts: { termCount: 1, encounterCount: 1, captureCount: 1 },
      nextCursor: null,
    } as never);
    renderPage("/sessions/session-1/terms");

    expect(await screen.findByText("Anchored paragraph for this row.")).toBeInTheDocument();
    expect(screen.queryByText(/Full page text that should not be previewed/)).not.toBeInTheDocument();
  });

  test("offers Hear it only for a playable YouTube moment", async () => {
    setupMocks();
    const moment = makeEntry({
      id: "encounter-moment",
      term: { id: "term-moment", canonicalForm: "beta", normalizedForm: "beta", partOfSpeech: "" },
      capture: {
        ...makeEntry().capture,
        id: "cap-moment",
        kind: "moment",
        sourceType: "youtube",
        sourceTitle: "A talk",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        subtitleStartMs: 90_000,
        subtitleEndMs: 93_000,
        imageUrl: null,
      },
    });
    mockedTerms.mockResolvedValue({
      entries: [makeEntry(), moment],
      counts: { termCount: 2, encounterCount: 2, captureCount: 2 },
      nextCursor: null,
    } as never);
    renderPage("/sessions/session-1/terms");

    expect(await screen.findAllByRole("button", { name: "Hear it" })).toHaveLength(1);
  });

  test("renders long contextual meanings as Markdown with an expand control", async () => {
    setupMocks();
    const longMeaning = ["**First sense**", ...Array.from({ length: 20 }, (_, index) => `Sense ${index + 1}: a long dictionary explanation that keeps going.`)].join("\n\n");
    mockedTerms.mockResolvedValue({
      entries: [makeEntry({ meaningInContext: longMeaning })],
      counts: { termCount: 1, encounterCount: 1, captureCount: 1 },
      nextCursor: null,
    } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderPage("/sessions/session-1/terms");

    expect((await screen.findByText("First sense")).tagName).toBe("STRONG");
    await user.click(await screen.findByRole("button", { name: "Show full meaning" }));
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
  });

  test("shows the fallback when the contextual meaning is empty", async () => {
    setupMocks();
    mockedTerms.mockResolvedValue({
      entries: [makeEntry({ meaningInContext: null })],
      counts: { termCount: 1, encounterCount: 1, captureCount: 1 },
      nextCursor: null,
    } as never);
    renderPage("/sessions/session-1/terms");

    expect(await screen.findByText("No contextual meaning recorded.")).toBeInTheDocument();
  });

  test("passes the search and sort to the API and keeps them in term links", async () => {
    setupMocks();
    mockedTerms.mockResolvedValue({
      entries: [makeEntry({ term: { id: "term-1", canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "noun" } })],
      counts: { termCount: 1, encounterCount: 1, captureCount: 1 },
      nextCursor: null,
    } as never);
    renderPage("/sessions/session-1/terms?q=alpha&sort=alpha");

    await screen.findByRole("heading", { level: 1, name: "Terms from this Session." });
    await waitFor(() => expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "alpha", limit: 20, query: "alpha" }));
    expect(screen.getByRole("link", { name: "alpha" })).toHaveAttribute("href", "/terms/term-1?from=session-terms&sessionId=session-1&q=alpha&sort=alpha");
    expect(screen.getByText(/1 encounter matches “alpha”/)).toBeInTheDocument();
  });

  test("typing a search updates the URL after the debounce", async () => {
    setupMocks();
    const { transferableAbortController } = await import("node:util");
    // jsdom's AbortSignal is not accepted by Node's Request during memory-router navigation.
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    try {
      const router = renderPage("/sessions/session-1/terms");
      await screen.findByRole("heading", { level: 1, name: "Terms from this Session." });

      fireEvent.change(screen.getByLabelText("Search terms"), { target: { value: "beta" } });
      await waitFor(() => expect(router.state.location.search).toContain("q=beta"), { timeout: 1_500 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("loads the next page without repeating the first page", async () => {
    setupMocks();
    const second = makeEntry({
      id: "encounter-2",
      term: { id: "term-2", canonicalForm: "beta", normalizedForm: "beta", partOfSpeech: "" },
      capture: { ...makeEntry().capture, id: "cap-2", kind: "text", textContent: "A beta passage.", imageUrl: null },
    });
    mockedTerms
      .mockResolvedValueOnce({
        entries: [makeEntry()],
        counts: { termCount: 2, encounterCount: 2, captureCount: 2 },
        nextCursor: "cursor-1",
      } as never)
      .mockResolvedValueOnce({ entries: [second], counts: null, nextCursor: null } as never);

    const user = (await import("@testing-library/user-event")).default.setup();
    renderPage("/sessions/session-1/terms");
    await screen.findByRole("link", { name: "alpha" });
    await user.click(screen.getByRole("button", { name: "Load more encounters" }));

    expect(await screen.findByRole("link", { name: "beta" })).toBeInTheDocument();
    expect(mockedTerms).toHaveBeenLastCalledWith({ sessionId: "session-1", sort: "recent", limit: 20, cursor: "cursor-1" });
    expect(screen.getByText("Showing 2 of 2 encounters")).toBeInTheDocument();
  });

  test("merges framesByCapture across loaded pages", async () => {
    setupMocks();
    const firstEntry = makeEntry({ id: "encounter-1", frameId: "frame-1b" });
    const secondEntry = namedEntry("encounter-2", "beta");
    secondEntry.frameId = "frame-2b";
    secondEntry.capture = { ...secondEntry.capture, kind: "image", imageUrl: null };
    mockedTerms
      .mockResolvedValueOnce({
        entries: [firstEntry],
        framesByCapture: {
          "cap-1": [
            makeFrame("frame-1a", "https://cdn.example/frame-1a.webp", true),
            makeFrame("frame-1b", "https://cdn.example/frame-1b.webp"),
          ],
        },
        counts: { termCount: 2, encounterCount: 2, captureCount: 2 },
        nextCursor: "cursor-1",
      } as never)
      .mockResolvedValueOnce({
        entries: [secondEntry],
        framesByCapture: {
          "cap-encounter-2": [
            makeFrame("frame-2a", "https://cdn.example/frame-2a.webp", true),
            makeFrame("frame-2b", "https://cdn.example/frame-2b.webp"),
          ],
        },
        counts: null,
        nextCursor: null,
      } as never);

    const user = (await import("@testing-library/user-event")).default.setup();
    renderPage("/sessions/session-1/terms");
    await screen.findByRole("link", { name: "alpha" });
    expect(within(document.querySelector('[data-session-term-id="encounter-1"]') as HTMLElement).getByLabelText("Frame 2 of 2")).toHaveTextContent("2 / 2");

    await user.click(screen.getByRole("button", { name: "Load more encounters" }));
    await screen.findByRole("link", { name: "beta" });
    const firstRow = document.querySelector('[data-session-term-id="encounter-1"]') as HTMLElement;
    const secondRow = document.querySelector('[data-session-term-id="encounter-2"]') as HTMLElement;
    expect(within(firstRow).getByRole("img")).toHaveAttribute("src", "https://cdn.example/frame-1b.webp");
    expect(within(firstRow).getByRole("link", { name: /Open capture from/ })).toHaveAttribute("href", "/captures/cap-1?from=session&sessionId=session-1&frame=frame-1b");
    expect(within(secondRow).getByRole("img")).toHaveAttribute("src", "https://cdn.example/frame-2b.webp");
    expect(within(secondRow).getByLabelText("Frame 2 of 2")).toHaveTextContent("2 / 2");
    expect(within(secondRow).getByRole("link", { name: /Open capture from/ })).toHaveAttribute("href", "/captures/cap-encounter-2?from=session&sessionId=session-1&frame=frame-2b");
  });

  test("explains how terms appear when the Session has none yet", async () => {
    setupMocks();
    mockedTerms.mockResolvedValue({ entries: [], counts: { termCount: 0, encounterCount: 0, captureCount: 0 }, nextCursor: null } as never);
    renderPage("/sessions/session-1/terms");

    expect(await screen.findByText("No terms here yet.")).toBeInTheDocument();
    expect(screen.getByText(/Curate a capture and link a term/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Session" })).toHaveAttribute("href", "/sessions/session-1");
  });

  test("shows a search-specific empty state", async () => {
    setupMocks();
    mockedTerms.mockResolvedValue({ entries: [], counts: { termCount: 0, encounterCount: 0, captureCount: 0 }, nextCursor: null } as never);
    renderPage("/sessions/session-1/terms?q=quiet");

    expect(await screen.findByText("No matching terms.")).toBeInTheDocument();
    expect(screen.getByText(/No encounter in this Session matches “quiet”/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
  });

  test("restores a saved position from a later page and suppresses saving while restoring", async () => {
    setupMocks();
    const firstPage = [namedEntry("encounter-1", "alpha"), namedEntry("encounter-2", "beta")];
    const target = namedEntry("encounter-3", "gamma");
    let resolveSecondPage: (value: unknown) => void = () => {};
    const secondPage = new Promise(resolve => { resolveSecondPage = resolve; });
    mockedTerms.mockImplementation(async input => {
      if (input.cursor === "cursor-1") return secondPage as never;
      return {
        entries: firstPage,
        counts: { termCount: 3, encounterCount: 3, captureCount: 3 },
        nextCursor: "cursor-1",
      } as never;
    });
    mockedGetPosition.mockResolvedValue({
      position: { encounterId: "encounter-3", updatedAt: "2026-09-19T12:00:00.000Z" },
    });
    const layout = mockRowLayout();
    layout.set({ "encounter-1": 300, "encounter-2": 500 });
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    renderPage("/sessions/session-1/terms");

    await screen.findByRole("link", { name: "alpha" });
    await waitFor(() => expect(mockedTerms).toHaveBeenCalledWith(expect.objectContaining({ cursor: "cursor-1" })));
    fireEvent.scroll(window);
    await new Promise(resolve => setTimeout(resolve, 450));
    expect(mockedSavePosition).not.toHaveBeenCalled();

    resolveSecondPage({ entries: [target], counts: null, nextCursor: null });
    await waitFor(() => {
      expect(document.querySelector('[data-session-term-id="encounter-3"][data-highlighted="true"]')).not.toBeNull();
    });
    expect(screen.getByText("Resumed where you left off.")).toBeInTheDocument();
    await waitFor(() => expect(scrollSpy).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
    expect(scrollSpy.mock.contexts).toContain(document.getElementById("session-term-encounter-3"));
    expect(mockedSavePosition).not.toHaveBeenCalled();

    layout.set({ "encounter-1": 140, "encounter-2": 320, "encounter-3": 520 });
    await new Promise(resolve => setTimeout(resolve, 450));
    fireEvent.scroll(window);
    await waitFor(
      () => expect(mockedSavePosition).toHaveBeenCalledWith("session-1", { sort: "recent", encounterId: "encounter-2" }),
      { timeout: 1_500 },
    );
  });

  test("falls back to the top for a stale marker and debounces the replacement save", async () => {
    setupMocks();
    const entries = [namedEntry("encounter-1", "alpha"), namedEntry("encounter-2", "beta")];
    mockedTerms.mockResolvedValue({
      entries,
      counts: { termCount: 2, encounterCount: 2, captureCount: 2 },
      nextCursor: null,
    } as never);
    mockedGetPosition.mockResolvedValue({
      position: { encounterId: "encounter-gone", updatedAt: "2026-09-19T12:00:00.000Z" },
    });
    const layout = mockRowLayout();
    layout.set({ "encounter-1": 300, "encounter-2": 500 });
    renderPage("/sessions/session-1/terms");

    await screen.findByRole("link", { name: "alpha" });
    await waitFor(() => expect(mockedGetPosition).toHaveBeenCalledWith("session-1", "recent", expect.anything()));
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull();

    fireEvent.scroll(window);
    await new Promise(resolve => setTimeout(resolve, 120));
    layout.set({ "encounter-1": 120, "encounter-2": 280 });
    fireEvent.scroll(window);
    await waitFor(
      () => expect(mockedSavePosition).toHaveBeenCalledWith("session-1", { sort: "recent", encounterId: "encounter-2" }),
      { timeout: 1_500 },
    );
    expect(mockedSavePosition).toHaveBeenCalledTimes(1);

    fireEvent.scroll(window);
    await new Promise(resolve => setTimeout(resolve, 550));
    expect(mockedSavePosition).toHaveBeenCalledTimes(1);
  });

  test("ignores reading position while searching and resumes after clearing the search", async () => {
    setupMocks();
    const alpha = namedEntry("encounter-1", "alpha");
    const beta = namedEntry("encounter-2", "beta");
    mockedTerms.mockImplementation(async input => input.query
      ? { entries: [alpha], counts: { termCount: 1, encounterCount: 1, captureCount: 1 }, nextCursor: null } as never
      : { entries: [alpha, beta], counts: { termCount: 2, encounterCount: 2, captureCount: 2 }, nextCursor: null } as never);
    mockedGetPosition.mockResolvedValue({
      position: { encounterId: "encounter-2", updatedAt: "2026-09-19T12:00:00.000Z" },
    });
    const layout = mockRowLayout();
    layout.set({ "encounter-1": 300, "encounter-2": 500 });
    const user = (await import("@testing-library/user-event")).default.setup();
    renderPage("/sessions/session-1/terms?q=alpha");

    await screen.findByRole("link", { name: "alpha" });
    expect(screen.queryByRole("link", { name: "beta" })).not.toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 500));
    fireEvent.scroll(window);
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(mockedGetPosition).not.toHaveBeenCalled();
    expect(mockedSavePosition).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear search terms" }));
    await waitFor(() => expect(mockedGetPosition).toHaveBeenCalledWith("session-1", "recent", expect.anything()));
    await waitFor(() => {
      expect(document.querySelector('[data-session-term-id="encounter-2"][data-highlighted="true"]')).not.toBeNull();
    });
    expect(mockedSavePosition).not.toHaveBeenCalled();
  });

  test("requests and saves the reading position for the active sort", async () => {
    setupMocks();
    const layout = mockRowLayout();
    layout.set({ "encounter-1": 300 });
    renderPage("/sessions/session-1/terms?sort=alpha");

    await screen.findByRole("link", { name: "alpha" });
    await waitFor(() => expect(mockedGetPosition).toHaveBeenCalledWith("session-1", "alpha", expect.anything()));
    await new Promise(resolve => setTimeout(resolve, 400));
    fireEvent.scroll(window);
    await waitFor(
      () => expect(mockedSavePosition).toHaveBeenCalledWith("session-1", { sort: "alpha", encounterId: "encounter-1" }),
      { timeout: 1_500 },
    );
  });

  test("restores the saved sort, URL, and reading position when no sort is in the URL", async () => {
    setupMocks();
    mockedGetSort.mockResolvedValue({ sort: "alpha" });
    const layout = mockRowLayout();
    layout.set({ "encounter-1": 300 });
    const router = renderPage("/sessions/session-1/terms");

    await screen.findByRole("link", { name: "alpha" });
    expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "alpha", limit: 20 });
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get("sort")).toBe("alpha"));
    expect(screen.getByRole("combobox", { name: "Sort encounters" })).toHaveTextContent("A – Z");
    await waitFor(() => expect(mockedGetPosition).toHaveBeenCalledWith("session-1", "alpha", expect.anything()));
    expect(mockedSaveSort).not.toHaveBeenCalled();
  });

  test("keeps the search query while restoring the saved sort into the URL", async () => {
    setupMocks();
    mockedGetSort.mockResolvedValue({ sort: "alpha" });
    const router = renderPage("/sessions/session-1/terms?q=alpha");

    await screen.findByRole("link", { name: "alpha" });
    await waitFor(() => expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "alpha", limit: 20, query: "alpha" }));
    await waitFor(() => {
      const parameters = new URLSearchParams(router.state.location.search);
      expect(parameters.get("sort")).toBe("alpha");
      expect(parameters.get("q")).toBe("alpha");
    });
    expect(mockedGetPosition).not.toHaveBeenCalled();
  });

  test("persists the sort picked in the Select immediately, without scrolling", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    const router = renderPage("/sessions/session-1/terms");

    await screen.findByRole("link", { name: "alpha" });
    await user.click(screen.getByRole("combobox", { name: "Sort encounters" }));
    await user.click(await screen.findByRole("option", { name: "A – Z" }));

    await waitFor(() => expect(mockedSaveSort).toHaveBeenCalledWith("session-1", "alpha"));
    await waitFor(() => expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "alpha", limit: 20 }));
    expect(new URLSearchParams(router.state.location.search).get("sort")).toBe("alpha");
    expect(mockedSavePosition).not.toHaveBeenCalled();

    await user.click(screen.getByRole("combobox", { name: "Sort encounters" }));
    await user.click(await screen.findByRole("option", { name: "Newest linked" }));
    await waitFor(() => expect(mockedSaveSort).toHaveBeenCalledWith("session-1", "recent"));
    expect(new URLSearchParams(router.state.location.search).get("sort")).toBe("recent");
  });

  test("remembers an explicit URL sort that differs from the saved one", async () => {
    setupMocks();
    renderPage("/sessions/session-1/terms?sort=alpha");

    await screen.findByRole("link", { name: "alpha" });
    expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "alpha", limit: 20 });
    await waitFor(() => expect(mockedSaveSort).toHaveBeenCalledWith("session-1", "alpha"));
  });

  test("falls back to recent when the saved sort cannot be loaded", async () => {
    setupMocks();
    mockedGetSort.mockRejectedValue(new Error("Not found"));
    renderPage("/sessions/session-1/terms");

    await screen.findByRole("link", { name: "alpha" });
    expect(mockedTerms).toHaveBeenCalledWith({ sessionId: "session-1", sort: "recent", limit: 20 });
    expect(screen.getByRole("combobox", { name: "Sort encounters" })).toHaveTextContent("Newest linked");
    expect(mockedGetPosition).toHaveBeenCalledWith("session-1", "recent", expect.anything());
    expect(mockedSaveSort).not.toHaveBeenCalled();
  });
});
