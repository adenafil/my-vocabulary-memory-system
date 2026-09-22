import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createReview, nextReviewCandidate } from "@/features/reviews/review-api";
import { ReviewPage } from "./review-page";

vi.mock("@/features/reviews/review-api", () => ({
  nextReviewCandidate: vi.fn(),
  createReview: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedNext = vi.mocked(nextReviewCandidate);
const mockedCreate = vi.mocked(createReview);

const imageCandidate = {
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
        kind: "image" as const,
        textContent: null,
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
};

const textCandidate = {
  candidate: {
    term: { id: "term-2", canonicalForm: "hat-trick", partOfSpeech: "noun" },
    encounter: {
      id: "encounter-2",
      surfaceForm: "hat-trick",
      meaningInContext: "tiga gol",
      recognition: "familiar" as const,
      note: null,
      createdAt: "2026-09-20T12:00:00.000Z",
      capture: {
        id: "capture-2",
        status: "curated" as const,
        kind: "text" as const,
        textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless",
        contextText: null,
        sourceType: "article",
        sourceTitle: "Football news",
        sourceDetail: null,
        uploadedAt: "2026-09-20T12:00:00.000Z",
        thumbnailUrl: null,
        imageUrl: null,
      },
    },
  },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderReview() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/review", Component: ReviewPage }], { initialEntries: ["/review"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("review page", () => {
  test("renders the full display image without cropping", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview();

    await screen.findByText("shell out");
    const image = document.querySelector("article img");
    expect(image).not.toBeNull();
    expect(image!).toHaveAttribute("src", "https://cdn.example/display.webp");
    expect(image!.getAttribute("src")).not.toContain("thumb");
    expect(image!.className).toContain("object-contain");
    expect(image!.className).not.toContain("object-cover");
  });

  test("renders saved passages as text panels", async () => {
    mockedNext.mockResolvedValue(textCandidate);
    renderReview();

    expect(await screen.findByText(/Brobbey hat-trick proves fruitless/)).toBeInTheDocument();
    expect(document.querySelector("article img")).toBeNull();
  });

  test("reveals meaning and encounter note together as the answer", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "phrasal verb" },
        encounter: {
          id: "encounter-1",
          surfaceForm: "shelled out",
          meaningInContext: "membayar",
          recognition: "unknown" as const,
          note: "Usually reluctant tone",
          createdAt: "2026-09-19T12:00:00.000Z",
          capture: {
            id: "capture-1",
            status: "curated" as const,
            kind: "image" as const,
            textContent: null,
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
    });
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    expect(screen.queryByText("membayar")).not.toBeInTheDocument();
    expect(screen.queryByText("Usually reluctant tone")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Your review note (optional)")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /reveal answer/i }));

    expect(await screen.findByText("Meaning in this context")).toBeInTheDocument();
    expect(screen.getByText("membayar")).toBeInTheDocument();
    expect(screen.getByText("Encounter note")).toBeInTheDocument();
    expect(screen.getByText("Usually reluctant tone")).toBeInTheDocument();
  });

  test("refreshes recent activity after saving a review", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    mockedCreate.mockResolvedValue({ review: { id: "review-1" } } as never);
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    const article = document.querySelector("article")!;
    await user.click(within(article).getByRole("button", { name: "known" }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stats-activity"] }));
    invalidate.mockRestore();
  });
});
