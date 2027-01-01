import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TermsPage } from "./terms-page";
import { listTermStats, searchEncounters } from "@/features/terms/term-api";

vi.mock("@/features/terms/term-api", () => ({
  listTermStats: vi.fn(async () => ({ terms: [], total: 0, nextCursor: null })),
  searchEncounters: vi.fn(async () => ({
    encounters: [
      {
        id: "hit-1",
        surfaceForm: "running",
        meaningInContext: null,
        recognition: "unknown" as const,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        frameId: "frame-2",
        term: { id: "term-1", canonicalForm: "run", normalizedForm: "run", partOfSpeech: "verb" },
        capture: { id: "capture-1", status: "curated" as const, contextText: "running late", translation: null, personalNote: null, sourceTitle: null, encounteredAt: null, uploadedAt: "2026-09-19T12:00:00.000Z" },
      },
      {
        id: "hit-2",
        surfaceForm: null,
        meaningInContext: null,
        recognition: null,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        term: { id: "term-2", canonicalForm: "retar", normalizedForm: "retar", partOfSpeech: "" },
        capture: { id: "capture-2", status: "curated" as const, contextText: null, translation: null, personalNote: null, sourceTitle: null, encounteredAt: null, uploadedAt: "2026-09-19T12:00:00.000Z" },
      },
    ],
  })),
  uniqueTermStats: (items: Array<{ termId: string }>) => [...new Map(items.map((item) => [item.termId, item])).values()],
}));

function termRow(termId: string, canonicalForm: string) {
  return {
    termId,
    canonicalForm,
    normalizedForm: canonicalForm.toLowerCase(),
    partOfSpeech: "",
    encounterCount: 1,
    firstSeen: null,
    lastSeen: null,
    recognitionSequence: [],
    latestEncounter: null,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("terms page search", () => {
  test("shows a part-of-speech badge for every match", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms?q=retar"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("Matches for “retar”")).toBeInTheDocument();
    expect(await screen.findByText("run")).toBeInTheDocument();
    expect(screen.getByText("verb")).toBeInTheDocument();
    expect(screen.getByText("Unspecified")).toBeInTheDocument();
    expect(screen.getAllByText("unknown").length).toBeGreaterThan(0);
  });

  test("links each hit to its capture frame when the encounter has one", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms?q=run"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    const links = await screen.findAllByRole("link", { name: "Capture" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/captures/capture-1?frame=frame-2");
    expect(links[1]).toHaveAttribute("href", "/captures/capture-2");
  });

  test("debounces rapid input into one search and one URL update", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    const input = screen.getByLabelText("Search encounters");
    fireEvent.change(input, { target: { value: "c" } });
    fireEvent.change(input, { target: { value: "ca" } });
    fireEvent.change(input, { target: { value: "cat" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });

    expect(vi.mocked(searchEncounters)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(searchEncounters)).toHaveBeenCalledWith("cat", 20);
    expect(router.state.location.search).toBe("?q=cat");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  test("synchronizes the input when browser navigation changes the query", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms?q=first"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(screen.getByLabelText("Search encounters")).toHaveValue("first");
    await router.navigate("/terms?q=second");

    await waitFor(() => expect(screen.getByLabelText("Search encounters")).toHaveValue("second"));
    expect(await screen.findByText("Matches for “second”")).toBeInTheDocument();
  });
});

