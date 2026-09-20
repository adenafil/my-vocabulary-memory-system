import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ReviewPage } from "./review-page";

vi.mock("@/features/reviews/review-api", () => ({
  nextReviewCandidate: vi.fn(async () => ({
    candidate: {
      term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "phrasal verb" },
      encounter: {
        id: "encounter-1",
        surfaceForm: "shelled out",
        meaningInContext: "membayar",
        recognition: "unknown" as const,
        note: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        capture: {
          id: "capture-1",
          status: "curated" as const,
          contextText: "shelled out for pay-per-view",
          sourceType: null,
          sourceTitle: null,
          sourceDetail: null,
          uploadedAt: "2026-09-19T12:00:00.000Z",
          thumbnailUrl: "https://cdn.example/thumb.webp",
          imageUrl: "https://cdn.example/display.webp",
        },
      },
    },
  })),
  createReview: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("review page", () => {
  test("renders the full display image without cropping", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/review", Component: ReviewPage }], { initialEntries: ["/review"] });
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);

    await screen.findByText("shell out");
    const image = document.querySelector("article img");
    expect(image).not.toBeNull();
    expect(image!).toHaveAttribute("src", "https://cdn.example/display.webp");
    expect(image!.getAttribute("src")).not.toContain("thumb");
    expect(image!.className).toContain("object-contain");
    expect(image!.className).not.toContain("object-cover");
  });
});
