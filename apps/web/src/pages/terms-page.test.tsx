import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TermsPage } from "./terms-page";
import { searchEncounters } from "@/features/terms/term-api";

vi.mock("@/features/terms/term-api", () => ({
  listTermStats: vi.fn(async () => ({ terms: [] })),
  searchEncounters: vi.fn(async () => ({
    encounters: [
      {
        id: "hit-1",
        surfaceForm: "running",
        meaningInContext: null,
        recognition: "unknown" as const,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        term: { id: "term-1", canonicalForm: "run", normalizedForm: "run", partOfSpeech: "verb" },
        capture: { id: "capture-1", status: "curated" as const, thumbnailUrl: null, contextText: "running late", translation: null, personalNote: null, sourceTitle: null, encounteredAt: null, uploadedAt: "2026-09-19T12:00:00.000Z" },
      },
      {
        id: "hit-2",
        surfaceForm: null,
        meaningInContext: null,
        recognition: null,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        term: { id: "term-2", canonicalForm: "retar", normalizedForm: "retar", partOfSpeech: "" },
        capture: { id: "capture-2", status: "curated" as const, thumbnailUrl: null, contextText: null, translation: null, personalNote: null, sourceTitle: null, encounteredAt: null, uploadedAt: "2026-09-19T12:00:00.000Z" },
      },
    ],
  })),
}));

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
    expect(screen.getByText("unknown")).toBeInTheDocument();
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
