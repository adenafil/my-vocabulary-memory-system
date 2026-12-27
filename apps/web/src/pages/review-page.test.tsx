import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { transferableAbortController } from "node:util";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createReview, nextReviewCandidate } from "@/features/reviews/review-api";
import type { ReviewNextResponse } from "@/types/api";
import { ReviewPage } from "./review-page";

vi.mock("@/features/reviews/review-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/reviews/review-api")>();
  return {
    ...actual,
    nextReviewCandidate: vi.fn(),
    createReview: vi.fn(),
    getReviewProgress: vi.fn(async () => ({ today: 12, goal: 60, eligible: 1011, neverReviewed: 700, intervalDays: 7, progressPercent: 20, goalMet: false })),
  };
});

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return {
    ...actual,
    getSession: vi.fn(async () => ({
      session: {
        id: "session-1",
        name: "La Boum",
        sourceType: "film",
        sourceTitle: null,
        sourceDetail: null,
        sourceUrl: null,
        encounteredAt: null,
        pinnedAt: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
      },
    })),
    listSessions: vi.fn(async () => ({
      sessions: [{
        id: "session-1",
        name: "La Boum",
        sourceType: "film",
        sourceTitle: null,
        sourceDetail: null,
        sourceUrl: null,
        encounteredAt: null,
        pinnedAt: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
      }],
      nextCursor: null,
    })),
  };
});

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
        translation: null,
        sourceType: null,
        sourceTitle: null,
        sourceDetail: null,
        uploadedAt: "2026-09-19T12:00:00.000Z",
        imageUrl: "https://cdn.example/display.webp",
      },
    },
  },
  reason: null,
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
        translation: null,
        sourceType: "article",
        sourceTitle: "Football news",
        sourceDetail: null,
        uploadedAt: "2026-09-20T12:00:00.000Z",
        imageUrl: null,
      },
    },
  },
  reason: null,
};

const youtubeCandidate = {
  candidate: {
    term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "phrasal verb" },
    encounter: {
      ...imageCandidate.candidate.encounter,
      id: "encounter-youtube",
      capture: {
        ...imageCandidate.candidate.encounter.capture,
        id: "capture-youtube",
        sourceType: "video",
        sourceTitle: "A useful scene",
        sourceDetail: "A channel",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
        subtitleStartMs: 90_000,
        subtitleEndMs: 91_500,
      },
    },
  },
  reason: null,
};

afterEach(() => {
  cleanup();
  delete (navigator as unknown as Record<string, unknown>).clipboard;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => window.localStorage.clear());

function renderReview(client?: QueryClient, initialEntry = "/review") {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const queryClient = client ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/review", Component: ReviewPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return queryClient;
}

async function openReviewSetup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /review setup/i }));
  return screen.findByRole("dialog", { name: "Review setup" });
}

async function chooseRecognition(user: ReturnType<typeof userEvent.setup>, value: string) {
  const dialog = await openReviewSetup(user);
  await user.click(within(dialog).getByRole("button", { name: value }));
  await user.click(within(dialog).getByRole("button", { name: "Apply" }));
}

async function chooseQueue(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
  const dialog = await openReviewSetup(user);
  await user.click(within(dialog).getByRole("radio", { name: label }));
  await user.click(within(dialog).getByRole("button", { name: "Apply" }));
}

function stubSpeech() {
  const speak = vi.fn();
  vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 1; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
  vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
  return speak;
}

