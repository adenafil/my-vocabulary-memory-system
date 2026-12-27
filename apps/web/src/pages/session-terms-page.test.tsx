import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { getSession, listSessionTerms } from "@/features/sessions/session-api";
import { SessionTermsPage } from "./session-terms-page";
import type { SessionTermEntry } from "@/types/api";

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, getSession: vi.fn(), listSessionTerms: vi.fn() };
});

const mockedSession = vi.mocked(getSession);
const mockedTerms = vi.mocked(listSessionTerms);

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
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function renderPage(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/sessions/:sessionId/terms", Component: SessionTermsPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("session terms page", () => {
  test("lists one row per encounter with term and capture links", async () => {
    setupMocks();
    renderPage("/sessions/session-1/terms");

    expect(await screen.findByRole("heading", { level: 1, name: "Terms from this Session." })).toBeInTheDocument();
    expect(screen.getByText("1 term")).toBeInTheDocument();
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
});
