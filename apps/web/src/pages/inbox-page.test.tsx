import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { deleteCaptures, getCaptureCounts, listCaptures, mergeCaptureFrames, requestCaptureFrames, updateCapture } from "@/features/captures/capture-api";
import { LoopingSpeechDriver } from "@/features/speech/looping-speech-driver";
import { getLoopingSpeech, stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { InboxPage } from "./inbox-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, deleteCaptures: vi.fn(), getCaptureCounts: vi.fn(), listCaptures: vi.fn(), mergeCaptureFrames: vi.fn(), requestCaptureFrames: vi.fn(), updateCapture: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

vi.mock("@/features/captures/youtube-moment-player", () => ({
  YouTubeMomentPlayer: ({ soundOn }: { soundOn?: boolean | undefined }) => (
    <div data-testid="youtube-preview" data-sound={soundOn ? "on" : "off"} />
  ),
}));

const mockedList = vi.mocked(listCaptures);
const mockedCounts = vi.mocked(getCaptureCounts);
const mockedDelete = vi.mocked(deleteCaptures);
const mockedMerge = vi.mocked(mergeCaptureFrames);
const mockedRequestFrames = vi.mocked(requestCaptureFrames);
const mockedUpdate = vi.mocked(updateCapture);

function makeCapture(id: string) {
  return {
    id,
    status: "inbox",
    kind: "text",
    textContent: "hello",
    originalFilename: null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    contextText: null,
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
    imageUrl: null,
    captureSessionId: null,
    sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

function makeMomentCapture(id: string) {
  return {
    ...makeCapture(id),
    kind: "moment",
    textContent: null,
    contextText: "Bonjour tout le monde",
    contextSource: "subtitle",
    subtitleStartMs: 12_000,
    subtitleEndMs: 14_000,
    sourceType: "YouTube",
    sourceTitle: "A French film scene",
    sourceUrl: "https://www.youtube.com/watch?v=abcdefghijk&t=12s",
    imageUrl: null,
    frameStatus: null,
  };
}

function makeFrame(id: string, position: number, sessionId: string | null = "session-1") {
  return {
    ...makeCapture(id),
    kind: "image",
    textContent: null,
    mimeType: "image/webp",
    byteSize: 100,
    width: 100,
    height: 50,
    imageUrl: `https://cdn.example/${id}.webp`,
    originalFilename: `${id}.jpeg`,
    captureSessionId: sessionId,
    videoImportId: "import-1",
    videoCuePosition: position,
    frameCount: 1,
  };
}

function setupMocks() {
  mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
  mockedList.mockResolvedValue({ captures: [makeCapture("cap-1")], nextCursor: null } as never);
}

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

function installSpeechMock() {
  const speak = vi.fn();
  const synth = { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, synth };
}

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderInbox(initialEntry: string) {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/inbox", Component: InboxPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><LoopingSpeechDriver /><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("inbox page capture sort", () => {
  test("passes the sort order to the capture list", async () => {
    setupMocks();
    renderInbox("/inbox?sort=oldest");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ status: "inbox", sort: "oldest" })));
    const link = await screen.findByRole("link", { name: /hello/i });
    expect(link.getAttribute("href")).toContain("sort=oldest");
  });

  test("passes the random seed and reshuffles with a new seed", async () => {
    setupMocks();
    const user = userEvent.setup();
    const router = renderInbox("/inbox?sort=random&seed=seed-one");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ sort: "random", seed: "seed-one" })));

    await user.click(screen.getByRole("button", { name: /reshuffle/i }));
    await waitFor(() => expect(router.state.location.search).toContain("sort=random"));
    const seed = new URLSearchParams(router.state.location.search).get("seed");
    expect(seed).toBeTruthy();
    expect(seed).not.toBe("seed-one");
  });

  test("keeps the sort order when switching status tabs", async () => {
    setupMocks();
    const user = userEvent.setup();
    const router = renderInbox("/inbox?sort=newest");
    await screen.findByLabelText("Sort captures");
    await user.click(screen.getByRole("tab", { name: /curated/i }));
    await waitFor(() => expect(router.state.location.search).toContain("status=curated"));
    expect(router.state.location.search).toContain("sort=newest");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ status: "curated", sort: "newest" })));
  });
});