describe("terms page pagination", () => {
  test("shows the server total and loads the next page without losing the first", async () => {
    vi.mocked(listTermStats)
      .mockResolvedValueOnce({ terms: [termRow("a", "alpha"), termRow("b", "bravo")], total: 3, nextCursor: "cursor-one" })
      .mockResolvedValueOnce({ terms: [termRow("c", "charlie")], total: 3, nextCursor: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    expect(await screen.findByText("Showing 2 of 3 terms")).toBeInTheDocument();
    expect(vi.mocked(listTermStats)).toHaveBeenCalledWith(expect.objectContaining({ sort: "frequent", limit: 40 }));

    await userEvent.click(screen.getByRole("button", { name: "Load more terms" }));
    expect(await screen.findByText("charlie")).toBeInTheDocument();
    expect(await screen.findByText("Showing 3 of 3 terms")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(vi.mocked(listTermStats)).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "cursor-one" }));
    expect(screen.queryByRole("button", { name: "Load more terms" })).not.toBeInTheDocument();
  });

  test("keeps the random seed across pages", async () => {
    vi.mocked(listTermStats).mockResolvedValue({ terms: [termRow("a", "alpha")], total: 1, nextCursor: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms?sort=random&seed=seed-one"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("alpha");
    expect(vi.mocked(listTermStats)).toHaveBeenCalledWith(expect.objectContaining({ sort: "random", seed: "seed-one", limit: 40 }));
  });

  test("keeps loaded terms and offers a retry when the next page fails", async () => {
    vi.mocked(listTermStats)
      .mockResolvedValueOnce({ terms: [termRow("a", "alpha")], total: 2, nextCursor: "cursor-one" })
      .mockRejectedValueOnce(new Error("Network down"));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load more terms" }));
    expect(await screen.findByText("Network down")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  test("offers a refresh that restarts the list when the collection changed mid-pagination", async () => {
    const { ApiError } = await import("@/lib/api-client");
    vi.mocked(listTermStats)
      .mockResolvedValueOnce({ terms: [termRow("a", "alpha")], total: 2, nextCursor: "cursor-one" })
      .mockRejectedValueOnce(new ApiError(409, "TERM_LIST_CHANGED", "The terms list changed while paging."))
      .mockResolvedValueOnce({ terms: [termRow("a", "alpha"), termRow("b", "bravo")], total: 2, nextCursor: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load more terms" }));
    expect(await screen.findByText("The terms list changed while you were browsing. Refresh to see the latest.")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Refresh list" }));
    expect(await screen.findByText("bravo")).toBeInTheDocument();
    expect(vi.mocked(listTermStats).mock.calls.at(-1)?.[0]).not.toHaveProperty("cursor");
    expect(screen.queryByRole("button", { name: "Refresh list" })).not.toBeInTheDocument();
  });
});

describe("terms page cards", () => {
  test("shows each term's latest recorded meaning and its encounter note", async () => {
    vi.mocked(listTermStats).mockResolvedValueOnce({
      terms: [
        { ...termRow("a", "cut out"), latestEncounter: { meaningInContext: "to stop doing something", note: "heard on a podcast" } },
        { ...termRow("b", "ripe"), latestEncounter: { meaningInContext: "ready to eat", note: "   " } },
        { ...termRow("c", "accomplice"), latestEncounter: null },
      ],
      total: 3,
      nextCursor: null,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("to stop doing something")).toBeInTheDocument();
    expect(screen.getByText("heard on a podcast")).toBeInTheDocument();
    expect(screen.getByText("ready to eat")).toBeInTheDocument();
    expect(screen.getByText("No contextual meaning recorded.")).toBeInTheDocument();
    // The blank note is skipped, so only the card with a real note wears the label.
    expect(screen.getAllByText("Encounter note")).toHaveLength(1);
  });

  test("clicking the pronunciation button speaks without navigating away", async () => {
    vi.mocked(listTermStats).mockResolvedValueOnce({ terms: [termRow("a", "cut out")], total: 1, nextCursor: null });
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [{ name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true }], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms", Component: TermsPage }], { initialEntries: ["/terms"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    const button = await screen.findByRole("button", { name: "Play pronunciation of “cut out”" });

    await userEvent.click(button);

    expect(speak).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe("/terms");
    // The button is a sibling of the stretched link, never a descendant, so link
    // activation can never own its click.
    expect(button.closest("a")).toBeNull();
    // jsdom cannot hit-test the stretched-link overlay, so pin the handler
    // contract instead: the click's default is swallowed, which is what keeps
    // the click from ever acting like a link activation.
    expect(fireEvent.click(button)).toBe(false);
  });
});
