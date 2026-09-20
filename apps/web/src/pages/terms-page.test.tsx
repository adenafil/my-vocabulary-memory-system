import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TermsPage } from "./terms-page";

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
});