describe("inbox page context search", () => {
  test("debounces rapid input into one filtered request and one URL update", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    setupMocks();
    const router = renderInbox("/inbox");

    const input = screen.getByLabelText("Search text");
    fireEvent.change(input, { target: { value: "f" } });
    fireEvent.change(input, { target: { value: "fa" } });
    fireEvent.change(input, { target: { value: "fan" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });

    expect(router.state.location.search).toBe("?q=fan");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(mockedList).toHaveBeenLastCalledWith(expect.objectContaining({ status: "inbox", query: "fan" }));
    expect(mockedCounts).toHaveBeenLastCalledWith({ query: "fan" });
  });

  test("loads a context search from the URL, filters counts, and clears it", async () => {
    mockedCounts.mockResolvedValue({ total: 0, byStatus: { inbox: 0, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderInbox("/inbox?q=Fancy%20School");

    expect(screen.getByLabelText("Search text")).toHaveValue("Fancy School");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ status: "inbox", query: "Fancy School" })));
    expect(mockedCounts).toHaveBeenCalledWith({ query: "Fancy School" });
    expect(await screen.findByText("No captures match “Fancy School”.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
    expect(await screen.findByText("Nothing waiting here.")).toBeInTheDocument();
  });

  test("keeps the context search and sort when switching status tabs", async () => {
    setupMocks();
    const user = userEvent.setup();
    const router = renderInbox("/inbox?q=chatty&sort=oldest");

    await screen.findByLabelText("Search text");
    await user.click(screen.getByRole("tab", { name: /curated/i }));

    await waitFor(() => expect(router.state.location.search).toContain("status=curated"));
    expect(router.state.location.search).toContain("q=chatty");
    expect(router.state.location.search).toContain("sort=oldest");
    await waitFor(() => expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ status: "curated", sort: "oldest", query: "chatty" })));
  });

  test("keeps the context search in capture links", async () => {
    setupMocks();
    renderInbox("/inbox?q=hello");

    const link = await screen.findByRole("link", { name: /hello/i });
    expect(link.getAttribute("href")).toContain("q=hello");
  });

  test("waits for two characters before searching", async () => {
    setupMocks();
    const user = userEvent.setup();
    const router = renderInbox("/inbox");

    await screen.findByLabelText("Search text");
    await user.type(screen.getByLabelText("Search text"), "q");

    expect(screen.getByText("Type one more character to search.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe("?q=q"));
    expect(mockedList).not.toHaveBeenCalledWith(expect.objectContaining({ query: "q" }));
  });
});

