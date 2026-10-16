import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { StatsPage } from "./stats-page";

vi.mock("@/features/terms/term-api", () => ({
  getStatsOverview: vi.fn(async () => ({
    captures: { total: 3, byStatus: { inbox: 1, in_progress: 0, curated: 2, archived: 0 } },
    terms: { total: 2 },
    encounters: { total: 4 },
    repeatedTerms: { twice: 2, thriceOrMore: 0 },
    mostFrequent: [
      { term: { id: "term-verb", canonicalForm: "run", normalizedForm: "run", partOfSpeech: "verb" }, encounterCount: 3, firstSeen: null, lastSeen: null },
      { term: { id: "term-plain", canonicalForm: "retar", normalizedForm: "retar", partOfSpeech: "" }, encounterCount: 2, firstSeen: null, lastSeen: null },
      { term: { id: "term-long", canonicalForm: "bust balls (variasi ejaan: bust someone's balls)", normalizedForm: "bust balls (variasi ejaan: bust someone's balls)", partOfSpeech: "noun" }, encounterCount: 2, firstSeen: null, lastSeen: null },
    ],
    learned: [],
    forgotten: [],
    distinctSources: { titles: 1, types: 1 },
  })),
  getStatsActivity: vi.fn(async () => ({
    days: 365,
    startDate: "2025-09-23",
    endDate: "2026-09-23",
    totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
    buckets: [],
  })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("stats page most frequent", () => {
  test("shows a part-of-speech label for every frequent term", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/stats", Component: StatsPage }], { initialEntries: ["/stats"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("Most frequent")).toBeInTheDocument();
    expect(await screen.findByText("run")).toBeInTheDocument();
    expect(screen.getByText("verb")).toBeInTheDocument();
    expect(screen.getByText("Unspecified")).toBeInTheDocument();
  });

  test("renders the full canonical form for long term names", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: "/stats", Component: StatsPage }], { initialEntries: ["/stats"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText("bust balls (variasi ejaan: bust someone's balls)")).toBeInTheDocument();
  });
});
