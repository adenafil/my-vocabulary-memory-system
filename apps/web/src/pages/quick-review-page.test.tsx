import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { createReview } from "@/features/reviews/review-api";
import { getTermDetail } from "@/features/terms/term-api";
import type { TermDetail } from "@/types/api";
import { QuickReviewPage } from "./quick-review-page";

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});
vi.mock("@/features/terms/term-api", () => ({ getTermDetail: vi.fn() }));
vi.mock("@/features/reviews/review-api", () => ({ createReview: vi.fn(async () => ({ review: {} })) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockedDetail = vi.mocked(getTermDetail);
const mockedCreate = vi.mocked(createReview);

const detail: TermDetail = {
  term: { id: "term-1", canonicalForm: "run into", normalizedForm: "run into", partOfSpeech: "verb" },
  encounterCount: 1,
  firstSeen: "2026-10-01T03:00:00.000Z",
  lastSeen: "2026-10-01T03:00:00.000Z",
  recognitionSequence: ["uncertain"],
  encounters: [
    {
      id: "encounter-1",
      surfaceForm: "ran into",
      meaningInContext: "bertemu tanpa sengaja",
      recognition: "uncertain",
      note: null,
      createdAt: "2026-10-01T03:00:00.000Z",
      updatedAt: "2026-10-01T03:00:00.000Z",
      capture: {
        id: "capture-1",
        status: "curated",
        kind: "image",
        textContent: null,
        contextText: "I ran into an old friend.",
        translation: null,
        personalNote: null,
        sourceType: "book",
        sourceTitle: "Norwegian Wood",
        sourceDetail: "Chapter 2",
        sourceUrl: null,
        encounteredAt: null,
        uploadedAt: "2026-10-01T03:00:00.000Z",
        curatedAt: null,
        thumbnailUrl: "https://cdn.example/thumb.webp",
        imageUrl: "https://cdn.example/image.webp",
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/review/quick/:termId/:encounterId", Component: QuickReviewPage },
    { path: "/review", element: <p>Review home</p> },
  ], { initialEntries: ["/review/quick/term-1/encounter-1"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("quick review page", () => {
  test("shows the card context but keeps the meaning behind reveal", async () => {
    mockedDetail.mockResolvedValue(detail);
    renderPage();

    expect(await screen.findByText("run into")).toBeInTheDocument();
    expect(screen.getByText("Norwegian Wood · Chapter 2")).toBeInTheDocument();
    expect(screen.getByText("I ran into an old friend.")).toBeInTheDocument();
    expect(document.querySelector("article img")).toHaveAttribute("src", "https://cdn.example/image.webp");
    expect(screen.queryByText("bertemu tanpa sengaja")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "known" })).not.toBeInTheDocument();
  });

  test("reveals the meaning and offers all four ratings", async () => {
    mockedDetail.mockResolvedValue(detail);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /Reveal meaning/ }));

    expect(screen.getByText("bertemu tanpa sengaja")).toBeInTheDocument();
    for (const rating of ["unknown", "familiar", "uncertain", "known"]) {
      expect(screen.getByRole("button", { name: rating })).toBeInTheDocument();
    }
  });

  test("saves the chosen rating and confirms it", async () => {
    mockedDetail.mockResolvedValue(detail);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /Reveal meaning/ }));
    await user.click(screen.getByRole("button", { name: "familiar" }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith("term-1", {
      encounterId: "encounter-1",
      recognition: "familiar",
      note: null,
    }));
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(expect.stringContaining("Marked familiar")));
    expect(navigateMock).toHaveBeenCalledWith("/review", { replace: true });
  });

  test("explains when the encounter no longer exists", async () => {
    mockedDetail.mockResolvedValue({ ...detail, encounters: [] });
    renderPage();

    expect(await screen.findByText("This encounter has moved.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open review/ })).toHaveAttribute("href", "/review");
  });
});
