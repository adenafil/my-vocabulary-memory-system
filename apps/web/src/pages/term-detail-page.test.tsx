import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TermDetailPage } from "./term-detail-page";

vi.mock("@/features/terms/term-api", () => ({
  getTermDetail: vi.fn(async () => ({
    term: { id: "term-1", canonicalForm: "shell out", normalizedForm: "shell out", partOfSpeech: "phrasal verb", generalNote: null },
    encounterCount: 3,
    firstSeen: "2026-09-19T12:00:00.000Z",
    lastSeen: "2026-09-20T12:00:00.000Z",
    recognitionSequence: ["unknown", "known"],
    encounters: [
      {
        id: "encounter-1",
        surfaceForm: "shelled out",
        meaningInContext: "membayar",
        recognition: "unknown" as const,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
        capture: {
          id: "capture-1",
          status: "curated" as const,
          kind: "image" as const,
          textContent: null,
          contextText: "shelled out for pay-per-view",
          translation: null,
          personalNote: null,
          sourceType: null,
          sourceTitle: null,
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-19T12:00:00.000Z",
          curatedAt: null,
          thumbnailUrl: "https://cdn.example/thumb-1.webp",
          imageUrl: "https://cdn.example/display-1.webp",
        },
      },
      {
        id: "encounter-2",
        surfaceForm: "shell out",
        meaningInContext: "membayar",
        recognition: "known" as const,
        note: null,
        createdAt: "2026-09-20T12:00:00.000Z",
        updatedAt: "2026-09-20T12:00:00.000Z",
        capture: {
          id: "capture-2",
          status: "curated" as const,
          kind: "image" as const,
          textContent: null,
          contextText: "shell out for a laptop",
          translation: null,
          personalNote: null,
          sourceType: null,
          sourceTitle: null,
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-20T12:00:00.000Z",
          curatedAt: null,
          thumbnailUrl: "https://cdn.example/thumb-2.webp",
          imageUrl: "https://cdn.example/display-2.webp",
        },
      },
      {
        id: "encounter-3",
        surfaceForm: "hat-trick",
        meaningInContext: "tiga gol",
        recognition: "familiar" as const,
        note: null,
        createdAt: "2026-09-21T12:00:00.000Z",
        updatedAt: "2026-09-21T12:00:00.000Z",
        capture: {
          id: "capture-3",
          status: "curated" as const,
          kind: "text" as const,
          textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless",
          contextText: null,
          translation: null,
          personalNote: null,
          sourceType: "article",
          sourceTitle: "Football news",
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          uploadedAt: "2026-09-21T12:00:00.000Z",
          curatedAt: null,
          thumbnailUrl: null,
          imageUrl: null,
        },
      },
    ],
  })),
}));

vi.mock("@/features/reviews/review-api", () => ({
  listTermReviews: vi.fn(async () => ({ reviews: [] })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("term detail page", () => {
  test("renders sharp display images without cropping", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("Encounters");
    const articles = [...document.querySelectorAll("ol > li > article")];
    expect(articles).toHaveLength(3);
    for (const card of articles) {
      expect(card.innerHTML).not.toContain("md:grid-cols");
    }
    const images = [...document.querySelectorAll("ol img")];
    expect(images).toHaveLength(2);
    for (const image of images) {
      const src = image.getAttribute("src") ?? "";
      expect(src).toContain("display");
      expect(src).not.toContain("thumb");
      expect(image.className).toContain("object-contain");
      expect(image.className).toContain("max-h-[70vh]");
      expect(image.className).not.toContain("object-cover");
    }
  });

  test("renders saved passages as text panels", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/terms/:termId", Component: TermDetailPage }], { initialEntries: ["/terms/term-1"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    expect(await screen.findByText(/Brobbey hat-trick proves fruitless/)).toBeInTheDocument();
    expect(screen.getAllByText("Text capture").length).toBeGreaterThan(0);
  });
});