describe("review page", () => {
  test("renders the full display image without cropping", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview();

    await screen.findByText("shell out");
    expect(screen.getByRole("button", { name: "Open image viewer" })).toBeInTheDocument();
    const image = document.querySelector("article img");
    expect(image).not.toBeNull();
    expect(image!).toHaveAttribute("src", "https://cdn.example/display.webp");
    expect(image!.getAttribute("src")).not.toContain("thumb");
    expect(image!.className).toContain("object-contain");
    expect(image!.className).not.toContain("object-cover");
    const zoomHint = screen.getByText("Tap to zoom");
    expect(zoomHint.className).toContain("top-3");
    expect(zoomHint.className).not.toContain("bottom-3");
  });

  test("opens a merged capture on the frame the encounter came from", async () => {
    const base = imageCandidate.candidate.encounter;
    mockedNext.mockResolvedValue({
      candidate: {
        ...imageCandidate.candidate,
        encounter: {
          ...base,
          frameId: "frame-2",
          capture: {
            ...base.capture,
            contextText: "The merged moment line.",
            frames: [
              {
                id: "frame-1",
                isPrimary: true,
                sourceCaptureId: "capture-1",
                imageUrl: "https://cdn.example/display.webp",
                mimeType: "image/webp",
                width: 100,
                height: 50,
                subtitleStartMs: 3_000,
                subtitleEndMs: 4_000,
                contextText: "The primary frame line.",
                sourceUrl: null,
              },
              {
                id: "frame-2",
                isPrimary: false,
                sourceCaptureId: "source-2",
                imageUrl: "https://cdn.example/second.webp",
                mimeType: "image/webp",
                width: 100,
                height: 50,
                subtitleStartMs: 1_000,
                subtitleEndMs: 2_000,
                contextText: "shelled out for pay-per-view",
                sourceUrl: null,
              },
            ],
          },
        },
      },
      reason: null,
    });
    renderReview();

    await screen.findByText("shell out");
    expect(document.querySelector("article img")).toHaveAttribute("src", "https://cdn.example/second.webp");
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    expect(screen.getByText("shelled out for pay-per-view")).toBeInTheDocument();
    expect(screen.queryByText("The merged moment line.")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open capture/ })).toHaveAttribute("href", "/captures/capture-1?frame=frame-2");
  });

  test("opens an image capture in the zoom viewer", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    const trigger = screen.getByRole("button", { name: "Open image viewer" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Image detail viewer" });
    expect(within(dialog).getByRole("img", { name: "shelled out for pay-per-view" })).toHaveAttribute("src", "https://cdn.example/display.webp");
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

  test("shows the term's part of speech alongside its name before reveal", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview();

    await screen.findByText("shell out");
    expect(screen.getByText("phrasal verb")).toBeInTheDocument();
    expect(screen.queryByText("membayar")).not.toBeInTheDocument();
  });

  test("offers the saved YouTube moment on a video capture", async () => {
    mockedNext.mockResolvedValue(youtubeCandidate);
    renderReview();

    await screen.findByText("shell out");
    expect(screen.getByRole("button", { name: "Hear it" })).toBeInTheDocument();
  });

  test("does not offer a YouTube moment on a non-video capture", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview();

    await screen.findByText("shell out");
    expect(screen.queryByRole("button", { name: "Hear it" })).not.toBeInTheDocument();
  });

  test("labels a term without a part of speech as Unspecified", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "" },
        encounter: imageCandidate.candidate.encounter,
      },
      reason: null,
    });
    renderReview();

    await screen.findByText("shell out");
    expect(screen.getByText("Unspecified")).toBeInTheDocument();
  });

  test("distinguishes same-spelling terms by part of speech across cards", async () => {
    const lightNoun = {
      candidate: {
        term: { id: "term-light-noun", canonicalForm: "light", partOfSpeech: "noun" },
        encounter: { ...imageCandidate.candidate.encounter, id: "encounter-light-noun" },
      },
      reason: null,
    };
    const lightAdjective = {
      candidate: {
        term: { id: "term-light-adjective", canonicalForm: "light", partOfSpeech: "adjective" },
        encounter: { ...textCandidate.candidate.encounter, id: "encounter-light-adjective" },
      },
      reason: null,
    };
    mockedNext.mockResolvedValueOnce(lightNoun).mockResolvedValueOnce(lightAdjective);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("light");
    expect(screen.getByText("noun")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    await screen.findByText("adjective");
    expect(screen.getByText("adjective")).toBeInTheDocument();
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: ["term-light-noun"], queue: "waiting", seed: expect.any(String) });
  });

  test("ignores a candidate request abandoned by a filter change", async () => {
    let resolveFirst!: (value: ReviewNextResponse) => void;
    const firstRequest = new Promise<ReviewNextResponse>((resolve) => { resolveFirst = resolve; });
    mockedNext.mockImplementationOnce(() => firstRequest).mockResolvedValueOnce(textCandidate).mockResolvedValueOnce(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await chooseRecognition(user, "familiar");
    await screen.findByText("hat-trick");

    resolveFirst(imageCandidate);
    // Let the abandoned request settle; its term was never displayed, so it
    // must not enter session state.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockedNext).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    await screen.findByText("shell out");
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: ["familiar"], excludedTermIds: ["term-2"], queue: "waiting", seed: expect.any(String) });
  });

  test("preserves the displayed card across background refetches", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const queryClient = renderReview();
    const user = userEvent.setup();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));
    await user.type(screen.getByLabelText("Your review note (optional)"), "first card");
    await queryClient.invalidateQueries({ queryKey: ["review-next"] });

    expect(mockedNext).toHaveBeenCalledTimes(1);
    expect(screen.getByText("shell out")).toBeInTheDocument();
    expect(await screen.findByText("Meaning in this context")).toBeInTheDocument();
    expect(screen.getByLabelText("Your review note (optional)")).toHaveValue("first card");
  });

  test("fetches a fresh candidate when returning to Review after a save", async () => {
    const sharedClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate).mockResolvedValueOnce(imageCandidate);
    mockedCreate.mockResolvedValue({ review: { id: "review-1" } } as never);
    const user = userEvent.setup();
    renderReview(sharedClient);

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));
    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenCalledTimes(2);

    cleanup();
    renderReview(sharedClient);

    await screen.findByText("shell out");
    expect(mockedNext).toHaveBeenCalledTimes(3);
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: [], queue: "waiting", seed: expect.any(String) });
  });

  test("disables skip while a review save is pending and advances once it succeeds", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    let resolveSave!: (value: { review: { id: string } }) => void;
    mockedCreate.mockImplementationOnce(() => new Promise<{ review: { id: string } }>((resolve) => { resolveSave = resolve; }) as never);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /skip without rating/i })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(/saving review/i);

    // A disabled Skip cannot start a second candidate request.
    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    expect(mockedNext).toHaveBeenCalledTimes(1);

    resolveSave({ review: { id: "review-1" } });
    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenCalledTimes(2);
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
  });

  test("re-enables skip after a failed save without creating another review", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    let rejectSave!: (reason: Error) => void;
    mockedCreate.mockImplementationOnce(() => new Promise<{ review: { id: string } }>((_resolve, reject) => { rejectSave = reject; }) as never);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /skip without rating/i })).toBeDisabled();

    rejectSave(new Error("Review could not be saved."));
    expect(await screen.findByText("Review could not be saved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /skip without rating/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    await screen.findByText("hat-trick");
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
  });

  test("ignores a save that resolves after filters changed during the pending save", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    let resolveSave!: (value: { review: { id: string } }) => void;
    mockedCreate.mockImplementationOnce(() => new Promise<{ review: { id: string } }>((resolve) => { resolveSave = resolve; }) as never);
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(mockedNext).toHaveBeenCalledTimes(1);

    await chooseRecognition(user, "familiar");
    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenCalledTimes(2);

    // The pending save belongs to the previous card, so the new card stays interactive.
    expect(screen.getByRole("button", { name: /skip without rating/i })).toBeEnabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    resolveSave({ review: { id: "review-1" } });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stats-activity"] }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mockedNext).toHaveBeenCalledTimes(2);
    expect(screen.getByText("hat-trick")).toBeInTheDocument();
    invalidate.mockRestore();
  });

  test("hides a failed save error after moving to the next card", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    mockedCreate.mockRejectedValueOnce(new Error("Review could not be saved."));
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));
    expect(await screen.findByText("Review could not be saved.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    await screen.findByText("hat-trick");
    expect(screen.queryByText("Review could not be saved.")).not.toBeInTheDocument();
  });

  test("renders saved passages as text panels", async () => {
    mockedNext.mockResolvedValue(textCandidate);
    renderReview();

    expect(await screen.findByText(/Brobbey hat-trick proves fruitless/)).toBeInTheDocument();
    expect(document.querySelector("article img")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open image viewer" })).not.toBeInTheDocument();
  });

  test("shows and reads the anchored paragraph instead of the full text capture", async () => {
    const threadCandidate = {
      ...textCandidate,
      candidate: {
        ...textCandidate.candidate,
        encounter: {
          ...textCandidate.candidate.encounter,
          threadItem: { id: "p2", position: 2, text: "Anchored paragraph with hat-trick." },
          threadItemId: "p2",
        },
      },
    };
    mockedNext.mockResolvedValue(threadCandidate as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderReview();

    expect(await screen.findByText("Anchored paragraph with hat-trick.")).toBeInTheDocument();
    expect(screen.queryByText(/Brobbey hat-trick proves fruitless/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "Anchored paragraph with hat-trick.", lang: "en-US", rate: 1 });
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
            imageUrl: "https://cdn.example/display.webp",
          },
        },
      },
      reason: null,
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

  test("shows a Markdown translation after the answer is revealed", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        ...imageCandidate.candidate,
        encounter: {
          ...imageCandidate.candidate.encounter,
          capture: { ...imageCandidate.candidate.encounter.capture, translation: "**Bertemu** tanpa sengaja." },
        },
      },
      reason: null,
    });
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    expect(screen.queryByText("Translation")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /reveal answer/i }));

    expect(await screen.findByText("Translation")).toBeInTheDocument();
    expect(screen.getByText("Bertemu").tagName).toBe("STRONG");
  });

  test("hides the translation section when none is recorded", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));

    expect(await screen.findByText("Meaning in this context")).toBeInTheDocument();
    expect(screen.queryByText("Translation")).not.toBeInTheDocument();
  });

  test("offers the usage prompt only after the answer is revealed", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    expect(screen.queryByRole("button", { name: /copy usage prompt/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /reveal answer/i }));

    expect(await screen.findByRole("button", { name: /copy usage prompt/i })).toBeInTheDocument();
  });

  test("copies the usage prompt with the other recorded senses", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        ...imageCandidate.candidate,
        term: { ...imageCandidate.candidate.term, generalNote: "Usually about money." },
        otherEncounters: [{ meaningInContext: "mengeluarkan uang untuk sesuatu" }],
      },
      reason: null,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));
    await user.click(await screen.findByRole("button", { name: "Copy usage prompt for shell out (shelled out)" }));
    await user.click(await screen.findByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Definition in this context (my own words, possibly Indonesian): membayar");
    expect(prompt).toContain("Other recorded senses to avoid:");
    expect(prompt).toContain("- mengeluarkan uang untuk sesuatu");
    expect(prompt).toContain("Target CEFR level: B2");
    expect(toast.success).toHaveBeenCalledWith("Usage prompt copied at B2. Paste it into your AI chat.", { id: "usage-prompt-encounter-1" });
  });

  test("uses the general note when the contextual meaning is missing", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        ...imageCandidate.candidate,
        term: { ...imageCandidate.candidate.term, generalNote: "Usually about money." },
        encounter: { ...imageCandidate.candidate.encounter, meaningInContext: null },
        otherEncounters: [],
      },
      reason: null,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));
    await user.click(await screen.findByRole("button", { name: "Copy usage prompt for shell out (shelled out)" }));
    await user.click(await screen.findByRole("button", { name: "Copy prompt" }));

    const prompt = writeText.mock.calls[0]?.[0] as string;
    expect(prompt).toContain("Definition in this context: Not recorded.");
    expect(prompt).toContain("General note about this term (may cover other senses; use only as a hint): Usually about money.");
    expect(prompt).toContain("Infer the most likely sense from the context sentence above, using the general note only as a hint.");
  });

  test("copies at the selected example level", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));
    await user.click(screen.getByRole("button", { name: "Copy usage prompt for shell out (shelled out)" }));
    const dialog = await screen.findByRole("dialog", { name: "Copy usage prompt" });
    await user.click(within(dialog).getByRole("radio", { name: "A1" }));
    await user.click(within(dialog).getByRole("button", { name: "Copy prompt" }));

    expect(writeText.mock.calls[0]?.[0]).toContain("Target CEFR level: A1");
    expect(window.localStorage.getItem("wordkeep-usage-prompt-level")).toBe("a1");
  });

  test("refreshes recent activity and excludes the saved term before loading the next card", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    mockedCreate.mockResolvedValue({ review: { id: "review-1" } } as never);
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    const article = document.querySelector("article")!;
    await user.click(within(article).getByRole("button", { name: "known" }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stats-activity"] }));
    invalidate.mockRestore();
  });

  test("treats skip as seen for the current session", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /reveal answer/i }));
    await user.type(screen.getByLabelText("Your review note (optional)"), "Temporary note");
    await user.click(screen.getByRole("button", { name: /skip without rating/i }));

    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
    expect(mockedCreate).not.toHaveBeenCalled();
    expect(screen.queryByText("Temporary note")).not.toBeInTheDocument();
  });

  test("treats the current card as seen when filters change", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await chooseRecognition(user, "familiar");

    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: ["familiar"], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
  });

  test("does not advance the session when saving a review fails", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    mockedCreate.mockRejectedValue(new Error("Review could not be saved."));
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(within(document.querySelector("article")!).getByRole("button", { name: "known" }));

    expect(await screen.findByText("Review could not be saved.")).toBeInTheDocument();
    expect(mockedNext).toHaveBeenCalledTimes(1);
    expect(screen.getByText("shell out")).toBeInTheDocument();
  });

  test("explains the recent-review spacing and allows an explicit override", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "all_recent" } as never);
    const user = userEvent.setup();
    renderReview();

    expect(await screen.findByText(/review spacing/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /include recently reviewed terms/i }));

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: [], queue: "all", seed: expect.any(String) }));
  });

  test("scopes the review to a Session and hides global queue badges", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview(undefined, "/review?session=session-1");

    await screen.findByText("shell out");
    expect(screen.getAllByText("La Boum").length).toBeGreaterThan(0);
    expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: [],
      queue: "waiting",
      seed: expect.any(String),
      captureSessionId: "session-1",
    });
    expect(screen.getByText("12 / 60 today")).toBeInTheDocument();
    expect(screen.queryByText(/1,011 waiting/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/700 never reviewed/i)).not.toBeInTheDocument();
  });

  test("lets a Session review include terms in cooldown through All terms", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview(undefined, "/review?session=session-1");

    await screen.findByText("shell out");
    await chooseQueue(user, /all terms/i);

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: ["term-1"],
      queue: "all",
      seed: expect.any(String),
      captureSessionId: "session-1",
    }));
    expect(screen.getByText(/All terms · La Boum · All states/)).toBeInTheDocument();
  });

  test("applies the never queue from Review setup", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await chooseQueue(user, /never reviewed/i);

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: ["term-1"],
      queue: "never",
      seed: expect.any(String),
    }));
    expect(screen.getByText(/Never reviewed · All sessions · All states/)).toBeInTheDocument();
  });

  test("applies recognition filters from the Review setup dialog", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await chooseRecognition(user, "familiar");

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: ["familiar"],
      excludedTermIds: ["term-1"],
      queue: "waiting",
      seed: expect.any(String),
    }));
    expect(screen.getByText(/Waiting · All sessions · familiar/)).toBeInTheDocument();
  });

  test("clears recognition filters from the Review setup dialog", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview(undefined, "/review?recognition=familiar");

    await screen.findByText("shell out");
    const dialog = await openReviewSetup(user);
    await user.click(within(dialog).getByRole("button", { name: "Clear recognition" }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: ["term-1"],
      queue: "waiting",
      seed: expect.any(String),
    }));
    expect(screen.getByText(/Waiting · All sessions · All states/)).toBeInTheDocument();
  });

  test("maps the legacy includeRecent link to the all queue", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview(undefined, "/review?includeRecent=1");

    await screen.findByText("shell out");
    expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: [],
      queue: "all",
      seed: expect.any(String),
    });
  });

  test("explains when the never queue has no unreviewed terms left", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "no_never_reviewed" } as never);
    const user = userEvent.setup();
    renderReview(undefined, "/review?queue=never");

    expect(await screen.findByText(/no never-reviewed terms match this filter/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review all terms" }));
    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: [],
      queue: "all",
      seed: expect.any(String),
    }));
  });

  test("uses Session-specific empty-state copy", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "no_rated_encounters" } as never);
    renderReview(undefined, "/review?session=session-1");

    expect(await screen.findByText("Nothing to review in this Session.")).toBeInTheDocument();
    expect(screen.getByText(/curate a capture in this session/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Session" })).toHaveAttribute("href", "/sessions/session-1");
  });

  test("returns from a Session review to the global round through Review setup", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const user = userEvent.setup();
    renderReview(undefined, "/review?session=session-1");

    await screen.findByText("shell out");
    const scopedSeed = mockedNext.mock.calls[0]?.[0].seed;
    const dialog = await openReviewSetup(user);
    await user.click(within(dialog).getByRole("button", { name: /La Boum/ }));
    const sessions = await screen.findByRole("listbox", { name: "Sessions" });
    await user.click(within(sessions).getByRole("option", { name: /All sessions/i }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({
      recognitions: [],
      excludedTermIds: [],
      queue: "waiting",
      seed: expect.any(String),
    }));
    expect(mockedNext.mock.calls[mockedNext.mock.calls.length - 1]?.[0].seed).not.toBe(scopedSeed);
    expect(screen.queryByText("La Boum")).not.toBeInTheDocument();
  });

  test("explains when no encounter exists yet", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "no_rated_encounters" } as never);
    renderReview();

    expect(await screen.findByText("Nothing to review.")).toBeInTheDocument();
    expect(screen.getByText(/link a term to a capture first/i)).toBeInTheDocument();
  });

  test("offers to clear a filter that has no matching rated term", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "no_matches" } as never);
    const user = userEvent.setup();
    renderReview();

    expect(await screen.findByText(/no terms match this filter/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /clear filters/i }));
    await waitFor(() => expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: [], excludedTermIds: [], queue: "waiting", seed: expect.any(String) }));
  });

  test("explains when every matching term has been seen in the session", async () => {
    mockedNext.mockResolvedValue({ candidate: null, reason: "all_seen" } as never);
    renderReview();

    expect(await screen.findByText(/end of this review round/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /include recently reviewed terms/i })).not.toBeInTheDocument();
  });

  test("requests only unknown terms when that filter is selected", async () => {
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await chooseRecognition(user, "unknown");

    await screen.findByText("hat-trick");
    expect(mockedNext).toHaveBeenLastCalledWith({ recognitions: ["unknown"], excludedTermIds: ["term-1"], queue: "waiting", seed: expect.any(String) });
  });

  test("labels an encounter without a stored rating as unknown", async () => {
    mockedNext.mockResolvedValue({
      candidate: {
        term: { id: "term-1", canonicalForm: "shell out", partOfSpeech: "phrasal verb" },
        encounter: { ...imageCandidate.candidate.encounter, recognition: null },
      },
      reason: null,
    });
    renderReview();

    await screen.findByText("shell out");
    expect(within(screen.getByRole("article")).getAllByText("unknown").length).toBeGreaterThan(0);
  });

  test("reuses one shuffle seed across cards and filters within a session", async () => {
    const thirdCandidate = {
      candidate: {
        term: { id: "term-3", canonicalForm: "spill the beans", partOfSpeech: "idiom" },
        encounter: { ...imageCandidate.candidate.encounter, id: "encounter-3" },
      },
      reason: null,
    };
    mockedNext.mockResolvedValueOnce(imageCandidate).mockResolvedValueOnce(textCandidate).mockResolvedValue(thirdCandidate);
    const user = userEvent.setup();
    renderReview();

    await screen.findByText("shell out");
    await user.click(screen.getByRole("button", { name: /skip without rating/i }));
    await screen.findByText("hat-trick");
    await chooseRecognition(user, "familiar");
    await screen.findByText("spill the beans");

    const seeds = mockedNext.mock.calls.map(call => (call[0] as { seed: string }).seed);
    expect(seeds.length).toBeGreaterThan(1);
    expect(new Set(seeds).size).toBe(1);
  });

  test("starts a fresh shuffle seed on remount", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    renderReview();
    await screen.findByText("shell out");
    const firstSeed = (mockedNext.mock.calls[0]?.[0] as { seed: string }).seed;

    cleanup();
    vi.clearAllMocks();
    mockedNext.mockResolvedValue(textCandidate);
    renderReview();
    await screen.findByText("hat-trick");
    const secondSeed = (mockedNext.mock.calls[0]?.[0] as { seed: string }).seed;

    expect(firstSeed).toMatch(/^.+$/);
    expect(secondSeed).toMatch(/^.+$/);
    expect(secondSeed).not.toBe(firstSeed);
  });

  test("offers US English pronunciation for the current term", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Play pronunciation of “shell out”" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shell out", lang: "en-US" });
  });

  test("offers US English pronunciation for the form shown on the card", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Play pronunciation of “shelled out”" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shelled out", lang: "en-US" });
  });

  test("offers US English pronunciation for the context sentence", async () => {
    mockedNext.mockResolvedValue({
      ...imageCandidate,
      candidate: {
        ...imageCandidate.candidate,
        encounter: {
          ...imageCandidate.candidate.encounter,
          capture: { ...imageCandidate.candidate.encounter.capture, contextText: "**shelled out** for pay-per-view" },
        },
      },
    } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Play context sentence" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "shelled out for pay-per-view", lang: "en-US" });
  });

  test("reads a text capture aloud on the review card", async () => {
    mockedNext.mockResolvedValue(textCandidate);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: textCandidate.candidate.encounter.capture.textContent, lang: "en-US", rate: 1 });
  });

  test("highlights the spoken word on the review card", async () => {
    mockedNext.mockResolvedValue(textCandidate);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));
    const passage = textCandidate.candidate.encounter.capture.textContent!;
    const charIndex = passage.indexOf("hat-trick");
    const utterance = speak.mock.calls[0]?.[0] as { onstart?: () => void; onboundary?: (event: { name: string; charIndex: number }) => void };
    act(() => {
      utterance.onstart?.();
      utterance.onboundary?.({ name: "word", charIndex });
    });

    expect(document.querySelector("[data-read-aloud-highlight]")).toHaveTextContent("hat-trick");
  });

  test("does not offer read aloud for image captures", async () => {
    mockedNext.mockResolvedValue(imageCandidate);
    stubSpeech();
    renderReview();

    await screen.findByText("shell out");
    expect(screen.queryByRole("button", { name: "Read aloud" })).not.toBeInTheDocument();
  });
});
