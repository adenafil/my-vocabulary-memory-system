import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { deleteCaptures, getCaptureCounts, listSessionCaptures, mergeCaptureFrames, setCaptureSession, updateCapture } from "@/features/captures/capture-api";
import { getSession } from "@/features/sessions/session-api";
import { LoopingSpeechDriver } from "@/features/speech/looping-speech-driver";
import { getLoopingSpeech, stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { SessionPage } from "./session-page";
import type { Capture } from "@/types/api";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, deleteCaptures: vi.fn(), getCaptureCounts: vi.fn(), listSessionCaptures: vi.fn(), mergeCaptureFrames: vi.fn(), setCaptureSession: vi.fn(), updateCapture: vi.fn() };
});

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, getSession: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

vi.mock("@/features/captures/youtube-moment-player", () => ({
  YouTubeMomentPlayer: ({ soundOn }: { soundOn?: boolean | undefined }) => (
    <div data-testid="youtube-preview" data-sound={soundOn ? "on" : "off"} />
  ),
}));

const mockedCounts = vi.mocked(getCaptureCounts);
const mockedList = vi.mocked(listSessionCaptures);
const mockedSession = vi.mocked(getSession);
const mockedDelete = vi.mocked(deleteCaptures);
const mockedMerge = vi.mocked(mergeCaptureFrames);
const mockedSetSession = vi.mocked(setCaptureSession);
const mockedUpdate = vi.mocked(updateCapture);

function makeCapture(id: string): Capture {
  return {
    id,
    status: "inbox",
    kind: "image",
    textContent: null,
    originalFilename: `${id}.jpeg`,
    subtitleStartMs: null,
    subtitleEndMs: null,
    mimeType: "image/webp",
    byteSize: 100,
    width: 100,
    height: 50,
    contextText: null,
    contextSource: null,
    ocrStatus: "pending",
    ocrText: null,
    ocrConfidence: null,
    ocrWeakWords: null,
    translation: null,
    personalNote: null,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    encounteredAt: null,
    uploadedAt: "2026-09-19T12:00:00.000Z",
    curatedAt: null,
    updatedAt: "2026-09-19T12:00:00.000Z",
    imageUrl: `https://cdn.example/${id}-display.webp`,
    captureSessionId: "session-1",
    sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

function makeFrame(id: string, position: number): Capture {
  return { ...makeCapture(id), videoImportId: "import-1", videoCuePosition: position, frameCount: 1 };
}

function makeMomentCapture(id: string): Capture {
  return {
    ...makeCapture(id),
    kind: "moment",
    originalFilename: null,
    textContent: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    imageUrl: null,
    contextText: "Bonjour tout le monde",
    contextSource: "subtitle",
    subtitleStartMs: 12_000,
    subtitleEndMs: 14_000,
    sourceType: "YouTube",
    sourceUrl: "https://www.youtube.com/watch?v=abcdefghijk&t=12s",
  };
}

function setupMocks() {
  mockedSession.mockResolvedValue({
    session: {
      id: "session-1",
      name: "Pagination session",
      sourceType: null,
      sourceTitle: null,
      sourceDetail: null,
      sourceUrl: null,
      encounteredAt: null,
      createdAt: "2026-09-19T12:00:00.000Z",
      updatedAt: "2026-09-19T12:00:00.000Z",
    },
  } as never);
  mockedCounts.mockResolvedValue({
    total: 4,
    byStatus: { inbox: 1, in_progress: 1, curated: 1, archived: 1 },
  } as never);
  mockedList.mockResolvedValue({ captures: [makeCapture("cap-1")], nextCursor: null } as never);
}

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  vi.unstubAllGlobals();
});

function renderSession(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/sessions/:sessionId", Component: SessionPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><LoopingSpeechDriver /><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: { name?: string; charIndex: number }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

function installSpeechMock() {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const synth = { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, synth, utterances };
}

describe("session page capture links", () => {
  const cases = [
    { filter: "all", entry: "/sessions/session-1", expectedSearch: "?from=session&sessionId=session-1" },
    { filter: "inbox", entry: "/sessions/session-1?status=inbox", expectedSearch: "?from=session&sessionId=session-1&status=inbox" },
    { filter: "in_progress", entry: "/sessions/session-1?status=in_progress", expectedSearch: "?from=session&sessionId=session-1&status=in_progress" },
    { filter: "curated", entry: "/sessions/session-1?status=curated", expectedSearch: "?from=session&sessionId=session-1&status=curated" },
    { filter: "archived", entry: "/sessions/session-1?status=archived", expectedSearch: "?from=session&sessionId=session-1&status=archived" },
  ] as const;

  for (const { filter, entry, expectedSearch } of cases) {
    test(`preserves the ${filter} filter in capture links`, async () => {
      setupMocks();
      renderSession(entry);
      await screen.findByRole("heading", { name: /captures/i });
      const link = document.querySelector('a[id="capture-cap-1"]');
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe(`/captures/cap-1${expectedSearch}`);
    });
  }

  test("keeps the All tab URL free of a status parameter", async () => {
    setupMocks();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });
    const link = document.querySelector('a[id="capture-cap-1"]');
    expect(link!.getAttribute("href")).not.toContain("status=");
  });
});

