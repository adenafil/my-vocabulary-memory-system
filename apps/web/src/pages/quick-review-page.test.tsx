import { transferableAbortController } from "node:util";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
        imageUrl: "https://cdn.example/image.webp",
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function stubSpeech() {
  const speak = vi.fn();
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    lang = "";
    rate = 0;
    pitch = 0;
    voice = null;
    onstart = null;
    onend = null;
    onerror = null;
    constructor(public text: string) {}
  });
  vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
  return speak;
}

const textDetail: TermDetail = {
  ...detail,
  encounters: [
    {
      ...detail.encounters[0]!,
      capture: {
        ...detail.encounters[0]!.capture,
        kind: "text",
        textContent: "I ran into an old friend.",
        contextText: null,
        imageUrl: null,
      },
    },
  ],
};

function renderPage() {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/review/quick/:termId/:encounterId", Component: QuickReviewPage },
    { path: "/review", element: <p>Review home</p> },
  ], { initialEntries: ["/review/quick/term-1/encounter-1"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("quick review page", () => {
  test("shows the card context but keeps the meaning behind reveal", async () => {
    mockedDetail.mockResolvedValue(detail);
    renderPage();

    expect(await screen.findByText("run into")).toBeInTheDocument();
    expect(screen.getByText("Norwegian Wood · Chapter 2")).toBeInTheDocument();
    expect(screen.getByText("I ran into an old friend.")).toBeInTheDocument();
    expect(document.querySelector("article img")).toHaveAttribute("src", "https://cdn.example/image.webp");
    const zoomHint = screen.getByText("Tap to zoom");
    expect(zoomHint.className).toContain("top-3");
    expect(zoomHint.className).not.toContain("bottom-3");
    expect(screen.queryByText("bertemu tanpa sengaja")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "known" })).not.toBeInTheDocument();
  });

  test("opens the image capture in the zoom viewer", async () => {
    mockedDetail.mockResolvedValue(detail);
    const user = userEvent.setup();
    renderPage();

    const trigger = await screen.findByRole("button", { name: "Open image viewer" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Image detail viewer" });
    expect(within(dialog).getByRole("img", { name: "I ran into an old friend." })).toHaveAttribute("src", "https://cdn.example/image.webp");
    expect(within(dialog).getByText("100%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(within(dialog).getByText("150%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(within(dialog).getByText("200%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(within(dialog).getByText("150%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(within(dialog).getByText("100%")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  test("closes the image viewer when the quick card changes", async () => {
    const firstEncounter = detail.encounters[0]!;
    mockedDetail.mockResolvedValue({
      ...detail,
      encounterCount: 2,
      encounters: [firstEncounter, { ...firstEncounter, id: "encounter-2" }],
    });
    const user = userEvent.setup();
    const router = renderPage();

    await user.click(await screen.findByRole("button", { name: "Open image viewer" }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();

    await router.navigate("/review/quick/term-1/encounter-2");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open image viewer" })).toBeInTheDocument();
  });

  test("offers US English pronunciation for the term and the form shown", async () => {
    mockedDetail.mockResolvedValue(detail);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Play pronunciation of “run into”" }));
    await user.click(screen.getByRole("button", { name: "Play pronunciation of the form shown “ran into”" }));

    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "run into", lang: "en-US" });
    expect(speak.mock.calls[1]?.[0]).toMatchObject({ text: "ran into", lang: "en-US" });
  });

  test("reads the context sentence aloud", async () => {
    mockedDetail.mockResolvedValue(detail);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Play context sentence" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "I ran into an old friend.", lang: "en-US" });
  });

  test("offers read aloud for a text capture", async () => {
    mockedDetail.mockResolvedValue(textDetail);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "I ran into an old friend.", lang: "en-US", rate: 1 });
  });

  test("shows and reads the anchored paragraph instead of the full text capture", async () => {
    const threadDetail: TermDetail = {
      ...textDetail,
      encounters: [{
        ...textDetail.encounters[0]!,
        threadItem: { id: "p2", position: 2, text: "Anchored paragraph about a friend." },
        capture: {
          ...textDetail.encounters[0]!.capture,
          textContent: "Full page text that should not be shown.",
        },
      }],
    };
    mockedDetail.mockResolvedValue(threadDetail);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Anchored paragraph about a friend.")).toBeInTheDocument();
    expect(screen.queryByText(/Full page text that should not be shown/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "Anchored paragraph about a friend.", lang: "en-US", rate: 1 });
  });

  test("highlights the spoken word in a text capture", async () => {
    mockedDetail.mockResolvedValue(textDetail);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));
    const utterance = speak.mock.calls[0]?.[0] as { onstart?: () => void; onboundary?: (event: { name: string; charIndex: number }) => void };
    act(() => {
      utterance.onstart?.();
      utterance.onboundary?.({ name: "word", charIndex: 14 });
    });

    expect(document.querySelector("[data-read-aloud-highlight]")).toHaveTextContent("old");
  });

  test("does not offer read aloud for an image capture", async () => {
    mockedDetail.mockResolvedValue(detail);
    stubSpeech();
    renderPage();

    await screen.findByText("run into");
    expect(screen.queryByRole("button", { name: "Read aloud" })).not.toBeInTheDocument();
  });

  test("does not offer the image viewer for a text capture", async () => {
    mockedDetail.mockResolvedValue(textDetail);
    renderPage();

    await screen.findByText("run into");
    expect(screen.queryByRole("button", { name: "Open image viewer" })).not.toBeInTheDocument();
  });

  test("offers the saved YouTube moment for a video capture", async () => {
    mockedDetail.mockResolvedValue({
      ...detail,
      encounters: [
        {
          ...detail.encounters[0]!,
          capture: {
            ...detail.encounters[0]!.capture,
            sourceType: "video",
            sourceTitle: "A useful scene",
            sourceDetail: "A channel",
            sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
            subtitleStartMs: 90_000,
            subtitleEndMs: 91_500,
          },
        },
      ],
    });
    renderPage();

    expect(await screen.findByRole("button", { name: "Hear it" })).toBeInTheDocument();
  });

  test("does not offer the YouTube moment for a non-video capture", async () => {
    mockedDetail.mockResolvedValue(detail);
    renderPage();

    await screen.findByText("run into");
    expect(screen.queryByRole("button", { name: "Hear it" })).not.toBeInTheDocument();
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
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith(expect.stringContaining("Marked familiar"), { id: "quick-review" }));
    expect(navigateMock).toHaveBeenCalledWith("/review", { replace: true });
  });

  test("explains when the encounter no longer exists", async () => {
    mockedDetail.mockResolvedValue({ ...detail, encounters: [] });
    renderPage();

    expect(await screen.findByText("This encounter has moved.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open review/ })).toHaveAttribute("href", "/review");
  });
});