describe("inbox page capture selection", () => {
  test("long-press starts a selection and the bar deletes it after confirmation", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");

    // A hold selects the capture without opening it.
    expect(screen.queryByRole("link", { name: /hello/i })).not.toBeInTheDocument();

    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Permanently delete this capture?")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-1"]));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("returns to the capture filters after deleting a scrolled-away selection", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    const user = userEvent.setup();
    renderInbox("/inbox");

    const anchor = await screen.findByLabelText("Capture filters");
    vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({ top: -900 } as DOMRect);

    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
    expect(anchor).toHaveFocus();
  });

  test("keeps focus on the capture filters without scrolling when they are already visible", async () => {
    setupMocks();
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    const user = userEvent.setup();
    renderInbox("/inbox");

    const anchor = await screen.findByLabelText("Capture filters");
    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(anchor).toHaveFocus());
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  test("counts multiple selected captures in the bar and the dialog", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    const links = await screen.findAllByRole("link", { name: /hello/i });
    fireEvent.pointerDown(links[0]!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    await user.click(within(document.getElementById("capture-cap-2")!).getByRole("button", { name: "Select hello" }));
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/^2 selected/);

    await user.click(within(toolbar).getByRole("button", { name: "Delete 2 selected captures" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Permanently delete 2 captures?")).toBeInTheDocument();
  });

  test("selects every loaded capture and clears them without leaving selection mode", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 2 } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));

    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/^2 selected/);
    expect(within(toolbar).getByRole("button", { name: "Deselect all" })).toBeInTheDocument();

    await user.click(within(toolbar).getByRole("button", { name: "Deselect all" }));
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("Tap captures to select");
    expect(toolbar).toBeInTheDocument();

    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));
    await user.click(within(toolbar).getByRole("button", { name: "Delete 2 selected captures" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Permanently delete 2 captures?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-1", "cap-2"]));
  });

  test("stops the looping reader when the deleted capture owns it", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "A looping line" }], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const { synth } = installSpeechMock();
    const user = userEvent.setup();
    renderInbox("/inbox");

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
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "A looping line" }, makeCapture("cap-2")], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const { synth } = installSpeechMock();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Loop context aloud" }));
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-2"]));
    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "A looping line" });
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  test("keeps the loop reading when the delete fails", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "A looping line" }], nextCursor: null } as never);
    mockedDelete.mockRejectedValue(new Error("Delete failed"));
    installSpeechMock();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Loop context aloud" }));
    await user.click(screen.getByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select A looping line" }));

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-1"]));
    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "A looping line" });
  });

  test("stops the moment preview when the deleted capture owns it", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeMomentCapture("cap-moment")], nextCursor: null } as never);
    mockedDelete.mockResolvedValue({ deletedCount: 1 } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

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

  test("keeps the moment preview when the delete fails", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeMomentCapture("cap-moment")], nextCursor: null } as never);
    mockedDelete.mockRejectedValue(new Error("Delete failed"));
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select Bonjour tout le monde" }));
    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-moment"]')).not.toBeNull());

    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Delete 1 selected capture" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(["cap-moment"]));
    expect(document.querySelector('[data-preview-for="cap-moment"]')).not.toBeNull();
  });

  test("Select all never starts a moment video", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeMomentCapture("cap-moment")], nextCursor: null } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all" }));

    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/^1 selected/);
    expect(document.querySelector("[data-preview-for]")).toBeNull();
  });

  test("leaves selection mode when the page outside a capture image is tapped", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderInbox("/inbox");

    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    await user.click(screen.getByRole("heading", { level: 2, name: "hello" }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("does not leave selection mode when a hold release lands on the caption", async () => {
    setupMocks();
    renderInbox("/inbox");

    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    // The click that tails the long press must be swallowed, not treated as a
    // dismissal tap on the caption.
    fireEvent.click(screen.getByRole("heading", { level: 2, name: "hello" }), { detail: 1 });
    expect(toolbar).toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");
  });

  test("queues only the selected moments from the selection bar", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({
      captures: [makeCapture("cap-text"), makeMomentCapture("cap-moment")],
      nextCursor: null,
    } as never);
    mockedRequestFrames.mockResolvedValue({ requestedCount: 1, skippedCount: 0 } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select Bonjour tout le monde" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Generate stills" }));

    await waitFor(() => expect(mockedRequestFrames).toHaveBeenCalledWith(["cap-moment"]));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
  });

  test("hides the frame action when the selection has no moments", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });

    expect(within(toolbar).queryByRole("button", { name: "Generate stills" })).not.toBeInTheDocument();
  });

  test("moves one selected capture to In progress, clears the selection, and focuses the filters", async () => {
    setupMocks();
    mockedUpdate.mockResolvedValue({ capture: { ...makeCapture("cap-1"), status: "in_progress" } } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    const anchor = await screen.findByLabelText("Capture filters");
    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "In progress" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("cap-1", { status: "in_progress" }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Capture selection" })).not.toBeInTheDocument());
    expect(anchor).toHaveFocus();
    expect(toast.success).toHaveBeenCalledWith("Capture moved to in progress.");
  });

  test("offers In progress for one selected capture in any non-in-progress status", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 0, in_progress: 0, curated: 0, archived: 1 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), status: "archived" }], nextCursor: null } as never);
    const user = userEvent.setup();
    renderInbox("/inbox?status=archived");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    expect(within(toolbar).getByRole("button", { name: "In progress" })).toBeInTheDocument();
  });

  test("hides In progress with no selection, several captures, or one already in progress", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    const emptyToolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    expect(within(emptyToolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
    await user.click(within(emptyToolbar).getByRole("button", { name: "Cancel selection" }));
    cleanup();

    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    renderInbox("/inbox");
    await user.click(await screen.findByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));
    expect(within(toolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
    cleanup();

    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 0, in_progress: 1, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), status: "in_progress" }], nextCursor: null } as never);
    renderInbox("/inbox?status=in_progress");
    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const progressToolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    expect(within(progressToolbar).queryByRole("button", { name: "In progress" })).not.toBeInTheDocument();
  });

  test("keeps the selection when moving a capture to In progress fails", async () => {
    setupMocks();
    mockedUpdate.mockRejectedValue(new Error("Could not update capture."));
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "In progress" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not update capture."));
    expect(screen.getByRole("toolbar", { name: "Capture selection" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");
    expect(within(toolbar).getByRole("button", { name: "In progress" })).toBeEnabled();
  });

  test("keeps selection mode when the selection bar itself is tapped", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderInbox("/inbox");

    const link = await screen.findByRole("link", { name: /hello/i });
    fireEvent.pointerDown(link, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    await user.click(within(toolbar).getByRole("status"));
    expect(screen.getByRole("toolbar", { name: "Capture selection" })).toBeInTheDocument();
  });

  test("keeps selection mode when a selected capture starts its loop", async () => {
    mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [{ ...makeCapture("cap-1"), contextText: "hello" }], nextCursor: null } as never);
    const { speak } = installSpeechMock();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select hello" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });

    expect(speak).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
    expect(toolbar).toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("1 selected");
  });

  test("entering selection mode and selecting every capture stays silent", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({
      captures: [{ ...makeCapture("cap-1"), contextText: "First looping line" }, { ...makeCapture("cap-2"), contextText: "Second looping line" }],
      nextCursor: null,
    } as never);
    const { speak } = installSpeechMock();
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });
    await user.click(within(toolbar).getByRole("button", { name: "Select all 2" }));

    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/^2 selected/);
    expect(speak).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Stop looping context" })).not.toBeInTheDocument();
  });

  test("merges adjacent frames from one Session and the earliest cue wins", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeFrame("cap-2", 1), makeFrame("cap-1", 0)], nextCursor: null } as never);
    mockedMerge.mockResolvedValue({ capture: makeFrame("cap-1", 0), movedEncounterCount: 0 } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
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

  test("hides Merge and explains why a cross-Session selection cannot merge", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({
      captures: [makeFrame("cap-1", 0, "session-1"), makeFrame("cap-2", 1, "session-2")],
      nextCursor: null,
    } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    await user.click(await screen.findByRole("button", { name: "Select" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-1.jpeg" }));
    await user.click(await screen.findByRole("button", { name: "Select cap-2.jpeg" }));
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" });

    expect(within(toolbar).queryByRole("button", { name: "Merge" })).not.toBeInTheDocument();
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName(/Merge only works within one Session/);
    expect(screen.getByText("Merge only works within one Session.")).toBeInTheDocument();
    expect(mockedMerge).not.toHaveBeenCalled();
  });
});