describe("session page edit", () => {
  test("opens the edit dialog from the detail header", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });
    await user.click(screen.getByRole("button", { name: /edit pagination session/i }));
    expect(await screen.findByText(/Fix the name or source details/)).toBeInTheDocument();
  });
});

describe("session page review", () => {
  test("links to a review scoped to the Session", async () => {
    setupMocks();
    renderSession("/sessions/session-1");

    await screen.findByRole("heading", { name: /captures/i });
    expect(screen.getByRole("link", { name: /review session/i })).toHaveAttribute("href", "/review?session=session-1");
  });

  test("links to the term list scoped to the Session", async () => {
    setupMocks();
    renderSession("/sessions/session-1");

    await screen.findByRole("heading", { name: /captures/i });
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/sessions/session-1/terms");
  });
});

describe("session page long copy", () => {
  test("prints the desk byline, source line, at-a-glance box, and printed edition", async () => {
    setupMocks();
    renderSession("/sessions/session-1");

    await screen.findByRole("heading", { level: 1, name: "Pagination session" });
    expect(screen.getByText("The Sessions Desk")).toBeInTheDocument();
    expect(screen.getByText(/Source: your archive/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ikhtisar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /The words filed under this session/ })).toHaveAttribute("href", "/sessions/session-1/terms");
    expect(screen.getByText(/A version of this story appears in print/)).toBeInTheDocument();
  });

  test("renders a long synopsis as prose without repeating the title in the metadata", async () => {
    const synopsis = "In the wake of her mother's tragic death, French teenager Junie transfers to a different high school.";
    mockedSession.mockResolvedValue({
      session: {
        id: "session-1",
        name: "The Beautiful Person (2008)",
        sourceType: "Movie",
        sourceTitle: "The Beautiful Person (2008)",
        sourceDetail: synopsis,
        sourceUrl: null,
        encounteredAt: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
      },
    } as never);
    mockedCounts.mockResolvedValue({ total: 0, byStatus: { inbox: 0, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    renderSession("/sessions/session-1");

    const heading = await screen.findByRole("heading", { level: 1, name: "The Beautiful Person (2008)" });
    expect(heading).toHaveClass("text-balance");
    expect(screen.getAllByText("The Beautiful Person (2008)")).toHaveLength(1);
    expect(screen.getAllByText("Movie").length).toBeGreaterThan(0);
    expect(screen.getByText(synopsis)).toBeInTheDocument();
  });
});

describe("session page article listening", () => {
  test("reads the synopsis and metadata as one highlighted passage shared by both listen controls", async () => {
    const synopsis = "The quiet town learned to listen closely to every passing voice and every story told along the river.";
    setupMocks();
    mockedSession.mockResolvedValue({
      session: {
        id: "session-1",
        name: "Pagination session",
        sourceType: "Movie",
        sourceTitle: "Pagination session",
        sourceDetail: synopsis,
        sourceUrl: null,
        encounteredAt: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
      },
    } as never);
    const { utterances, synth } = installSpeechMock();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");

    await screen.findByRole("heading", { level: 1, name: "Pagination session" });
    const listenButtons = screen.getAllByRole("button", { name: "Listen to this article" });
    expect(listenButtons).toHaveLength(2);
    await user.click(listenButtons[0]!);

    expect(utterances[0]!.text).toBe(`${synopsis}. Movie`);
    act(() => utterances[0]!.onstart?.());
    const dek = document.querySelector("[data-page-dek]")!;
    expect(dek.querySelector("mark")?.textContent).toBe("The");
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(dek.querySelector("mark")?.textContent).toBe("quiet");

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: synopsis.length + 2 }));
    expect(document.querySelector(".session-source-meta mark")?.textContent).toBe("Movie");

    expect(screen.getAllByRole("button", { name: "Pause reading" })).toHaveLength(2);
    await user.click(screen.getAllByRole("button", { name: "Pause reading" })[1]!);
    expect(synth.pause).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Resume reading" })).toHaveLength(2);
  });
});

