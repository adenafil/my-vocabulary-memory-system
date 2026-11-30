import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { listTermReviews } from "@/features/reviews/review-api";
import type { Recognition, TermReview } from "@/types/api";
import { TermReviewsPage } from "./term-reviews-page";

vi.mock("@/features/reviews/review-api", () => ({ listTermReviews: vi.fn() }));

const mockedListTermReviews = vi.mocked(listTermReviews);

const term = { id: "term-1", canonicalForm: "shell out", partOfSpeech: "phrasal verb" };

function review(id: string, createdAt: string, recognition: Recognition, note: string | null = null): TermReview {
  return {
    id,
    termId: term.id,
    encounterId: "encounter-1",
    recognition,
    note,
    createdAt,
    term,
    encounter: {
      id: "encounter-1",
      surfaceForm: "shelled out",
      meaningInContext: null,
      recognition: "unknown",
      createdAt,
    },
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage(initialEntry = "/terms/term-1/reviews?from=moments&sort=random&seed=stable-feed&captureId=capture-1") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/terms/:termId/reviews", Component: TermReviewsPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("term reviews page", () => {
  test("shows the term, full statistics, and history with encounter anchors", async () => {
    mockedListTermReviews.mockResolvedValueOnce({
      term,
      reviews: [
        review("review-1", "2026-10-23T11:42:00.000Z", "familiar", "First deliberate check-in."),
        review("review-2", "2026-11-02T09:15:00.000Z", "known", "Now it sticks."),
      ],
    });
    renderPage();

    expect(await screen.findByRole("heading", { name: "shell out" })).toBeInTheDocument();
    expect(screen.getByText(/Deliberate check-ins, kept apart from the encounter timeline/)).toBeInTheDocument();
    expect(screen.getByText("Total check-ins")).toBeInTheDocument();
    expect(screen.getByText("Recognition mix")).toBeInTheDocument();
    expect(screen.getByText("Return rhythm")).toBeInTheDocument();
    expect(screen.getByText("Every check-in")).toBeInTheDocument();
    expect(screen.getByText("Now it sticks.")).toBeInTheDocument();
    expect(screen.getByText("First deliberate check-in.")).toBeInTheDocument();

    const encounterLink = screen.getAllByRole("link", { name: /on “shelled out”/ })[0]!;
    expect(encounterLink).toHaveAttribute("href", "/terms/term-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1#encounter-encounter-1");
    expect(screen.getByRole("link", { name: "Back to term" })).toHaveAttribute("href", "/terms/term-1?from=moments&sort=random&seed=stable-feed&captureId=capture-1");
  });

  test("filters the history by recognition", async () => {
    mockedListTermReviews.mockResolvedValueOnce({
      term,
      reviews: [
        review("review-1", "2026-10-23T11:42:00.000Z", "familiar", "Familiar note."),
        review("review-2", "2026-11-02T09:15:00.000Z", "known", "Known note."),
      ],
    });
    renderPage("/terms/term-1/reviews");
    await screen.findByText("Known note.");

    await userEvent.click(screen.getByRole("tab", { name: /Known/ }));

    expect(screen.getByText("Known note.")).toBeInTheDocument();
    expect(screen.queryByText("Familiar note.")).not.toBeInTheDocument();
  });

  test("offers a way to start reviewing when the term has no check-ins", async () => {
    mockedListTermReviews.mockResolvedValueOnce({ term, reviews: [] });
    renderPage("/terms/term-1/reviews");

    expect(await screen.findByText("No deliberate check-ins yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start reviewing" })).toHaveAttribute("href", "/review");
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });
});