describe("session page context search", () => {
  test("passes the context search to the session capture list and capture links", async () => {
    setupMocks();
    renderSession("/sessions/session-1?q=Fancy%20School");

    await screen.findByRole("heading", { name: /captures/i });
    expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", query: "Fancy School" }));
    expect(mockedCounts).toHaveBeenCalledWith({ captureSessionId: "session-1", query: "Fancy School" });
    const link = document.querySelector('a[id="capture-cap-1"]');
    expect(link!.getAttribute("href")).toContain("q=Fancy%20School");
  });

  test("keeps the context search when switching status filters", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    const { transferableAbortController } = await import("node:util");
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    try {
      const router = renderSession("/sessions/session-1?q=chatty");
      await screen.findByRole("heading", { name: /captures/i });
      await user.click(screen.getByRole("tab", { name: /curated/i }));
      await screen.findByText(/curated captures/i);

      expect(router.state.location.search).toContain("status=curated");
      expect(router.state.location.search).toContain("q=chatty");
      await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "curated", query: "chatty" })));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("shows an empty result state and clears the search", async () => {
    const { transferableAbortController } = await import("node:util");
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    try {
      mockedSession.mockResolvedValue({
        session: {
          id: "session-1",
          name: "Pagination session",
          sourceType: null,
          sourceTitle: null,
          sourceDetail: null,
          sourceUrl: null,
          encounteredAt: null,
          createdAt: "2026-09-19T12:00:00.000Z",
          updatedAt: "2026-09-19T12:00:00.000Z",
        },
      } as never);
      mockedCounts.mockResolvedValue({ total: 0, byStatus: { inbox: 0, in_progress: 0, curated: 0, archived: 0 } } as never);
      mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
      const user = (await import("@testing-library/user-event")).default.setup();
      const router = renderSession("/sessions/session-1?q=quiet");

      expect(await screen.findByText("No captures match “quiet” in this Session.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Clear search" }));

      await waitFor(() => expect(router.state.location.search).toBe(""));
      expect(await screen.findByText("No captures in this Session.")).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("session page capture sort", () => {
  test("passes the sort order to the session capture list", async () => {
    setupMocks();
    renderSession("/sessions/session-1?sort=newest");
    await screen.findByRole("heading", { name: /captures/i });
    expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", sort: "newest" }));
    const link = document.querySelector('a[id="capture-cap-1"]');
    expect(link!.getAttribute("href")).toContain("sort=newest");
  });

  test("keeps the sort order when switching status filters", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    const { transferableAbortController } = await import("node:util");
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    try {
      const router = renderSession("/sessions/session-1?sort=oldest");
      await screen.findByRole("heading", { name: /captures/i });
      await user.click(screen.getByRole("tab", { name: /curated/i }));
      await screen.findByText(/curated captures/i);
      expect(router.state.location.search).toContain("status=curated");
      expect(router.state.location.search).toContain("sort=oldest");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("session page capture selection", () => {
  test("long-press opens the bar and Detach stays available", async () => {
    setupMocks();
    mockedSetSession.mockResolvedValue({ updatedCount: 1 } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");

    await user.click(within(toolbar).getByRole("button", { name: "Detach" }));
    await waitFor(() => expect(mockedSetSession).toHaveBeenCalledWith(["cap-1"], null, "preserve_current"));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("selects every loaded capture and detaches the whole selection", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    mockedSetSession.mockResolvedValue({ updatedCount: 2 } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));

    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/^2 selected/);
    await user.click(within(toolbar).getByRole("button", { name: "Detach" }));

    await waitFor(() => expect(mockedSetSession).toHaveBeenCalledWith(["cap-1", "cap-2"], null, "preserve_current"));
  });

  test("stops the looping reader when the deleted capture owns it", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "A looping line" }], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const { synth } = installSpeechMock();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(await screen.findByRole("button", { name: "Loop context aloud" }));
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select A looping line" }));

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-1"]));
    await waitFor(() => expect(getLoopingSpeech()).toBeNull());
    expect(synth.cancel).toHaveBeenCalled();
  });

  test("keeps the loop reading when the deleted capture does not own it", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "A looping line" }, makeCapture("cap-2")], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const { synth } = installSpeechMock();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(await screen.findByRole("button", { name: "Loop context aloud" }));
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-2.jpeg" }));

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-2"]));
    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "A looping line" });
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  test("stops the moment preview when the deleted capture owns it", async () => {
    setupMocks();
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeMomentCapture("cap-moment")], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select Bonjour tout le monde" }));
    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-moment"]')).not.toBeNull());
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-moment"]));
    await waitFor(() => expect(document.querySelector("[data-preview-for]")).toBeNull());
  });

  test("deletes the held capture after confirming in the bar", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Permanently delete this capture?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-1"]));
  });

  test("returns to the capture list header after deleting a scrolled-away selection", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1?status=inbox");

    const heading = await screen.findByRole("heading", { name: /inbox captures/i });
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue({ top: -800 } as DOMRect);

    fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
    expect(heading).toHaveFocus();
  });

  test("keeps focus on the list header without scrolling when it is already visible", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1?status=inbox");

    const heading = await screen.findByRole("heading", { name: /inbox captures/i });

    fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(heading).toHaveFocus());
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("drops the selection when the route moves to another session", async () => {
    setupMocks();
    mockedSession.mockImplementation(async (id: string) => ({
      session: {
        id,
        name: id,
        sourceType: null,
        sourceTitle: null,
        sourceDetail: null,
        sourceUrl: null,
        encounteredAt: null,
        createdAt: "2026-09-19T12:00:00.000Z",
        updatedAt: "2026-09-19T12:00:00.000Z",
      },
    }) as never);
    mockedList.mockImplementation(async ({ sessionId }) => ({
      captures: [makeCapture(sessionId === "session-2" ? "cap-2" : "cap-1")],
      nextCursor: null,
    }) as never);
    const NativeRequest = Request;
    // jsdom's AbortSignal is not accepted by Node's Request during memory-router navigation.
    vi.stubGlobal("Request", class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        const { signal: _signal, ...options } = init ?? {};
        super(input, options);
      }
    });
    try {
      const router = renderSession("/sessions/session-1");
      await screen.findByRole("heading", { name: /captures/i });
      fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

      await router.navigate("/sessions/session-2");
      await screen.findByRole("heading", { level: 1, name: "session-2" });
      await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("leaves selection mode when the page outside a capture image is tapped", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    fireEvent.pointerDown(document.querySelector('a[id="capture-cap-1"]')!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    await user.click(screen.getByRole("heading", { level: 2, name: "cap-1.jpeg" }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("merges adjacent selected frames into the earliest cue without opening a capture", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [makeFrame("cap-2", 1), makeFrame("cap-1", 0)], nextCursor: null } as never);
    mockedMerge.mockResolvedValue({ capture: makeFrame("cap-1", 0), movedEncounterCount: 0 } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-2.jpeg" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Merge" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Merge 2 frames?" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Merge 2 frames" }));

    await waitFor(() => expect(mockedMerge).toHaveBeenCalledWith("cap-1", ["cap-2"]));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("moves one selected capture to In progress, clears the selection, and focuses the list header", async () => {
    setupMocks();
    mockedUpdate.mockResolvedValue({ capture: { ...makeCapture("cap-1"), status: "in_progress" } } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1?status=inbox");
    const heading = await screen.findByRole("heading", { name: /inbox captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "In progress" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("cap-1", { status: "in_progress" }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
    expect(heading).toHaveFocus();
    expect(toast.success).toHaveBeenCalledWith("Capture moved to in progress.");
  });

  test("hides In progress with no selection, several captures, or one already in progress", async () => {
    setupMocks();
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    const emptyToolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    expect(within(emptyToolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
    cleanup();

    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });
    await user.click(screen.getByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));
    expect(within(toolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
    cleanup();

    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), status: "in_progress" }], nextCursor: null } as never);
    renderSession("/sessions/session-1?status=in_progress");
    await screen.findByRole("heading", { name: /captures/i });
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    const progressToolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    expect(within(progressToolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
  });

  test("keeps the selection when moving a capture to In progress fails", async () => {
    setupMocks();
    mockedUpdate.mockRejectedValue(new Error("Could not update capture."));
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "In progress" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not update capture."));
    expect(screen.getByRole("toolbar", { name: "Capture selection" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");
    expect(within(toolbar).getByRole("button", { name: "In progress" })).toBeEnabled();
  });

  test("orders In progress before Generate stills and Detach for one selected moment", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [makeMomentCapture("cap-moment"), makeCapture("cap-2")], nextCursor: null } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select Bonjour tout le monde" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    const actionLabels = within(toolbar).getAllByRole("button")
      .map(button => button.getAttribute("aria-label"))
      .filter(label => label && !label.startsWith("Delete ") && label !== "Cancel selection");
    expect(actionLabels).toEqual(["In progress", "Generate stills", "Detach", "Select all 2"]);
  });

  test("hides Merge and explains a cue gap in the selection", async () => {
    setupMocks();
    mockedList.mockResolvedValue({ captures: [makeFrame("cap-1", 0), makeFrame("cap-3", 2)], nextCursor: null } as never);
    const user = (await import("@testing-library/user-event")).default.setup();
    renderSession("/sessions/session-1");
    await screen.findByRole("heading", { name: /captures/i });

    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-3.jpeg" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });

    expect(within(toolbar).queryByRole("button", { name: "Merge" })).not.toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/Merge needs adjacent captures without gaps/);
    expect(screen.getByText("Merge needs adjacent captures without gaps.")).toBeInTheDocument();
  });
});
