import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { transferableAbortController } from "node:util";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useNavigate } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ChromeVisibilityProvider } from "@/components/shell/chrome-visibility";
import { clearCaptureContent, deleteCapture, extractCaptureText, getCapture, getSubtitleContext, listCaptures, listSessionCaptures, mergeCaptureFrames, replaceCaptureImage, setCaptureSession, updateCapture } from "@/features/captures/capture-api";
import { CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY, CAPTURE_ACTION_RAIL_STORAGE_KEY } from "@/features/captures/capture-action-rail-dock";
import { CAPTURE_MEDIA_VIEW_STORAGE_KEY } from "@/features/captures/capture-media-view";
import { getSession, listSessions } from "@/features/sessions/session-api";
import { getLoopingSpeech, startLoopingSpeech, stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { ApiError } from "@/lib/api-client";
import { CapturePage } from "./capture-page";
import type { Capture, CaptureSession } from "@/types/api";

vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: vi.fn() };
});

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, clearCaptureContent: vi.fn(), deleteCapture: vi.fn(), getCapture: vi.fn(), getSubtitleContext: vi.fn(), listCaptures: vi.fn(), listSessionCaptures: vi.fn(), mergeCaptureFrames: vi.fn(), replaceCaptureImage: vi.fn(), updateCapture: vi.fn(), extractCaptureText: vi.fn(), setCaptureSession: vi.fn() };
});

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, getSession: vi.fn(), listSessions: vi.fn(async () => ({ sessions: [], nextCursor: null })) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedNavigateHook = vi.mocked(useNavigate);
const mockedClearContent = vi.mocked(clearCaptureContent);
const mockedDelete = vi.mocked(deleteCapture);
const mockedGet = vi.mocked(getCapture);
const mockedReplaceImage = vi.mocked(replaceCaptureImage);
const mockedSubtitleContext = vi.mocked(getSubtitleContext);
const mockedMerge = vi.mocked(mergeCaptureFrames);
const mockedUpdate = vi.mocked(updateCapture);
const mockedSessionList = vi.mocked(listSessionCaptures);
const mockedInboxList = vi.mocked(listCaptures);
const mockedGetSession = vi.mocked(getSession);
const mockedListSessions = vi.mocked(listSessions);
const mockedSetSession = vi.mocked(setCaptureSession);
const mockedExtract = vi.mocked(extractCaptureText);

const testSession: CaptureSession = {
  id: "session-1",
  name: "Test Session",
  sourceType: "Series",
  sourceTitle: "Test Show",
  sourceDetail: "S01E01",
  sourceUrl: null,
  encounteredAt: null,
  pinnedAt: null,
  createdAt: "2026-09-19T12:00:00.000Z",
  updatedAt: "2026-09-19T12:00:00.000Z",
};

const otherSession: CaptureSession = {
  ...testSession,
  id: "session-2",
  name: "Atomic Habits",
  sourceTitle: "Atomic Habits",
  sourceDetail: null,
};

function makeCapture(id: string, status: Capture["status"] = "inbox"): Capture {
  return {
    id,
    status,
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
    encounters: [],
    captureSessionId: "session-1",
    sessionName: null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

const inbox1 = makeCapture("cap-inbox-1", "inbox");
const inbox2 = makeCapture("cap-inbox-2", "inbox");
const inbox3 = makeCapture("cap-inbox-3", "inbox");
const inbox4 = makeCapture("cap-inbox-4", "inbox");
const inbox5 = makeCapture("cap-inbox-5", "inbox");
const curated1 = makeCapture("cap-curated-1", "curated");
const curated2 = makeCapture("cap-curated-2", "curated");

beforeEach(() => {
  mockedGetSession.mockResolvedValue({ session: testSession } as never);
  mockedListSessions.mockResolvedValue({ sessions: [], nextCursor: null } as never);
});

function setupMocks() {
  const mockNavigate = vi.fn();
  mockedNavigateHook.mockReturnValue(mockNavigate as never);
  mockedDelete.mockResolvedValue(undefined);
  mockedInboxList.mockResolvedValue({ captures: [], nextCursor: null } as never);
  mockedExtract.mockResolvedValue({ text: "Isn't that swell?", psm: 7, confidence: 96, weakWords: 0 });
  mockedSubtitleContext.mockResolvedValue({ source: "video", current: { id: "cue-current", position: 0, startMs: 0, endMs: 1_000, text: "", kind: "image" }, previous: [], next: [] } as never);
  mockedGet.mockImplementation(async (id: string) => {
    const found = [inbox1, inbox2, inbox3].find(item => item.id === id) ?? inbox2;
    return { capture: found } as never;
  });
  mockedSessionList.mockImplementation(async (input: { sessionId: string; status?: string; cursor?: string }) => {
    if (input.status !== "inbox") {
      return { captures: [curated1, curated2], nextCursor: null } as never;
    }
    if (input.cursor === "cursor-2") {
      return { captures: [inbox3], nextCursor: null } as never;
    }
    return { captures: [inbox1, inbox2], nextCursor: "cursor-2" } as never;
  });
  return mockNavigate;
}

const ORIGINAL_INNER_WIDTH = window.innerWidth;
const ORIGINAL_INNER_HEIGHT = window.innerHeight;

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: ORIGINAL_INNER_WIDTH });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: ORIGINAL_INNER_HEIGHT });
  window.localStorage.clear();
});

function CapturePageWithChrome() {
  return <ChromeVisibilityProvider enabled><CapturePage /></ChromeVisibilityProvider>;
}

function renderCapture(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/captures/:captureId", Component: CapturePageWithChrome }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

function renderCaptureWithClient(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/captures/:captureId", Component: CapturePageWithChrome }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return { router, queryClient };
}

/**
 * CapturePage's navigate hook is mocked in this suite, so this helper wires it
 * back to the memory router when a test needs the route itself to change.
 */
function renderCaptureWithRouting(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/captures/:captureId", Component: CapturePageWithChrome }], { initialEntries: [initialEntry] });
  const mockNavigate = vi.fn((to: unknown, options?: unknown) => {
    void router.navigate(to as never, options as never);
  });
  mockedNavigateHook.mockReturnValue(mockNavigate as never);
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return { router, queryClient, mockNavigate };
}

async function openCaptureDetails(user = userEvent.setup()) {
  await screen.findByRole("heading", { name: "What happened here?" });
  let trigger = screen.queryByRole("button", { name: /^(edit|add) details$/i });
  if (!trigger) {
    // On phones the rail starts folded behind its Actions tab.
    await user.click(screen.getByRole("button", { name: "Capture actions" }));
    trigger = await screen.findByRole("button", { name: /^(edit|add) details$/i });
  }
  await user.click(trigger);
  return screen.findByRole("dialog", { name: "Curation details" });
}

async function closeCaptureDetails(user = userEvent.setup()) {
  await user.click(screen.getByRole("button", { name: "Close details" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument());
}

describe("capture page session navigation", () => {
  test("uses the originating session status even when the capture is absent from the unfiltered first page", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    expect(mockedSessionList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "inbox" }));
    expect(mockedSessionList).not.toHaveBeenCalledWith(expect.objectContaining({ status: "all" }));

    expect(screen.getByLabelText("Previous capture")).toBeInTheDocument();
    expect(screen.getByLabelText("Next capture")).toBeInTheDocument();
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Previous capture")).not.toBeDisabled();
    expect(screen.getByLabelText("Next capture")).not.toBeDisabled();
  });

  test("crosses a cursor boundary without losing the session filter", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByLabelText("Next capture"));

    await waitFor(() => {
      expect(mockedSessionList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "inbox", cursor: "cursor-2" }));
    });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } });
    });
  });

  test("keyboard navigation follows the same filtered sequence", async () => {
    const mockNavigate = setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Previous capture");
    fireEvent.keyDown(window, { key: "ArrowLeft" });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-1?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } });
    });
  });

  test("fallback back navigation returns to the same session tab", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByText("Back");
    await user.click(screen.getByRole("button", { name: "Back" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1?status=inbox");
    });
  });

  test("keeps the sort order in session navigation and back links", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox&sort=oldest");

    await screen.findByLabelText("Next capture");
    expect(mockedSessionList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "inbox", sort: "oldest" }));

    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox&sort=oldest", { state: { captureQueueStep: true } });
    });

    await user.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1?status=inbox&sort=oldest");
    });
  });

  test("keeps the context search in session navigation and back links", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox&q=Fancy%20School");

    await screen.findByLabelText("Next capture");
    expect(mockedSessionList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "inbox", query: "Fancy School" }));

    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox&q=Fancy%20School", { state: { captureQueueStep: true } });
    });

    await user.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1?status=inbox&q=Fancy+School");
    });
  });

  test("keeps the context search in inbox navigation and back links", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox&q=chatty");

    await screen.findByLabelText("Next capture");
    expect(mockedInboxList).toHaveBeenCalledWith(expect.objectContaining({ status: "inbox", query: "chatty" }));

    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox&q=chatty", { state: { captureQueueStep: true } });
    });

    await user.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/inbox?q=chatty");
    });
  });

  test("keeps origin navigation after the open capture moves out of its filter", async () => {
    const mockNavigate = vi.fn();
    mockedNavigateHook.mockReturnValue(mockNavigate as never);
    mockedSessionList.mockResolvedValue({ captures: [], nextCursor: null } as never);

    let moved = false;
    mockedGet.mockImplementation(async (id: string) => {
      if (id === "cap-inbox-2") return { capture: { ...inbox2, status: moved ? "in_progress" as const : "inbox" as const } } as never;
      const found = [inbox1, inbox2, inbox3].find(item => item.id === id) ?? inbox2;
      return { capture: found } as never;
    });
    mockedInboxList.mockImplementation(async (input: { status?: string; cursor?: string }) => {
      if (moved) return { captures: [inbox1, inbox3], nextCursor: null } as never;
      if (input.cursor === "cursor-2") return { captures: [inbox3], nextCursor: null } as never;
      return { captures: [inbox1, inbox2], nextCursor: "cursor-2" } as never;
    });

    const { queryClient } = renderCaptureWithClient("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await screen.findByLabelText("Next capture");
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    moved = true;
    await queryClient.invalidateQueries({ queryKey: ["captures"] });
    await queryClient.invalidateQueries({ queryKey: ["capture", "cap-inbox-2"] });

    await screen.findByText("2 / 3");
    expect(screen.getByLabelText("Previous capture")).toBeInTheDocument();
    expect(screen.getByLabelText("Next capture")).toBeInTheDocument();
    expect(screen.getByLabelText("Previous capture")).not.toBeDisabled();
    expect(screen.getByLabelText("Next capture")).not.toBeDisabled();

    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox", { state: { captureQueueStep: true } });
    });
  });

  test("opens and closes the fullscreen screenshot viewer", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const enlarge = await screen.findByRole("button", { name: "Enlarge screenshot" });

    await user.click(enlarge);
    const viewer = screen.getByRole("dialog", { name: "Image detail viewer" });
    expect(viewer.parentElement).toBe(document.body);
    expect(screen.getByAltText("Screenshot enlarged")).toHaveAttribute("src", "https://cdn.example/cap-inbox-2-display.webp");

    await user.click(screen.getByRole("button", { name: "Close image viewer" }));
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
  });

  test("lets the viewer own arrow-key navigation while open", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } });
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();

    mockNavigate.mockClear();
    await user.click(screen.getByRole("button", { name: "Close image viewer" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } });
    });
  });

  test("suspends arrow-key navigation while a form sheet is open", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByRole("button", { name: /add term/i }));
    expect(await screen.findByRole("dialog", { name: "Link a term" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(mockNavigate).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Link a term" })).not.toBeInTheDocument());

    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } });
    });
  });

  test("suspends arrow-key navigation while a confirmation dialog is open", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(mockNavigate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  test("moves focus into the viewer and restores it on close", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const enlarge = await screen.findByRole("button", { name: "Enlarge screenshot" });
    await user.click(enlarge);

    const closeButton = screen.getByRole("button", { name: "Close image viewer" });
    await waitFor(() => expect(document.activeElement).toBe(closeButton));

    await user.click(closeButton);
    await waitFor(() => expect(document.activeElement).toBe(enlarge));
  });

  test("zooms in and out with the visible controls and keyboard", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toHaveAttribute("data-media-viewer");
    expect(screen.getByText("100%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("150%")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "+" });
    expect(screen.getByText("200%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("150%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.getByText("100%")).toBeInTheDocument();

    const viewer = screen.getByRole("dialog", { name: "Image detail viewer" });
    expect(viewer).toHaveAttribute("open");
    fireEvent(viewer, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
  });

  test("keeps the viewer open for image clicks and zooms on double click", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    const image = screen.getByAltText("Screenshot enlarged");

    fireEvent.click(image);
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();

    fireEvent.click(image);
    expect(screen.getByText("200%")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
  });

  test("opens portrait PDF pages in the text reader and fit-width viewer", async () => {
    const mockNavigate = setupMocks();
    const pdfPage = {
      ...makeCapture("cap-pdf-page"),
      width: 1200,
      height: 1600,
      pdfPageNumber: 1,
      pdfPageCount: 4,
      pdfDocumentName: "Book",
      pdfPageText: "A page worth reading slowly.",
      pdfTextSpans: [],
      encounters: [],
    } as Capture;
    mockedGet.mockResolvedValue({ capture: pdfPage } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-pdf-page");

    expect(await screen.findByTestId("pdf-text-reader")).toHaveTextContent("A page worth reading slowly.");
    expect(screen.getByRole("radio", { name: "Text" })).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("radio", { name: "Page" }));
    await user.click(screen.getByRole("button", { name: "Enlarge screenshot" }));

    expect(screen.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Fit page" }));
    expect(screen.getByRole("button", { name: "Fit page" })).toHaveAttribute("aria-pressed", "true");
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("closes the viewer when the backdrop is clicked", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    fireEvent.click(screen.getByRole("group", { name: /image zoom area/i }));

    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
  });

  test("returns focus to the opener even when the tap did not focus it", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const enlarge = await screen.findByRole("button", { name: "Enlarge screenshot" });
    fireEvent.click(enlarge);
    expect(document.activeElement).not.toBe(enlarge);

    await user.click(screen.getByRole("button", { name: "Close image viewer" }));
    await waitFor(() => expect(document.activeElement).toBe(enlarge));
  });

  test("hides viewer navigation when only one image exists in the list", async () => {
    setupMocks();
    const textRow = (id: string): Capture => ({
      ...makeCapture(id),
      kind: "text",
      textContent: "A line worth keeping.",
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    });
    mockedInboxList.mockResolvedValue({ captures: [textRow("cap-text-a"), inbox2, textRow("cap-text-b")], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous image" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next image" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-viewer-position]")).toBeNull();
  });

  test("steps through merged frames before moving captures, resetting zoom and following the route", async () => {
    setupMocks();
    const merged: Capture = {
      ...makeCapture("cap-merged"),
      frameCount: 3,
      frames: [
        { id: "viewer-frame-1", isPrimary: false, sourceCaptureId: "cap-merged", imageUrl: "https://cdn.example/frame-1.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: null, subtitleEndMs: null, contextText: null, sourceUrl: null },
        { id: "viewer-frame-2", isPrimary: true, sourceCaptureId: "cap-merged", imageUrl: "https://cdn.example/frame-2.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: null, subtitleEndMs: null, contextText: null, sourceUrl: null },
        { id: "viewer-frame-3", isPrimary: false, sourceCaptureId: "cap-merged", imageUrl: "https://cdn.example/frame-3.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: null, subtitleEndMs: null, contextText: null, sourceUrl: null },
      ],
    };
    mockedInboxList.mockResolvedValue({ captures: [merged, inbox3], nextCursor: null } as never);
    mockedGet.mockImplementation(async (id: string) => ({
      capture: id === merged.id ? merged : id === inbox3.id ? inbox3 : inbox2,
    }) as never);
    const user = userEvent.setup();
    const { router } = renderCaptureWithRouting(`/captures/${merged.id}?from=inbox&status=inbox`);

    await user.click(await screen.findByRole("button", { name: "Enlarge frame 2" }));
    expect(await screen.findByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(screen.getByAltText("Frame 2 enlarged")).toHaveAttribute("src", "https://cdn.example/frame-2.webp");
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("1 / 2 · Frame 2 / 3");

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("150%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next image" }));
    await waitFor(() => expect(screen.getByAltText("Frame 3 enlarged")).toHaveAttribute("src", "https://cdn.example/frame-3.webp"));
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/captures/${merged.id}`);
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("1 / 2 · Frame 3 / 3");

    await user.click(screen.getByRole("button", { name: "Next image" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/captures/${inbox3.id}`));
    await waitFor(() => expect(screen.getByAltText("Screenshot enlarged")).toHaveAttribute("src", "https://cdn.example/cap-inbox-3-display.webp"));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("2 / 2");

    await user.click(screen.getByRole("button", { name: "Previous image" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/captures/${merged.id}`));
    await waitFor(() => expect(screen.getByAltText("Frame 3 enlarged")).toHaveAttribute("src", "https://cdn.example/frame-3.webp"));
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("1 / 2 · Frame 3 / 3");
  });

  test("maps image-less merged frames correctly on the stage and in the viewer", async () => {
    setupMocks();
    const merged: Capture = {
      ...makeCapture("cap-merged-mixed"),
      frameCount: 3,
      frames: [
        { id: "viewer-cue-only", isPrimary: false, sourceCaptureId: "cap-merged-mixed", imageUrl: null, mimeType: null, width: null, height: null, subtitleStartMs: 0, subtitleEndMs: 900, contextText: "Cue only", sourceUrl: null },
        { id: "viewer-still-a", isPrimary: true, sourceCaptureId: "cap-merged-mixed", imageUrl: "https://cdn.example/still-a.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: null, subtitleEndMs: null, contextText: null, sourceUrl: null },
        { id: "viewer-still-b", isPrimary: false, sourceCaptureId: "cap-merged-mixed", imageUrl: "https://cdn.example/still-b.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: null, subtitleEndMs: null, contextText: null, sourceUrl: null },
      ],
    };
    mockedGet.mockResolvedValue({ capture: merged } as never);
    const user = userEvent.setup();
    renderCapture(`/captures/${merged.id}`);

    expect(await screen.findByAltText("Frame 1 of 2 being curated")).toHaveAttribute("src", "https://cdn.example/still-a.webp");
    expect(screen.getByText("1 / 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show frame 2" }));
    expect(screen.getByAltText("Frame 2 of 2 being curated")).toHaveAttribute("src", "https://cdn.example/still-b.webp");
    await user.click(screen.getByRole("button", { name: "Enlarge frame 2" }));
    expect(screen.getByAltText("Frame 2 enlarged")).toHaveAttribute("src", "https://cdn.example/still-b.webp");
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("Frame 2 / 2");

    await user.click(screen.getByRole("button", { name: "Previous image" }));
    expect(screen.getByAltText("Frame 1 enlarged")).toHaveAttribute("src", "https://cdn.example/still-a.webp");
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("Frame 1 / 2");

    await user.click(screen.getByRole("button", { name: "Close image viewer" }));
    expect(screen.getByAltText("Frame 1 of 2 being curated")).toHaveAttribute("src", "https://cdn.example/still-a.webp");
  });

  test("skips captures without a viewable image in both directions", async () => {
    setupMocks();
    const text: Capture = {
      ...makeCapture("cap-text-row"),
      kind: "text",
      textContent: "A line worth keeping.",
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
    const moment: Capture = {
      ...makeCapture("cap-moment-row"),
      kind: "moment",
      textContent: null,
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
    const emptyImage: Capture = { ...inbox4, id: "cap-empty-row", imageUrl: null };
    mockedInboxList.mockResolvedValue({ captures: [inbox1, text, moment, emptyImage, inbox3], nextCursor: null } as never);
    mockedGet.mockImplementation(async (id: string) => ({
      capture: id === inbox1.id ? inbox1 : id === inbox3.id ? inbox3 : inbox2,
    }) as never);
    const user = userEvent.setup();
    const { router } = renderCaptureWithRouting("/captures/cap-inbox-1?from=inbox&status=inbox");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("1 / 5");

    await user.click(screen.getByRole("button", { name: "Next image" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-3"));
    await waitFor(() => expect(screen.getByAltText("Screenshot enlarged")).toHaveAttribute("src", "https://cdn.example/cap-inbox-3-display.webp"));
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("5 / 5");

    await user.click(screen.getByRole("button", { name: "Previous image" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-1"));
    await waitFor(() => expect(screen.getByAltText("Screenshot enlarged")).toHaveAttribute("src", "https://cdn.example/cap-inbox-1-display.webp"));
    expect(document.querySelector("[data-viewer-position]")).toHaveTextContent("1 / 5");
  });

  test("moves with viewer arrow keys and touch swipes, but not while zoomed", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    const area = screen.getByRole("group", { name: /image zoom area/i });

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-1?from=inbox&status=inbox", { state: { captureQueueStep: true } }));

    mockNavigate.mockClear();
    fireEvent.touchStart(area, { touches: [{ clientX: 300, clientY: 80 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 84 }] });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox", { state: { captureQueueStep: true } }));

    mockNavigate.mockClear();
    fireEvent.touchStart(area, { touches: [{ clientX: 200, clientY: 80 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 210, clientY: 200 }] });
    expect(mockNavigate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("loads the next list page before viewer navigation crosses the boundary", async () => {
    const mockNavigate = setupMocks();
    let resolveNextPage!: (value: unknown) => void;
    const nextPage = new Promise(resolve => { resolveNextPage = resolve; });
    mockedInboxList.mockImplementation((input: { cursor?: string }) => {
      if (input.cursor === "cursor-2") return nextPage as never;
      return Promise.resolve({ captures: [inbox1, inbox2, inbox3, inbox4], nextCursor: "cursor-2" }) as never;
    });
    mockedGet.mockImplementation(async (id: string) => ({
      capture: [inbox1, inbox2, inbox3, inbox4, inbox5].find(item => item.id === id) ?? inbox2,
    }) as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-4?from=inbox&status=inbox");

    await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
    await waitFor(() => expect(mockedInboxList).toHaveBeenCalledWith(expect.objectContaining({ cursor: "cursor-2" })));

    await user.click(screen.getByRole("button", { name: "Next image" }));
    expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();

    await act(async () => { resolveNextPage({ captures: [inbox5], nextCursor: null }); });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-5?from=inbox&status=inbox", { state: { captureQueueStep: true } }));
  });

  test("closes the viewer before showing unsaved-changes confirmation when navigating away", async () => {
    setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3], nextCursor: null } as never);
    const user = userEvent.setup();
    const { router } = renderCaptureWithRouting("/captures/cap-inbox-2?from=inbox&status=inbox");

    const details = await openCaptureDetails(user);
    const translation = await within(details).findByPlaceholderText("Your translation, in your own words");
    await user.type(translation, "Rahasia.");
    await closeCaptureDetails(user);
    expect(await screen.findByText("Draft has unsaved changes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Enlarge screenshot" }));
    await user.click(screen.getByRole("button", { name: "Next image" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument());
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText("Leave with unsaved changes?")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/captures/cap-inbox-2");

    await user.click(within(confirm).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe("/captures/cap-inbox-2");

    await user.click(screen.getByRole("button", { name: "Enlarge screenshot" }));
    await user.click(screen.getByRole("button", { name: "Next image" }));
    const confirmAgain = await screen.findByRole("alertdialog");
    await user.click(within(confirmAgain).getByRole("button", { name: "Discard and leave" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-3"));
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
  });

  test("copies an AI analysis prompt with source and context", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
        personalNote: "Check the dictionary for robe.",
        sourceType: "Series",
        sourceTitle: "Shameless",
        sourceDetail: "S01E02",
      },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    const copyButton = await screen.findByRole("button", { name: /^copy ai prompt$/i });
    await user.click(copyButton);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Choose words for section 2")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^next$/i }));
    expect(within(dialog).getByText("Use the screenshot?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("Explain the result in Indonesian");
    expect(copied).toContain("Return only the following four sections");
    expect(copied).toContain("1. Terjemahan Bahasa Indonesia");
    expect(copied).toContain("2. Bedah Kosakata dan Frasa Penting");
    expect(copied).toContain("3. Tingkat Keyakinan dan Verifikasi Kamus");
    expect(copied).toContain("4. Catatan Konteks");
    expect(copied).toContain("**Sinonim:**");
    expect(copied).toContain("**Antonim:**");
    expect(copied).toContain("Towel and robe upstairs. Go.");
    expect(copied).toContain("Shameless");
    expect(copied).toContain("Analyze the English dialogue or text in the attached screenshot.");
    expect(await screen.findByRole("button", { name: /copied/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Analysis prompt copied. Attach the screenshot in your AI chat.", { id: "capture-copy" });
    });
  });

  test("returns focus to the prompt button after closing the vocabulary picker", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    const copyButton = await screen.findByRole("button", { name: /^copy ai prompt$/i });
    await user.click(copyButton);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveClass("h-dvh");
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(copyButton).toHaveFocus());
  });

  test("copies a resized screenshot to the clipboard before the prompt", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    const writeText = stubClipboard();
    const write = vi.spyOn(navigator.clipboard, "write").mockResolvedValue(undefined);
    class FakeClipboardItem {
      static supports() {
        return true;
      }

      constructor(readonly data: Record<string, unknown>) {}
    }
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["image-bytes"], { type: "image/webp" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1920, height: 1080, close: vi.fn() }));
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["png"], { type: "image/png" })));
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^next$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));

    expect(await screen.findByRole("heading", { name: "Screenshot copied" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/captures/cap-inbox-2/image", { credentials: "include" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    const items = write.mock.calls[0]?.[0] as unknown as Array<{ data: Record<string, unknown> }>;
    expect(items[0]?.data["image/png"]).toBeInstanceOf(Promise);

    await user.click(within(dialog).getByRole("button", { name: /^copy prompt$/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Analysis prompt copied. Paste it after the screenshot in your AI chat.", { id: "capture-copy" });
  });

  test("copies an AI prompt limited to the words chosen for section 2", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("option", { name: "towel" }));
    await user.type(within(dialog).getByLabelText("Words or phrases"), "set aside{Enter}");
    await user.click(within(dialog).getByRole("button", { name: /^next \(2\)$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("Only break down these items selected by the user for section 2:");
    expect(copied).toContain("     - towel");
    expect(copied).toContain("     - set aside");
    expect(copied).not.toContain("Break down important words, phrases, phrasal verbs, idioms, and");
  });

  test("copies the default prompt when the user skips the section 2 picker", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("option", { name: "towel" }));
    await user.click(within(dialog).getByRole("button", { name: /skip/i }));
    expect(within(dialog).getByText("Use the screenshot?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("Break down important words, phrases, phrasal verbs, idioms, and");
    expect(copied).not.toContain("Only break down these items selected by the user");
  });

  test("copies a text-only image prompt without the screenshot instruction", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^next$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^text only/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("No screenshot is attached");
    expect(copied).toContain("Saved text:\nTowel and robe upstairs. Go.");
    expect(copied).not.toContain("attached screenshot");
    expect(copied).not.toContain("Read the visible English text in the screenshot");
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Analysis prompt copied. The saved text is included; no screenshot needed.", { id: "capture-copy" });
    });
  });

  test("disables text only when the image capture has no saved text", async () => {
    setupMocks();
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^next$/i }));

    expect(within(dialog).getByRole("button", { name: /^text only/i })).toBeDisabled();
    expect(within(dialog).getByText(/Text only needs saved Context text/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("Analyze the English dialogue or text in the attached screenshot.");
  });

  test("offers text only from an OCR suggestion when Context is empty", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...inbox2, contextText: null, ocrStatus: "suggested", ocrText: "Isn't that swell?" },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Isn't that swell?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^next$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^text only/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("OCR suggestion (unverified; treat it as a tentative transcription):");
    expect(copied).toContain("Isn't that swell?");
    expect(copied).not.toContain("attached screenshot");
  });

  test("keeps chosen words across closing, skipping, copying, and reopening the picker", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...inbox2, contextText: "Towel and robe upstairs. Go." },
    } as never);
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    const openPicker = async () => {
      await user.click(await screen.findByRole("button", { name: /^(copy ai prompt|copied)$/i }));
      return screen.findByRole("dialog");
    };

    let dialog = await openPicker();
    await user.click(within(dialog).getByRole("option", { name: "towel" }));
    expect(within(dialog).getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openPicker();
    expect(within(dialog).getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Words or phrases"));
    expect(within(dialog).queryByRole("option", { name: "towel" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("option", { name: "robe" }));
    await user.keyboard("{Escape}");
    expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openPicker();
    expect(within(dialog).getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Remove robe" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /skip/i }));
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openPicker();
    expect(within(dialog).getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Remove robe" })).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Words or phrases"));
    expect(within(dialog).queryByRole("option", { name: "towel" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^next \(2\)$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^with attached screenshot/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    dialog = await openPicker();
    expect(within(dialog).getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Remove robe" })).toBeInTheDocument();
  });

  test("restores a capture selection when returning through the queue, but not after a reload", async () => {
    setupMocks();
    const queue: Capture[] = [
      { ...inbox1, contextText: "Garden lantern first." },
      { ...inbox2, contextText: "Garden lantern second." },
      { ...inbox3, contextText: "Garden lantern third." },
    ];
    mockedInboxList.mockResolvedValue({ captures: queue, nextCursor: null } as never);
    mockedGet.mockImplementation(async (id: string) => ({
      capture: queue.find(item => item.id === id) ?? inbox2,
    }) as never);
    const user = userEvent.setup();
    const { router } = renderCaptureWithRouting("/captures/cap-inbox-1?from=inbox&status=inbox");

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("option", { name: "garden" }));
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-2"));
    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Garden lantern second.");
    expect(within(dialog).queryByRole("button", { name: "Remove garden" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("option", { name: "second" }));
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByLabelText("Previous capture"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-1"));
    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText((_, element) => element?.tagName === "P" && element.textContent === "Garden lantern first.")).toBeInTheDocument());
    expect(within(dialog).getByText("Garden", { selector: "mark" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Remove garden" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Remove second" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    cleanup();
    renderCaptureWithRouting("/captures/cap-inbox-1?from=inbox&status=inbox");
    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Garden lantern first.");
    expect(within(dialog).queryByRole("button", { name: "Remove garden" })).not.toBeInTheDocument();
  });

  test.each([
    ["image", { ...inbox2, id: "cap-kind-image", contextText: "Towel and robe upstairs." }, "Towel and robe upstairs.", "towel"],
    ["PDF", { ...inbox2, id: "cap-kind-pdf", contextText: null, pdfPageText: "A page worth reading slowly." }, "A page worth reading slowly.", "reading"],
    ["text", { ...inbox2, id: "cap-kind-text", kind: "text", textContent: "Towel and robe upstairs.", contextText: null, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null }, "Towel and robe upstairs.", "towel"],
    ["moment", { ...inbox2, id: "cap-kind-moment", kind: "moment", textContent: null, contextText: "Towel and robe upstairs.", mimeType: null, byteSize: null, width: null, height: null, imageUrl: null, subtitleStartMs: 0, subtitleEndMs: 1_000 }, "Towel and robe upstairs.", "towel"],
  ] as Array<[string, Capture, string, string]>)("offers source suggestions for %s captures through the shared picker", async (_kind, capture, sourceText, suggestion) => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture } as never);
    renderCapture(`/captures/${capture.id}?from=inbox&status=inbox`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^copy ai prompt$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Choose words for section 2" });
    expect(within(dialog).getByText(sourceText)).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: suggestion })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("option", { name: suggestion }));
    expect(within(dialog).getByRole("button", { name: `Remove ${suggestion}` })).toBeInTheDocument();
  });

  async function copyOcrPromptFromDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: /copy ai prompt \+ ocr/i }));
    await user.click(await screen.findByRole("button", { name: /^extract text$/i }));
    expect(await screen.findByLabelText("Extracted subtitle text")).toHaveValue("Isn't that swell?");
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^copy ai prompt$/i }));
  }

  function stubClipboard(writeText = vi.fn().mockResolvedValue(undefined)) {
    // user-event owns navigator.clipboard. Create its stub first when this is
    // the first test in the file, then spy on the write it records.
    if (!navigator.clipboard) userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(writeText);
    return writeText;
  }

  function stubAutoSave(contextText: string) {
    mockedUpdate.mockResolvedValue({
      capture: { ...inbox2, status: "in_progress", contextText },
    } as never);
  }

  test("copies an AI prompt with the OCR subtitle text, appends it to Context, and saves it", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "Towel and robe upstairs. Go.",
      },
    } as never);
    stubAutoSave("Towel and robe upstairs. Go.\nIsn't that swell?");
    const writeText = stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await copyOcrPromptFromDialog(user);

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("Extracted subtitle text (OCR):");
    expect(copied).toContain("Isn't that swell?");
    expect(copied).toContain("No screenshot is attached; work from the extracted");
    expect(copied).not.toContain("screenshot itself is optional");
    expect(copied).toContain("Towel and robe upstairs. Go.");
    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith("cap-inbox-2", { contextText: "Towel and robe upstairs. Go.\nIsn't that swell?" });
    });

    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    await waitFor(() => expect(context).toHaveValue("Towel and robe upstairs. Go.\nIsn't that swell?"));
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("AI prompt copied. Subtitle appended and saved to Context.", { id: "capture-copy" });
    });
    expect(screen.queryByText("Draft has unsaved changes")).not.toBeInTheDocument();
  });

  test("fills an empty Context when copying an OCR prompt and saves it", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: null } } as never);
    stubAutoSave("Isn't that swell?");
    stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await copyOcrPromptFromDialog(user);

    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith("cap-inbox-2", { contextText: "Isn't that swell?" });
    });
    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    await waitFor(() => expect(context).toHaveValue("Isn't that swell?"));
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("AI prompt copied. Subtitle saved to Context.", { id: "capture-copy" });
    });
    expect(screen.queryByText("Draft has unsaved changes")).not.toBeInTheDocument();
  });

  test("does not duplicate or save an OCR extraction already in Context", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: "Isn't that swell?" } } as never);
    stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await copyOcrPromptFromDialog(user);

    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    await waitFor(() => expect(context).toHaveValue("Isn't that swell?"));
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("AI prompt copied. Context already has this subtitle.", { id: "capture-copy" });
    });
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("keeps Context unchanged when copying the OCR prompt fails", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: "Existing context." } } as never);
    stubClipboard(vi.fn().mockRejectedValue(new Error("Clipboard denied")));
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await copyOcrPromptFromDialog(user);

    await waitFor(() => {
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Could not copy the prompt. The extracted text is still here — try again.", { id: "capture-copy" });
    });
    expect(mockedUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    expect(context).toHaveValue("Existing context.");
  });

  test("keeps the OCR subtitle in Context and dirty when the automatic save fails", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: null } } as never);
    mockedUpdate.mockRejectedValue(new Error("Network error"));
    stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await copyOcrPromptFromDialog(user);

    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    await waitFor(() => expect(context).toHaveValue("Isn't that swell?"));
    await waitFor(() => {
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("AI prompt copied, but Context couldn't be saved. Open Edit details to review and save.", { id: "capture-copy" });
    });
    expect(await screen.findByText("Draft has unsaved changes")).toBeInTheDocument();
  });

  test("keeps other unsaved fields when the OCR subtitle is auto-saved", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: null } } as never);
    stubAutoSave("Isn't that swell?");
    stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await openCaptureDetails(user);
    const translation = await screen.findByPlaceholderText("Your translation, in your own words");
    await user.type(translation, "Rahasia.");
    await closeCaptureDetails(user);

    await copyOcrPromptFromDialog(user);

    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith("cap-inbox-2", { contextText: "Isn't that swell?" });
    });
    await openCaptureDetails(user);
    const reopenedTranslation = await screen.findByPlaceholderText("Your translation, in your own words");
    await waitFor(() => expect(reopenedTranslation).toHaveValue("Rahasia."));
    expect(await screen.findByText("Draft has unsaved changes")).toBeInTheDocument();
  });

  test("renders full Markdown and read-only metadata in the Show details sheet", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "**Note:**\nfirst line",
        translation: "Terjemahan *halus*",
        personalNote: "Ingat:\n- satu\n- dua",
      },
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const railButton = await screen.findByRole("button", { name: "Show details" });
    await user.click(railButton);
    const dialog = await screen.findByRole("dialog", { name: "Capture details" });
    const summary = (await within(dialog).findByText("Context")).closest("dl");
    expect(summary).not.toBeNull();
    expect(within(summary!).getByText("Note:").tagName).toBe("STRONG");
    expect(summary!.querySelectorAll("br")).toHaveLength(1);
    expect(summary!.querySelector("em")).toHaveTextContent("halus");
    expect(summary!.querySelectorAll("li")).toHaveLength(2);
    // Show details is a browsing mode: no clamped previews and no editable fields.
    expect(summary!.querySelector(".line-clamp-2, .line-clamp-3")).toBeNull();
    expect(within(dialog).getByText("Status")).toBeInTheDocument();
    expect(within(dialog).getByText("Inbox")).toBeInTheDocument();
    expect(within(dialog).getByText("Session")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "View Session" })).toHaveAttribute("href", "/sessions/session-1");
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Capture details" })).not.toBeInTheDocument());
    expect(railButton).toHaveFocus();
  });

  test("previews Markdown in Context, Translation, and Personal note", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "**Note:**\nfirst line",
        translation: "Terjemahan *halus*",
        personalNote: "Ingat:\n- satu\n- dua",
      },
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await openCaptureDetails(user);
    const contextTabs = await screen.findByRole("tablist", { name: "Editing mode for contextText" });
    await user.click(within(contextTabs).getByRole("tab", { name: "Preview" }));
    const contextPreview = document.getElementById("contextText-preview-panel");
    expect(contextPreview?.querySelector("strong")).toHaveTextContent("Note:");
    expect(contextPreview?.querySelectorAll("br")).toHaveLength(1);
    expect(contextPreview).toHaveTextContent("first line");

    const translationTabs = screen.getByRole("tablist", { name: "Editing mode for translation" });
    await user.click(within(translationTabs).getByRole("tab", { name: "Preview" }));
    expect(document.getElementById("translation-preview-panel")?.querySelector("em")).toHaveTextContent("halus");

    const noteTabs = screen.getByRole("tablist", { name: "Editing mode for personalNote" });
    await user.click(within(noteTabs).getByRole("tab", { name: "Preview" }));
    const notePreview = document.getElementById("personalNote-preview-panel");
    expect(notePreview?.querySelectorAll("li")).toHaveLength(2);
    expect(notePreview).toHaveTextContent("satu");
  });

  test("switching Markdown tabs with arrow keys does not navigate captures", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByLabelText("Next capture");
    await openCaptureDetails(user);
    const contextTabs = screen.getByRole("tablist", { name: "Editing mode for contextText" });
    within(contextTabs).getByRole("tab", { name: "Write" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(within(contextTabs).getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("keeps Curation details closed when copying an OCR prompt", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, contextText: null } } as never);
    stubAutoSave("Isn't that swell?");
    stubClipboard();
    renderCapture("/captures/cap-inbox-2");
    const user = userEvent.setup();

    await screen.findByText("What happened here?");
    expect(screen.getByRole("button", { name: /^add details$/i })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument();

    await copyOcrPromptFromDialog(user);

    expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument();
    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    await waitFor(() => expect(context).toHaveValue("Isn't that swell?"));
    await waitFor(() => {
      expect(mockedUpdate).toHaveBeenCalledWith("cap-inbox-2", { contextText: "Isn't that swell?" });
    });
  });
});

describe("capture page delete navigation", () => {
  test("advances to the next capture in the same inbox queue", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3, inbox4], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox&sort=oldest&q=chatty");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockedDelete).toHaveBeenCalledWith("cap-inbox-2");
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox&sort=oldest&q=chatty", { replace: true });
    });
    expect(toast.success).toHaveBeenCalledWith("Capture deleted. Next capture.");
  });

  test("stops the looping reader when the deleted capture owns it", async () => {
    setupMocks();
    startLoopingSpeech({ id: "cap-inbox-2", text: "The deleted context." });
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith("cap-inbox-2"));
    await waitFor(() => expect(getLoopingSpeech()).toBeNull());
  });

  test("advances inside the originating session queue", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { replace: true });
    });
  });

  test("fetches the next page when the deleted capture is the last loaded item", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockImplementation(async (input: { cursor?: string }) => input.cursor === "cursor-2"
      ? { captures: [inbox5], nextCursor: null } as never
      : { captures: [inbox1, inbox2, inbox3, inbox4], nextCursor: "cursor-2" } as never);
    mockedGet.mockImplementation(async (id: string) => {
      if (id === inbox4.id) return new Promise(() => undefined) as never;
      const found = [inbox1, inbox2, inbox3, inbox5].find(item => item.id === id) ?? inbox2;
      return { capture: found } as never;
    });
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-4?from=inbox&status=inbox");

    await screen.findByRole("button", { name: "Delete capture" });
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockedInboxList).toHaveBeenCalledWith(expect.objectContaining({ cursor: "cursor-2" }));
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-5?from=inbox&status=inbox", { replace: true });
    });
  });

  test("returns to the origin list when the deleted capture is last", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox&sort=oldest&q=chatty");

    await screen.findByLabelText("Next capture");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/inbox?sort=oldest&q=chatty", { replace: true });
    });
    expect(toast.success).toHaveBeenCalledWith("Capture deleted. That was the last one in this queue.");
  });

  test("returns to moments when the capture was opened from moments", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=moments&sort=random&seed=stable-feed&captureId=cap-inbox-2");

    await screen.findByText("What happened here?");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/moments?sort=random&seed=stable-feed#moment-cap-inbox-2", { replace: true });
    });
  });

  test("falls back to the capture session for a direct link", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1", { replace: true });
    });
  });

  test("skips the unsaved-changes blocker after a delete", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByLabelText("Next capture");
    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "A new context" } });
    await closeCaptureDetails(user);

    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox", { replace: true });
    });
    expect(screen.queryByText("Leave with unsaved changes?")).not.toBeInTheDocument();
  });

  test("removes the deleted capture from the queue so Previous skips it", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    const mockNavigate = setupMocks();
    let deleted = false;
    mockedDelete.mockImplementation(async () => { deleted = true; });
    mockedInboxList.mockImplementation(async () => ({ captures: [inbox1, ...(deleted ? [] : [inbox2]), inbox3], nextCursor: null }) as never);
    const { router } = renderCaptureWithClient("/captures/cap-inbox-2?from=inbox&status=inbox");
    const user = userEvent.setup();

    await screen.findByLabelText("Next capture");
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete capture" }));
    await user.click(await screen.findByRole("button", { name: "Delete permanently" }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=inbox&status=inbox", { replace: true });
    });

    await router.navigate("/captures/cap-inbox-3?from=inbox&status=inbox");
    expect(await screen.findByText("2 / 2")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Previous capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-1?from=inbox&status=inbox", { state: { captureQueueStep: true } });
    });
  });
});

describe("capture page session picker", () => {
  test("moves the capture to another Session from the picker", async () => {
    setupMocks();
    mockedListSessions.mockResolvedValue({ sessions: [testSession, otherSession], nextCursor: null } as never);
    mockedSetSession.mockResolvedValue({ updatedCount: 1 } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await openCaptureDetails(user);
    await user.click(await screen.findByRole("button", { name: /Session: Test Session/ }));
    await user.click(await screen.findByRole("option", { name: /atomic habits/i }));

    await waitFor(() => expect(mockedSetSession).toHaveBeenCalledWith(["cap-inbox-2"], "session-2", "adopt_destination"));
  });
});

describe("capture page subtitle timing", () => {
  test("shows a subtitle cue's timestamp range on its detail page", async () => {
    setupMocks();
    mockedGet.mockResolvedValueOnce({
      capture: {
        ...makeCapture("cap-subtitle"),
        kind: "text",
        textContent: "I'm Marie.",
        originalFilename: null,
        subtitleStartMs: 165_120,
        subtitleEndMs: 166_120,
        imageUrl: null,
      },
    } as never);
    renderCapture("/captures/cap-subtitle");

    expect(await screen.findByText("00:02:45–00:02:46")).toBeInTheDocument();
  });

  test("does not show a timestamp range for captures without subtitle cues", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Back" });
    expect(screen.queryByText(/^\d{2}:\d{2}:\d{2}–/)).not.toBeInTheDocument();
  });
});

describe("capture page YouTube moment", () => {
  function mockYouTubeCapture(overrides: Partial<Capture> = {}) {
    mockedGet.mockResolvedValueOnce({
      capture: {
        ...makeCapture("cap-youtube"),
        sourceType: "video",
        sourceTitle: "A useful scene",
        sourceDetail: "A channel",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
        subtitleStartMs: 90_000,
        subtitleEndMs: 91_500,
        imageUrl: "https://cdn.example/youtube-frame.webp",
        ...overrides,
      },
    } as never);
  }

  test("saves a manually trimmed cue from the details editor", async () => {
    setupMocks();
    mockYouTubeCapture();
    mockedUpdate.mockResolvedValue({
      capture: { ...inbox1, subtitleStartMs: 89_500, subtitleEndMs: 91_500 },
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-youtube");

    const dialog = await openCaptureDetails(user);
    const start = within(dialog).getByLabelText("Start");
    await user.clear(start);
    await user.type(start, "00:01:29.500");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("cap-youtube", expect.objectContaining({
      subtitleStartMs: 89_500,
      subtitleEndMs: 91_500,
    })));
  });

  test("saves a trimmed continuous window on a merged YouTube capture", async () => {
    setupMocks();
    mockYouTubeCapture({ frameCount: 2, subtitleStartMs: 88_000, subtitleEndMs: 96_000 });
    mockedUpdate.mockResolvedValue({
      capture: { ...inbox1, subtitleStartMs: 88_000, subtitleEndMs: 95_000 },
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-youtube");

    const dialog = await openCaptureDetails(user);
    expect(within(dialog).getByText(/one continuous window/i)).toBeInTheDocument();
    const end = within(dialog).getByLabelText("End");
    await user.clear(end);
    await user.type(end, "00:01:35");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith("cap-youtube", expect.objectContaining({
      subtitleStartMs: 88_000,
      subtitleEndMs: 95_000,
    })));
  });

  test("opens image captures on the image with a media switch and no separate moment section", async () => {
    setupMocks();
    mockYouTubeCapture();
    renderCapture("/captures/cap-youtube");

    expect(await screen.findByRole("radiogroup", { name: "Media view" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Image" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Video" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Hear this moment." })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play this moment/ })).not.toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });

  test("swaps the image for the stage player and keeps the image actions", async () => {
    setupMocks();
    mockYouTubeCapture();
    const user = userEvent.setup();
    renderCapture("/captures/cap-youtube");

    await screen.findByRole("radiogroup", { name: "Media view" });
    await user.click(screen.getByRole("radio", { name: "Video" }));

    expect(screen.getByRole("radio", { name: "Video" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play this moment from 00:01:29–00:01:32" })).toBeInTheDocument();
    const media = screen.getByRole("region", { name: "Capture media" });
    expect(within(media).getByText(/A useful scene/)).toHaveTextContent("A channel");
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.getByRole("button", { name: "Copy AI prompt" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy AI prompt + OCR" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share image" })).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Image" }));

    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play this moment/ })).not.toBeInTheDocument();
  });

  test("moves between media modes with the arrow keys without changing capture", async () => {
    setupMocks();
    mockYouTubeCapture();
    const user = userEvent.setup();
    renderCapture("/captures/cap-youtube");

    const video = await screen.findByRole("radio", { name: "Video" });
    await user.click(video);
    await user.keyboard("{ArrowLeft}");

    expect(screen.getByRole("radio", { name: "Image" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Image" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
  });

  test("remembers the last chosen media view for image captures", async () => {
    setupMocks();
    window.localStorage.setItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY, "video");
    mockYouTubeCapture();
    renderCapture("/captures/cap-youtube");

    expect(await screen.findByRole("radio", { name: "Video" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /Play this moment/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument();
  });

  test("stores the chosen view for the next capture", async () => {
    setupMocks();
    mockYouTubeCapture();
    const user = userEvent.setup();
    renderCapture("/captures/cap-youtube");

    await screen.findByRole("radiogroup", { name: "Media view" });
    await user.click(screen.getByRole("radio", { name: "Video" }));
    expect(window.localStorage.getItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY)).toBe("video");

    await user.click(screen.getByRole("radio", { name: "Image" }));
    expect(window.localStorage.getItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY)).toBe("image");
  });

  test("keeps text captures text-first even when video was the last chosen view", async () => {
    setupMocks();
    window.localStorage.setItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY, "video");
    mockedGet.mockResolvedValueOnce({
      capture: {
        ...makeCapture("cap-subtitle-moment"),
        kind: "text",
        textContent: "I'm Marie.",
        imageUrl: null,
        sourceType: "video",
        sourceTitle: "A useful scene",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        subtitleStartMs: 165_120,
        subtitleEndMs: 166_120,
      },
    } as never);
    renderCapture("/captures/cap-subtitle-moment");

    expect(await screen.findByRole("radiogroup", { name: "Media view" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Text" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Video" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("I'm Marie.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Play this moment/ })).not.toBeInTheDocument();
  });

  test("shows the video alone when a capture has no image or text to switch back to", async () => {
    setupMocks();
    mockYouTubeCapture({ imageUrl: null });
    renderCapture("/captures/cap-youtube");

    expect(await screen.findByRole("button", { name: /Play this moment/ })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Media view" })).not.toBeInTheDocument();
    const poster = document.querySelector("img");
    expect(poster).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
    expect(poster).toHaveClass("object-cover");
  });

  test("does not show a media switch for a non-YouTube capture", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Back" });
    expect(screen.queryByRole("radiogroup", { name: "Media view" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Hear this moment." })).not.toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });
});

describe("capture page merged frames", () => {
  function mockMergedCapture() {
    const capture: Capture = {
      ...makeCapture("cap-merged"),
      frameCount: 3,
      subtitleStartMs: 0,
      subtitleEndMs: 5_000,
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      contextText: "Merged context",
      frames: [
        { id: "frame-1", isPrimary: false, sourceCaptureId: "capture-1", imageUrl: "https://cdn.example/frame-1.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: 0, subtitleEndMs: 1_000, contextText: "First context", sourceUrl: null },
        { id: "frame-2", isPrimary: true, sourceCaptureId: "cap-merged", imageUrl: "https://cdn.example/frame-2.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: 2_000, subtitleEndMs: 3_000, contextText: "Second context", sourceUrl: null },
        { id: "frame-3", isPrimary: false, sourceCaptureId: "capture-3", imageUrl: "https://cdn.example/frame-3.webp", mimeType: "image/webp", width: 100, height: 50, subtitleStartMs: 4_000, subtitleEndMs: 5_000, contextText: "Third context", sourceUrl: null },
      ],
    };
    mockedGet.mockResolvedValue({ capture } as never);
    return capture;
  }

  test("slides through frames before moving to the next capture with the finger", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const mockNavigate = setupMocks();
    const merged = mockMergedCapture();
    mockedInboxList.mockResolvedValue({ captures: [merged, inbox3], nextCursor: null } as never);
    mockedGet.mockImplementation(async (id: string) => ({ capture: id === merged.id ? merged : inbox3 }) as never);
    renderCapture(`/captures/${merged.id}?from=inbox&status=inbox`);
    const area = await screen.findByTestId("capture-swipe-area");
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    fireEvent.touchStart(area, { touches: [{ clientX: 220, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 82 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 84 }] });
    await waitFor(() => expect(screen.getByText("3 / 3")).toBeInTheDocument());
    expect(screen.getByAltText("Frame 3 of 3 being curated")).toHaveAttribute("src", "https://cdn.example/frame-3.webp");
    expect(mockNavigate).not.toHaveBeenCalled();

    fireEvent.touchStart(area, { touches: [{ clientX: 220, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 82 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 84 }] });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(`/captures/${inbox3.id}?from=inbox&status=inbox`, { state: { captureQueueStep: true } }));
  });

  test("opens on the primary frame and moves through the carousel with arrow keys", async () => {
    setupMocks();
    mockMergedCapture();
    renderCapture("/captures/cap-merged");

    expect(await screen.findByTestId("capture-frame-carousel")).toBeInTheDocument();
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByAltText("Frame 2 of 3 being curated")).toHaveAttribute("src", "https://cdn.example/frame-2.webp");
    expect(screen.getByText(/3 frames · 00:00:00–00:00:05/)).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("region", { name: "Capture media" }), { key: "ArrowRight" });

    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByText(/3 frames · 00:00:00–00:00:05/)).toBeInTheDocument();
    expect(screen.getByAltText("Frame 3 of 3 being curated")).toHaveAttribute("src", "https://cdn.example/frame-3.webp");

    fireEvent.keyDown(screen.getByRole("region", { name: "Capture media" }), { key: "ArrowLeft" });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
  });

  test("opens a deep-linked frame and keeps the selection when the reader moves", async () => {
    setupMocks();
    mockMergedCapture();
    renderCapture("/captures/cap-merged?frame=frame-3");

    expect(await screen.findByTestId("capture-frame-carousel")).toBeInTheDocument();
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByAltText("Frame 3 of 3 being curated")).toHaveAttribute("src", "https://cdn.example/frame-3.webp");

    fireEvent.keyDown(screen.getByRole("region", { name: "Capture media" }), { key: "ArrowLeft" });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
  });

  test("selects a frame from the thumbnail strip and shows the split action in Curation details", async () => {
    setupMocks();
    mockMergedCapture();
    const user = userEvent.setup();
    renderCapture("/captures/cap-merged");

    await screen.findByTestId("capture-frame-carousel");
    await user.click(screen.getByRole("button", { name: /Show frame 1, 00:00:00–00:00:01/ }));
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(screen.getByAltText("Frame 1 of 3 being curated")).toHaveAttribute("src", "https://cdn.example/frame-1.webp");

    const dialog = await openCaptureDetails(user);
    const splitTrigger = within(dialog).getByRole("button", { name: /Split frames/ });
    expect(within(dialog).getByText("Frame 1")).toBeInTheDocument();
    expect(within(dialog).getByText("00:00:00–00:00:05")).toBeInTheDocument();
    expect(within(dialog).getByText("00:00:00–00:00:01")).toBeInTheDocument();
    expect(within(dialog).getByText("00:00:02–00:00:03")).toBeInTheDocument();
    expect(within(dialog).getByText("First context")).toBeInTheDocument();
    expect(within(dialog).getByText("Second context")).toBeInTheDocument();
    await user.click(splitTrigger);
    expect(await screen.findByText(/This capture returns to its pre-merge Context/)).toBeInTheDocument();
  });

  test("plays merged frames as one continuous YouTube moment", async () => {
    setupMocks();
    mockMergedCapture();
    const user = userEvent.setup();
    renderCapture("/captures/cap-merged");

    await screen.findByRole("radiogroup", { name: "Media view" });
    await user.click(screen.getByRole("radio", { name: "Video" }));

    expect(screen.getByRole("button", { name: "Play this moment from 00:00:00–00:00:05" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play this moment from 00:00:01–00:00:03" })).not.toBeInTheDocument();
  });

  test("reveals another batch of adjacent frames and collapses it when unselected", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...makeCapture("cap-video-frame"), subtitleStartMs: 6_000, subtitleEndMs: 7_000, contextSource: "subtitle" },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-video-frame", position: 6, startMs: 6_000, endMs: 7_000, text: "Current line.", kind: "image" },
      previous: [
        { id: "cue-previous-1", position: 5, startMs: 5_000, endMs: 5_900, text: "Nearest line.", kind: "image" },
        { id: "cue-previous-2", position: 4, startMs: 4_000, endMs: 4_900, text: "Second line.", kind: "image" },
        { id: "cue-previous-3", position: 3, startMs: 3_000, endMs: 3_900, text: "Third line.", kind: "image" },
        { id: "cue-previous-4", position: 2, startMs: 2_000, endMs: 2_900, text: "Fourth line.", kind: "image" },
        { id: "cue-previous-5", position: 1, startMs: 1_000, endMs: 1_900, text: "Fifth line.", kind: "image" },
        { id: "cue-previous-6", position: 0, startMs: 0, endMs: 900, text: "Sixth line.", kind: "image" },
      ],
      next: [],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-video-frame");

    const details = await openCaptureDetails(user);
    await user.click(within(details).getByRole("button", { name: "Merge frames" }));
    const mergeDialog = await screen.findByRole("dialog", { name: "Merge adjacent frames" });
    const scrollArea = screen.getByTestId("merge-frames-scroll");

    expect(mergeDialog).toHaveClass("flex-col", "overflow-hidden");
    expect(scrollArea).toHaveClass("overflow-y-auto", "min-h-0");
    expect(scrollArea).toContainElement(within(mergeDialog).getAllByRole("checkbox")[0]!);
    expect(scrollArea).not.toContainElement(within(mergeDialog).getByRole("heading", { name: "Merge adjacent frames" }));
    expect(scrollArea).not.toContainElement(within(mergeDialog).getByRole("button", { name: "Cancel" }));

    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(mergeDialog).queryByText("Fourth line.")).not.toBeInTheDocument();

    // Previous cues are listed oldest-first, so select nearest-first from the end.
    await user.click(within(mergeDialog).getAllByRole("checkbox")[2]);
    await user.click(within(mergeDialog).getAllByRole("checkbox")[1]);
    await user.click(within(mergeDialog).getAllByRole("checkbox")[0]);

    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(6);
    expect(within(mergeDialog).getByText("Fourth line.")).toBeInTheDocument();

    // Unselecting the third cue hides the extra batch again.
    await user.click(within(mergeDialog).getAllByRole("checkbox")[3]);
    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(mergeDialog).queryByText("Fourth line.")).not.toBeInTheDocument();
  });

  test("reveals another batch of following frames and collapses it when unselected", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...makeCapture("cap-video-frame"), subtitleStartMs: 6_000, subtitleEndMs: 7_000, contextSource: "subtitle" },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-video-frame", position: 6, startMs: 6_000, endMs: 7_000, text: "Current line.", kind: "image" },
      previous: [],
      next: [
        { id: "cue-next-1", position: 7, startMs: 7_000, endMs: 7_900, text: "Nearest line.", kind: "image" },
        { id: "cue-next-2", position: 8, startMs: 8_000, endMs: 8_900, text: "Second line.", kind: "image" },
        { id: "cue-next-3", position: 9, startMs: 9_000, endMs: 9_900, text: "Third line.", kind: "image" },
        { id: "cue-next-4", position: 10, startMs: 10_000, endMs: 10_900, text: "Fourth line.", kind: "image" },
        { id: "cue-next-5", position: 11, startMs: 11_000, endMs: 11_900, text: "Fifth line.", kind: "image" },
        { id: "cue-next-6", position: 12, startMs: 12_000, endMs: 12_900, text: "Sixth line.", kind: "image" },
      ],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-video-frame");

    const details = await openCaptureDetails(user);
    await user.click(within(details).getByRole("button", { name: "Merge frames" }));
    const mergeDialog = await screen.findByRole("dialog", { name: "Merge adjacent frames" });

    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(mergeDialog).queryByText("Fourth line.")).not.toBeInTheDocument();

    await user.click(within(mergeDialog).getAllByRole("checkbox")[0]);
    await user.click(within(mergeDialog).getAllByRole("checkbox")[1]);
    await user.click(within(mergeDialog).getAllByRole("checkbox")[2]);

    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(6);
    expect(within(mergeDialog).getByText("Fourth line.")).toBeInTheDocument();

    await user.click(within(mergeDialog).getAllByRole("checkbox")[2]);
    expect(within(mergeDialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(mergeDialog).queryByText("Fourth line.")).not.toBeInTheDocument();
  });

  test("stops at the 20-frame merge limit and frees a slot when unselecting", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...makeCapture("cap-video-frame"), subtitleStartMs: 20_000, subtitleEndMs: 21_000, contextSource: "subtitle" },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-video-frame", position: 20, startMs: 20_000, endMs: 21_000, text: "Current line.", kind: "image" },
      previous: Array.from({ length: 19 }, (_, index) => ({
        id: `cue-previous-${index}`,
        position: 19 - index,
        startMs: (19 - index) * 1_000,
        endMs: (19 - index) * 1_000 + 900,
        text: `Previous line ${19 - index}.`,
        kind: "image",
      })),
      next: [{ id: "cue-next", position: 21, startMs: 21_000, endMs: 21_900, text: "Next line.", kind: "image" }],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-video-frame");

    const details = await openCaptureDetails(user);
    await user.click(within(details).getByRole("button", { name: "Merge frames" }));
    const mergeDialog = await screen.findByRole("dialog", { name: "Merge adjacent frames" });
    const previousGroup = within(mergeDialog).getByRole("group", { name: "Cues before" });
    const nextGroup = within(mergeDialog).getByRole("group", { name: "Cues after" });

    for (let selected = 0; selected < 19; selected += 1) {
      const boxes = within(previousGroup).getAllByRole("checkbox") as HTMLInputElement[];
      const nextBox = [...boxes].reverse().find((box) => !box.disabled && !box.checked);
      expect(nextBox).toBeDefined();
      await user.click(nextBox!);
    }

    expect(within(mergeDialog).getByText("20 frames")).toBeInTheDocument();
    expect(within(mergeDialog).getByText(/Maximum 20 frames per merge/)).toBeInTheDocument();
    expect(within(nextGroup).getByRole("checkbox")).toBeDisabled();

    const selectedPrevious = (within(previousGroup).getAllByRole("checkbox") as HTMLInputElement[]).find((box) => box.checked);
    expect(selectedPrevious).toBeDefined();
    await user.click(selectedPrevious!);

    expect(within(nextGroup).getByRole("checkbox")).toBeEnabled();
    expect(within(mergeDialog).queryByText(/Maximum 20 frames per merge/)).not.toBeInTheDocument();
  });

  test("previews a selected adjacent frame and blocks merging while Context has unsaved edits", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...makeCapture("cap-video-frame"), subtitleStartMs: 2_000, subtitleEndMs: 3_000, contextSource: "subtitle" },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-video-frame", position: 1, startMs: 2_000, endMs: 3_000, text: "Current line.", kind: "image" },
      previous: [{ id: "cue-previous", position: 0, startMs: 0, endMs: 1_000, text: "Previous line.", kind: "image" }],
      next: [],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-video-frame");

    const details = await openCaptureDetails(user);
    await user.click(within(details).getByRole("button", { name: "Merge frames" }));

    const mergeDialog = await screen.findByRole("dialog", { name: "Merge adjacent frames" });
    await user.click(within(mergeDialog).getByRole("checkbox"));
    expect(within(mergeDialog).getByText("2 frames")).toBeInTheDocument();
    expect(within(mergeDialog).getByRole("button", { name: "Merge 2 frames" })).toBeEnabled();
    expect(within(mergeDialog).getByText(/Previous line\. Current line\./)).toBeInTheDocument();

    await user.click(within(mergeDialog).getByRole("button", { name: "Cancel" }));
    await user.click(within(details).getByRole("button", { name: "Add previous cue" }));
    expect(within(details).getByRole("button", { name: "Merge frames" })).toBeDisabled();
  });
});

describe("capture page merged moments", () => {
  const moment: Capture = {
    ...makeCapture("cap-moment"),
    kind: "moment",
    textContent: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    imageUrl: null,
    subtitleStartMs: 2_000,
    subtitleEndMs: 3_000,
    contextText: "The line before.",
    contextSource: "subtitle",
  };

  test("merges adjacent timestamp-only moments without offering image cues or a still", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: moment } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: moment.id, position: 1, startMs: 2_000, endMs: 3_000, text: "The line before.", kind: "moment" },
      previous: [{ id: "cue-image", position: 0, startMs: 0, endMs: 1_000, text: "An image frame.", kind: "image" }],
      next: [{ id: "cue-next-moment", position: 2, startMs: 4_000, endMs: 5_000, text: "The line after.", kind: "moment" }],
    } as never);
    mockedMerge.mockResolvedValue({ capture: { ...moment, frameCount: 2 }, movedEncounterCount: 1 } as never);
    const user = userEvent.setup();
    renderCapture(`/captures/${moment.id}`);

    const details = await openCaptureDetails(user);
    await user.click(await within(details).findByRole("button", { name: "Merge moments" }));

    const mergeDialog = await screen.findByRole("dialog", { name: "Merge adjacent moments" });
    expect(within(mergeDialog).getAllByText(/No still is generated automatically/)).toHaveLength(2);
    expect(within(mergeDialog).queryByText("An image frame.")).not.toBeInTheDocument();

    await user.click(within(mergeDialog).getByRole("checkbox"));
    expect(within(mergeDialog).getByText("2 moments")).toBeInTheDocument();
    await user.click(within(mergeDialog).getByRole("button", { name: "Merge 2 moments" }));

    await waitFor(() => expect(mockedMerge).toHaveBeenCalledWith(moment.id, ["cue-next-moment"]));
    expect(toast.success).toHaveBeenCalledWith("2 moments merged into this capture. 1 linked term moved too.");
  });

  test("uses moment wording and describes discarding a generated still when splitting", async () => {
    setupMocks();
    const merged: Capture = {
      ...moment,
      frameCount: 2,
      frames: [
        { id: "frame-moment-1", isPrimary: true, sourceCaptureId: moment.id, imageUrl: null, mimeType: null, width: null, height: null, subtitleStartMs: 2_000, subtitleEndMs: 3_000, contextText: "The line before.", sourceUrl: null },
        { id: "frame-moment-2", isPrimary: false, sourceCaptureId: "cap-moment-2", imageUrl: null, mimeType: null, width: null, height: null, subtitleStartMs: 4_000, subtitleEndMs: 5_000, contextText: "The line after.", sourceUrl: null },
      ],
    };
    mockedGet.mockResolvedValue({ capture: merged } as never);
    const user = userEvent.setup();
    renderCapture(`/captures/${merged.id}`);

    const details = await openCaptureDetails(user);
    expect(within(details).getByText("Moments in this capture")).toBeInTheDocument();
    expect(within(details).getByText("Moment 1")).toBeInTheDocument();
    expect(within(details).getByText("Moment 2")).toBeInTheDocument();

    await user.click(within(details).getByRole("button", { name: "Split moments" }));
    expect(await screen.findByText("Split these moments back into separate captures?")).toBeInTheDocument();
    expect(screen.getByText(/A still generated after the merge is discarded/)).toBeInTheDocument();
  });
});

describe("capture page navigation after merging frames", () => {
  function mergeInto(target: Capture, sources: Capture[]): Capture {
    return {
      ...target,
      status: "in_progress",
      frameCount: sources.length + 1,
      frames: [
        {
          id: `frame-${target.id}`,
          isPrimary: true,
          sourceCaptureId: target.id,
          imageUrl: target.imageUrl,
          mimeType: target.mimeType,
          width: target.width,
          height: target.height,
          subtitleStartMs: target.subtitleStartMs,
          subtitleEndMs: target.subtitleEndMs,
          contextText: target.contextText,
          sourceUrl: target.sourceUrl,
        },
        ...sources.map(source => ({
          id: `frame-${source.id}`,
          isPrimary: false,
          sourceCaptureId: source.id,
          imageUrl: source.imageUrl,
          mimeType: source.mimeType,
          width: source.width,
          height: source.height,
          subtitleStartMs: source.subtitleStartMs,
          subtitleEndMs: source.subtitleEndMs,
          contextText: source.contextText,
          sourceUrl: source.sourceUrl,
        })),
      ],
    };
  }

  test("skips merged source captures while the inbox list is still stale", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3, inbox4], nextCursor: null } as never);
    const { queryClient } = renderCaptureWithClient(`/captures/${inbox1.id}?from=inbox&status=inbox`);
    const user = userEvent.setup();

    await screen.findByLabelText("Next capture");
    expect(screen.getByText("1 / 4")).toBeInTheDocument();

    await act(async () => {
      queryClient.setQueryData(["capture", inbox1.id], { capture: mergeInto(inbox1, [inbox2, inbox3]) });
    });

    expect(await screen.findByText("1 / 2")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(`/captures/${inbox4.id}?from=inbox&status=inbox`, { state: { captureQueueStep: true } });
    });
  });

  test("drops merged source captures from the pinned list after the target leaves the filter", async () => {
    const mockNavigate = setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2, inbox3, inbox4], nextCursor: null } as never);
    const { queryClient } = renderCaptureWithClient(`/captures/${inbox1.id}?from=inbox&status=inbox`);
    const user = userEvent.setup();

    await screen.findByLabelText("Next capture");

    // A merge moves the target to in_progress, so the refreshed Inbox no longer
    // contains it. The old pinned sequence must still skip the deleted sources.
    mockedInboxList.mockResolvedValue({ captures: [inbox4], nextCursor: null } as never);
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ["captures"] }); });
    expect(screen.getByText("1 / 4")).toBeInTheDocument();

    await act(async () => {
      queryClient.setQueryData(["capture", inbox1.id], { capture: mergeInto(inbox1, [inbox2, inbox3]) });
    });

    expect(await screen.findByText("1 / 2")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Next capture"));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(`/captures/${inbox4.id}?from=inbox&status=inbox`, { state: { captureQueueStep: true } });
    });
  });
});

describe("capture page stage visibility", () => {
  const MOBILE_STAGE_QUERY = "(max-width: 1023.98px)";

  function stubViewport(mobile: boolean) {
    let matches = mobile;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() { return query === MOBILE_STAGE_QUERY && matches; },
      media: query,
      onchange: null,
      addEventListener: (_event: string, listener: () => void) => { listeners.add(listener); },
      removeEventListener: (_event: string, listener: () => void) => { listeners.delete(listener); },
      addListener: (listener: () => void) => { listeners.add(listener); },
      removeListener: (listener: () => void) => { listeners.delete(listener); },
      dispatchEvent: () => false,
    }));
    return {
      setMobile(next: boolean) {
        matches = next;
        for (const listener of [...listeners]) listener();
      },
      listenerCount: () => listeners.size,
    };
  }

  beforeEach(() => {
    stubViewport(true);
  });

  test("hides the media but keeps Back and the show toggle on mobile", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Back" });
    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy AI prompt" })).toBeInTheDocument();
    expect(screen.getByText(/^Added /)).toBeInTheDocument();
    expect(screen.queryByText("All changes saved")).not.toBeInTheDocument();
    expect(screen.queryByText(/Share the image for visual analysis/)).not.toBeInTheDocument();
    expect(screen.queryByText("Tap image to enlarge")).not.toBeInTheDocument();

    const hide = screen.getByRole("button", { name: "Hide capture" });
    expect(hide).toHaveAttribute("aria-expanded", "true");

    await user.click(hide);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy AI prompt" })).not.toBeInTheDocument();
    expect(screen.getByText(/^Added /)).toBeInTheDocument();

    const show = screen.getByRole("button", { name: "Show capture" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(show).toHaveFocus();

    await user.click(show);
    await waitFor(() => expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide capture" })).toHaveFocus();
  });

  test("leaves the capture from the hidden stage's Back control", async () => {
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await user.click(await screen.findByRole("button", { name: "Hide capture" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1?status=inbox");
    });
  });

  test("unfolds capture actions in place on mobile", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add term" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paste AI result" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete capture" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  test("opens the paste AI result sheet from the capture action rail", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Paste AI result" }));
    const dialog = await screen.findByRole("dialog", { name: "Paste AI result" });
    fireEvent.change(within(dialog).getByLabelText("AI answer"), { target: { value: "Halo tanpa bagian." } });
    expect(await within(dialog).findByText(/No translation or vocabulary items were found/)).toBeInTheDocument();
  });

  test("folds and unfolds the desktop actions, preserves the vertical centre, and remembers the choice", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const expandedAside = await screen.findByRole("complementary", { name: "Capture actions" });
    expect(parseFloat(expandedAside.style.top)).toBe(174);
    const collapse = screen.getByRole("button", { name: "Collapse capture actions" });
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();
    expect(document.querySelector("[data-capture-actions-backdrop]")).not.toBeInTheDocument();

    await user.click(collapse);

    const trigger = screen.getByRole("button", { name: "Capture actions" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Collapse capture actions" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-capture-actions-backdrop]")).not.toBeInTheDocument();
    expect(parseFloat(screen.getByRole("complementary", { name: "Capture actions" }).style.top)).toBe(340);
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY)).toBe("closed");

    cleanup();
    setupMocks();
    renderCapture("/captures/cap-inbox-2");
    const restoredTrigger = await screen.findByRole("button", { name: "Capture actions" });
    expect(restoredTrigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();

    await user.click(restoredTrigger);
    const reopenedCollapse = await screen.findByRole("button", { name: "Collapse capture actions" });
    expect(reopenedCollapse).toHaveFocus();
    expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();
    expect(parseFloat(screen.getByRole("complementary", { name: "Capture actions" }).style.top)).toBe(174);
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY)).toBe("open");
  });

  test("keeps the desktop rail centred on the same point while folding and unfolding", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY, "closed");
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_STORAGE_KEY, JSON.stringify({ side: "left", y: 0.25 }));
    renderCapture("/captures/cap-inbox-2");

    let aside = await screen.findByRole("complementary", { name: "Capture actions" });
    expect(parseFloat(aside.style.left)).toBe(8);
    expect(parseFloat(aside.style.top)).toBe(174);

    await user.click(screen.getByRole("button", { name: "Capture actions" }));
    await screen.findByRole("button", { name: "Collapse capture actions" });
    aside = screen.getByRole("complementary", { name: "Capture actions" });
    expect(parseFloat(aside.style.top)).toBe(8);
    expect(JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null")).toEqual({ side: "left", y: 0 });

    await user.click(screen.getByRole("button", { name: "Collapse capture actions" }));
    aside = screen.getByRole("complementary", { name: "Capture actions" });
    expect(parseFloat(aside.style.top)).toBe(174);
    const stored = JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null");
    expect(stored.side).toBe("left");
    expect(stored.y).toBeCloseTo(0.25, 4);
  });

  test("folds the desktop actions on an outside press without swallowing the click", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Collapse capture actions" });
    await user.click(screen.getByRole("button", { name: "Enlarge screenshot" }));

    expect(screen.getByRole("button", { name: "Close image viewer" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close image viewer" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close image viewer" })).not.toBeInTheDocument());

    expect(screen.queryByRole("button", { name: "Collapse capture actions" })).not.toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Capture actions" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).not.toHaveFocus();
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY)).toBe("closed");
  });

  test("keeps the desktop rail open while a dialog owns the press, then folds it from the keyboard", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Add term" }));
    const dialog = await screen.findByRole("dialog", { name: "Link a term" });

    fireEvent.pointerDown(dialog, { button: 0, pointerId: 11, clientX: 600, clientY: 300 });
    fireEvent.pointerDown(document.body, { button: 0, pointerId: 12, clientX: 20, clientY: 20 });
    // The modal marks outside content aria-hidden; the rail is still mounted.
    expect(document.querySelector("[data-capture-rail-collapse]")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Link a term" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Link a term" })).not.toBeInTheDocument());

    const collapse = screen.getByRole("button", { name: "Collapse capture actions" });
    collapse.focus();
    await user.keyboard("{Escape}");

    const trigger = screen.getByRole("button", { name: "Capture actions" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY)).toBe("closed");
  });

  test("folds the unfolded actions when tapping outside the rail", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const backdrop = document.querySelector("[data-capture-actions-backdrop]");
    if (!(backdrop instanceof HTMLElement)) throw new Error("Expected the capture actions backdrop");
    await user.click(backdrop);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-capture-actions-backdrop]")).not.toBeInTheDocument();
  });

  test("folds the unfolded actions with Escape and returns focus to its tab", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  test("keeps the floating save bar visible while the stage is hidden", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await openCaptureDetails(user);
    const translation = await screen.findByPlaceholderText("Your translation, in your own words");
    await user.type(translation, "Rahasia.");
    await closeCaptureDetails(user);
    expect(await screen.findByText("Draft has unsaved changes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide capture" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Show capture" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByText("Draft has unsaved changes")).toBeInTheDocument();
  });

  test("keeps the Add term sheet open when a scroll gesture starts inside it", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    const aside = screen.getByRole("complementary", { name: "Capture actions" });
    await user.click(trigger);
    await user.click(await screen.findByRole("button", { name: "Add term" }));
    const dialog = await screen.findByRole("dialog", { name: "Link a term" });
    expect(aside).not.toContainElement(dialog);

    // The sheet is portaled under body, but its pointer events still bubble
    // through the React tree to the rail's aside.
    fireEvent.pointerDown(dialog, { button: 0, pointerId: 7, clientX: 120, clientY: 360 });
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 120, clientY: 320 });
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 120, clientY: 320 });

    expect(aside).not.toHaveAttribute("data-dragging");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog", { name: "Link a term" })).toBeInTheDocument();
  });

  test("does not drag the desktop rail from inside the Add term sheet", async () => {
    stubViewport(false);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const aside = await screen.findByRole("complementary", { name: "Capture actions" });
    const initialLeft = aside.style.left;
    const initialTop = aside.style.top;
    await user.click(screen.getByRole("button", { name: "Add term" }));
    const dialog = await screen.findByRole("dialog", { name: "Link a term" });

    fireEvent.pointerDown(dialog, { button: 0, pointerId: 9, clientX: 600, clientY: 300 });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 600, clientY: 250 });
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 600, clientY: 250 });

    expect(aside).not.toHaveAttribute("data-dragging");
    expect(aside.style.left).toBe(initialLeft);
    expect(aside.style.top).toBe(initialTop);
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole("dialog", { name: "Link a term" })).toBeInTheDocument();
  });

  test("drags the compact actions tab to the nearest edge without triggering its tap", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    const aside = screen.getByRole("complementary", { name: "Capture actions" });
    expect(trigger.style.touchAction).toBe("none");
    expect(aside).toHaveAttribute("data-capture-rail-side", "right");
    expect(parseFloat(aside.style.left)).toBe(936);

    fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, clientX: 950, clientY: 400 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 400, clientY: 300 });
    expect(aside.style.left).not.toBe("936px");
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 400, clientY: 300 });

    await waitFor(() => expect(aside).toHaveAttribute("data-capture-rail-side", "left"));
    expect(parseFloat(aside.style.left)).toBe(8);
    expect(parseFloat(aside.style.top)).toBeGreaterThan(8);
    const stored = JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null");
    expect(stored).toEqual({ side: "left", y: expect.any(Number) });
    expect(stored.y).toBeGreaterThan(0);
    expect(stored.y).toBeLessThan(1);

    // The pointerup tail fires a click; it must not toggle the actions panel.
    fireEvent.click(trigger, { detail: 1 });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();

    // A normal tap still works after the drag.
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();
  });

  test("opens the compact actions panel upward near the bottom and downward near the top", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const trigger = await screen.findByRole("button", { name: "Capture actions" });
    const aside = screen.getByRole("complementary", { name: "Capture actions" });

    // Drag to the bottom of the viewport.
    fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, clientX: 950, clientY: 400 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 950, clientY: 900 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 950, clientY: 900 });
    await waitFor(() => expect(parseFloat(aside.style.top)).toBe(672));
    fireEvent.click(trigger, { detail: 1 });

    await user.click(trigger);
    let panel = document.querySelector("[data-capture-rail-panel]");
    expect(panel).toHaveAttribute("data-open-direction", "up");
    expect(panel).toHaveClass("overflow-y-auto");
    expect((panel as HTMLElement).style.maxHeight).toBe("658px");
    expect((panel as HTMLElement).style.bottom).toBe("calc(100% + 6px)");
    await user.click(trigger);

    // Drag to the top; starting the drag folds the open panel.
    fireEvent.pointerDown(trigger, { button: 0, pointerId: 2, clientX: 950, clientY: 672 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 950, clientY: 0 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 950, clientY: 0 });
    await waitFor(() => expect(parseFloat(aside.style.top)).toBe(8));
    fireEvent.click(trigger, { detail: 1 });

    await user.click(trigger);
    panel = document.querySelector("[data-capture-rail-panel]");
    expect(panel).toHaveAttribute("data-open-direction", "down");
    expect((panel as HTMLElement).style.maxHeight).toBe("658px");
    expect((panel as HTMLElement).style.top).toBe("calc(100% + 6px)");
  });

  test("restores the saved compact dock and clamps it after the viewport shrinks", async () => {
    stubViewport(true);
    setupMocks();
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_STORAGE_KEY, JSON.stringify({ side: "right", y: 1 }));
    renderCapture("/captures/cap-inbox-2");

    const aside = await screen.findByRole("complementary", { name: "Capture actions" });
    expect(aside).toHaveAttribute("data-capture-rail-side", "right");
    expect(parseFloat(aside.style.left)).toBe(936);
    expect(parseFloat(aside.style.top)).toBe(672);

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 480 });
    act(() => { window.dispatchEvent(new Event("resize")); });

    await waitFor(() => expect(parseFloat(aside.style.top)).toBe(384));
    expect(parseFloat(aside.style.left)).toBe(232);
    expect(aside.style.maxHeight).toBe("464px");
  });

  test("drags the desktop rail, persists the dock, and restores it on remount", async () => {
    stubViewport(false);
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    const handle = await screen.findByRole("button", { name: "Move capture actions" });
    const aside = screen.getByRole("complementary", { name: "Capture actions" });
    expect(handle.style.touchAction).toBe("none");
    expect(aside).toHaveAttribute("data-capture-rail-side", "right");
    expect(parseFloat(aside.style.left)).toBe(932);

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 900, clientY: 120 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 420, clientY: 280 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 420, clientY: 280 });

    await waitFor(() => expect(aside).toHaveAttribute("data-capture-rail-side", "left"));
    expect(parseFloat(aside.style.left)).toBe(8);
    expect(parseFloat(aside.style.top)).toBe(334);
    const stored = JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null");
    expect(stored.side).toBe("left");
    expect(stored.y).toBeCloseTo(326 / 332, 4);

    cleanup();
    setupMocks();
    renderCapture("/captures/cap-inbox-2");
    const restored = await screen.findByRole("complementary", { name: "Capture actions" });
    expect(restored).toHaveAttribute("data-capture-rail-side", "left");
    expect(parseFloat(restored.style.left)).toBe(8);
    expect(parseFloat(restored.style.top)).toBeCloseTo(334, 0);
  });

  test("repositions the rail from its handle with arrow, Home, and End keys", async () => {
    stubViewport(false);
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    const handle = await screen.findByRole("button", { name: "Move capture actions" });
    const aside = screen.getByRole("complementary", { name: "Capture actions" });
    handle.focus();

    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(aside).toHaveAttribute("data-capture-rail-side", "left");
    expect(parseFloat(aside.style.left)).toBe(8);

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(parseFloat(aside.style.top)).toBeCloseTo(207.2, 1);

    fireEvent.keyDown(handle, { key: "Home" });
    expect(parseFloat(aside.style.top)).toBe(8);
    fireEvent.keyDown(handle, { key: "End" });
    expect(parseFloat(aside.style.top)).toBe(340);

    const stored = JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null");
    expect(stored).toEqual({ side: "left", y: 1 });
  });

  test("keeps the whole stage visible on desktop", async () => {
    stubViewport(false);
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Back" });
    expect(screen.queryByRole("button", { name: "Hide capture" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show capture" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy AI prompt" })).toBeInTheDocument();
    expect(screen.getByText(/^Added /)).toBeInTheDocument();
    expect(screen.getByText(/Share the image for visual analysis/)).toBeInTheDocument();
    expect(screen.queryByText("All changes saved")).not.toBeInTheDocument();
  });

  test("shows the full stage when the viewport grows and restores the hidden stage on mobile", async () => {
    const viewport = stubViewport(true);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("button", { name: "Hide capture" });
    await user.click(screen.getByRole("button", { name: "Hide capture" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument());

    act(() => viewport.setMobile(false));
    await waitFor(() => expect(screen.getByRole("button", { name: "Enlarge screenshot" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Hide capture" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show capture" })).not.toBeInTheDocument();

    act(() => viewport.setMobile(true));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Show capture" })).toBeInTheDocument();

    cleanup();
    expect(viewport.listenerCount()).toBe(0);
  });

  test("keeps focus inside the stage when the viewport grows while the stage is hidden", async () => {
    const viewport = stubViewport(true);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Hide capture" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Show capture" })).toHaveFocus());

    // Growing the viewport unmounts the show toggle; focus must land on a
    // visible stage control instead of falling back to the document.
    act(() => viewport.setMobile(false));
    expect(await screen.findByRole("button", { name: "Back" })).toHaveFocus();
  });

  test("returns focus to the show toggle when the hidden stage unmounts its focused control", async () => {
    const viewport = stubViewport(true);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Hide capture" }));
    act(() => viewport.setMobile(false));

    const copy = await screen.findByRole("button", { name: "Copy AI prompt" });
    act(() => copy.focus());
    expect(copy).toHaveFocus();

    act(() => viewport.setMobile(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "Show capture" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Show capture" })).toHaveFocus();
  });

  test("moves focus out of the Hide toggle when the viewport grows", async () => {
    const viewport = stubViewport(true);
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Hide capture" }));
    await user.click(screen.getByRole("button", { name: "Show capture" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Hide capture" })).toHaveFocus());

    act(() => viewport.setMobile(false));
    expect(screen.getByRole("button", { name: "Back" })).toHaveFocus();
  });
});

describe("capture page share image", () => {
  function stubImageFetch() {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["image-bytes"], { type: "image/webp" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  test("shares the image file through the system share sheet", async () => {
    setupMocks();
    const user = userEvent.setup();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const fetchMock = stubImageFetch();
    try {
      renderCapture("/captures/cap-inbox-2");
      await user.click(await screen.findByRole("button", { name: /share image/i }));

      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/captures/cap-inbox-2/image", { credentials: "include" });
      const files = (share.mock.calls[0]?.[0] as { files: File[] }).files;
      expect(files).toHaveLength(1);
      expect(files[0]).toBeInstanceOf(File);
      expect(files[0]?.name).toContain("cap-inbox-2");
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Image shared. Paste the copied prompt in your AI chat.", { id: "capture-share" });
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
    }
  });

  test("shows the text share action and hides the image one for text captures", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        id: "cap-text-1",
        kind: "text",
        textContent: "Saved passage.",
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        imageUrl: undefined,
      },
    } as never);
    renderCapture("/captures/cap-text-1");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: /share image/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /share text/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^copy ai prompt$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy ai prompt \+ ocr/i })).not.toBeInTheDocument();
  });

  test("hides the share action when the image is unavailable", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: { ...inbox2, imageUrl: undefined },
    } as never);
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: /share image/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^copy ai prompt$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy ai prompt \+ ocr/i })).not.toBeInTheDocument();
  });

  test("downloads the image when file sharing is unsupported", async () => {
    setupMocks();
    const user = userEvent.setup();
    stubImageFetch();
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    const revokeObjectURL = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    try {
      renderCapture("/captures/cap-inbox-2");
      await user.click(await screen.findByRole("button", { name: /share image/i }));

      await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Sharing isn't supported here — the image was downloaded instead.", { id: "capture-share" });
    } finally {
      URL.createObjectURL = originalCreate;
      // Keep a revoke function in place: the download helper revokes asynchronously after this test restores globals.
      URL.revokeObjectURL = originalRevoke ?? revokeObjectURL;
    }
  });

  test("keeps the form usable when the image cannot be prepared", async () => {
    setupMocks();
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: "Image is not available for this capture." } }),
    }));
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: /share image/i }));

    await waitFor(() => {
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Could not prepare the image. Try again.", { id: "capture-share" });
    });
    expect(await screen.findByRole("button", { name: /share image/i })).toBeInTheDocument();
  });

  test("treats a dismissed share sheet as a cancel without an error", async () => {
    setupMocks();
    const user = userEvent.setup();
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError")),
      configurable: true,
    });
    stubImageFetch();
    try {
      renderCapture("/captures/cap-inbox-2");
      await user.click(await screen.findByRole("button", { name: /share image/i }));

      await waitFor(() => expect(navigator.share).toHaveBeenCalledTimes(1));
      expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
      expect(await screen.findByRole("button", { name: /share image/i })).toBeInTheDocument();
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
    }
  });
});

describe("capture page share text", () => {
  function stubTextCapture() {
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        id: "cap-text-1",
        kind: "text",
        textContent: "I had to shell out for a new laptop.",
        contextText: "Talking about a surprise bill.",
        sourceTitle: "Friends",
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        imageUrl: undefined,
      },
    } as never);
  }

  test("shares an AI-ready prompt with the saved text through the system share sheet", async () => {
    setupMocks();
    const user = userEvent.setup();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    try {
      stubTextCapture();
      renderCapture("/captures/cap-text-1");
      await user.click(await screen.findByRole("button", { name: /share text/i }));

      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      const payload = share.mock.calls[0]?.[0] as { text: string };
      expect(payload.text).toContain("I had to shell out for a new laptop.");
      expect(payload.text).toContain("Talking about a surprise bill.");
      expect(payload.text).toContain("Explain the result in Indonesian");
      expect(payload.text).toContain("Return only the following four sections");
      expect(payload.text).toContain("1. Terjemahan Bahasa Indonesia");
      expect(payload.text).toContain("2. Bedah Kosakata dan Frasa Penting");
      expect(payload.text).toContain("3. Tingkat Keyakinan dan Verifikasi Kamus");
      expect(payload.text).toContain("4. Catatan Konteks");
      expect(payload.text).toContain("**Sinonim:**");
      expect(payload.text).not.toContain("screenshot");
      expect(payload.text).not.toContain("OCR");
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Text shared. Send it in your AI chat.", { id: "capture-share" });
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
    }
  });

  test("copies the prompt when the share sheet is unsupported", async () => {
    setupMocks();
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    delete (navigator as unknown as Record<string, unknown>).share;
    try {
      stubTextCapture();
      renderCapture("/captures/cap-text-1");
      await user.click(await screen.findByRole("button", { name: /share text/i }));

      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText.mock.calls[0]?.[0] as string).toContain("I had to shell out for a new laptop.");
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Sharing isn't supported here — the prompt was copied instead.", { id: "capture-share" });
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
  });

  test("treats a dismissed text share as a cancel without an error", async () => {
    setupMocks();
    const user = userEvent.setup();
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError")),
      configurable: true,
    });
    try {
      stubTextCapture();
      renderCapture("/captures/cap-text-1");
      await user.click(await screen.findByRole("button", { name: /share text/i }));

      await waitFor(() => expect(navigator.share).toHaveBeenCalledTimes(1));
      expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
      expect(await screen.findByRole("button", { name: /share text/i })).toBeInTheDocument();
    } finally {
      delete (navigator as unknown as Record<string, unknown>).share;
    }
  });

  test("does not show the text share action for image captures", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: /share text/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /share image/i })).toBeInTheDocument();
  });
});

describe("capture page save bar", () => {
  test("stays hidden until the capture has unsaved details", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    expect(screen.queryByRole("button", { name: "Save details" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "A new context" } });
    await closeCaptureDetails(user);
    expect(await screen.findByRole("button", { name: "Save details" })).toBeInTheDocument();
  });

  test("preserves the original encounter instant when another field changes", async () => {
    setupMocks();
    const encounteredAt = "2026-11-01T06:30:45.789Z";
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        encounteredAt,
        sourceOverrides: { ...inbox2.sourceOverrides, encounteredAt },
      },
    } as never);
    mockedUpdate.mockResolvedValue({ capture: inbox2 } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(context, { target: { value: "A new context" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Save details" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith(
      "cap-inbox-2",
      expect.objectContaining({ encounteredAt }),
    ));
  });

  test("shows Saving while the save request is in flight", async () => {
    setupMocks();
    let resolveSave!: (value: unknown) => void;
    mockedUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve as (value: unknown) => void; }) as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "A new context" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(await screen.findByText("Saving…")).toBeInTheDocument();

    resolveSave({ capture: { ...inbox2, contextText: "A new context" } });
    await waitFor(() => expect(screen.queryByText("Saving…")).not.toBeInTheDocument());
  });

  test("shows Save failed when the save request is rejected", async () => {
    setupMocks();
    mockedUpdate.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "A new context" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(await screen.findByText("Save failed — try again")).toBeInTheDocument();
  });

  test("keeps a curated failure out of the details save bar", async () => {
    setupMocks();
    mockedUpdate.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "A new context" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Mark curated" }));

    expect(await screen.findByText("Network error")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Draft has unsaved changes");
    expect(screen.getByRole("button", { name: "Save details" })).toBeEnabled();
    expect(screen.queryByText("Save failed — try again")).not.toBeInTheDocument();
  });

  test("hides a save failure after navigating to another capture", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    setupMocks();
    mockedUpdate.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    const router = renderCapture("/captures/cap-inbox-1?from=session&sessionId=session-1&status=inbox");

    await screen.findByText("What happened here?");
    await user.click(screen.getByRole("button", { name: "Mark curated" }));
    expect(await screen.findByText("Network error")).toBeInTheDocument();
    expect(screen.queryByText("Save failed — try again")).not.toBeInTheDocument();

    await router.navigate("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-2"));
    await waitFor(() => expect(screen.queryByText("Network error")).not.toBeInTheDocument());

    await router.navigate("/captures/cap-inbox-1?from=session&sessionId=session-1&status=inbox");
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-1"));
    expect(screen.queryByText("Network error")).not.toBeInTheDocument();
  });

  test("keeps the new capture dirty when an earlier capture finishes saving", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    setupMocks();
    let resolveSave!: (value: unknown) => void;
    mockedUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve as (value: unknown) => void; }) as never);
    const user = userEvent.setup();
    const router = renderCapture("/captures/cap-inbox-1?from=session&sessionId=session-1&status=inbox");

    await screen.findByText("What happened here?");
    await user.click(screen.getByRole("button", { name: "Mark curated" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark curated" })).toBeDisabled());

    await router.navigate("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");
    await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-inbox-2"));
    // The list placeholder renders the next capture immediately. Wait for its
    // media to commit so the click below cannot land on the previous page.
    await waitFor(() => expect(screen.getByAltText("Screenshot being curated")).toHaveAttribute("src", "https://cdn.example/cap-inbox-2-display.webp"));
    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(context, { target: { value: "Unsaved context on capture two" } });
    await closeCaptureDetails(user);

    expect(await screen.findByText("Draft has unsaved changes")).toBeInTheDocument();

    resolveSave({ capture: { ...inbox1, status: "curated" } });

    await waitFor(() => expect(screen.getByRole("button", { name: "Save details" })).toBeEnabled());
    expect(screen.getByRole("status")).toHaveTextContent("Draft has unsaved changes");
    await openCaptureDetails(user);
    expect(await screen.findByPlaceholderText("The sentence or surrounding dialogue")).toHaveValue("Unsaved context on capture two");
  });
});

describe("capture page mark curated action", () => {
  test("shows Mark curated for inbox captures and hides it once curated", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: inbox2 } as never);
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();

    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, status: "curated" as const } } as never);
    cleanup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: "Mark curated" })).not.toBeInTheDocument();
  });

  test("shows Mark curated for in-progress and archived captures", async () => {
    for (const status of ["in_progress", "archived"] as const) {
      setupMocks();
      mockedGet.mockResolvedValue({ capture: { ...inbox2, status } } as never);
      cleanup();
      renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

      await screen.findByText("What happened here?");
      expect(screen.getByRole("button", { name: "Mark curated" })).toBeInTheDocument();
      cleanup();
      vi.clearAllMocks();
    }
  });

  test("keeps a single Mark curated action when curation details open and close", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    expect(screen.getAllByRole("button", { name: "Mark curated" })).toHaveLength(1);

    await openCaptureDetails(user);
    await closeCaptureDetails(user);
    expect(screen.getByRole("button", { name: /^(edit|add) details$/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Mark curated" })).toHaveLength(1);
  });

  test("sends curated status together with unsaved form values", async () => {
    setupMocks();
    mockedUpdate.mockResolvedValue({ capture: { ...inbox2, status: "curated" as const } } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await openCaptureDetails(user);
    const context = await screen.findByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(context, { target: { value: "Unsaved context" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Mark curated" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith(
      "cap-inbox-2",
      expect.objectContaining({ status: "curated", contextText: "Unsaved context" }),
    ));
    await waitFor(() => {
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Capture marked as curated.");
    });
  });

  test("disables the action while saving and allows retry after failure", async () => {
    setupMocks();
    let resolveSave!: (value: unknown) => void;
    mockedUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve as (value: unknown) => void; }) as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    const action = screen.getByRole("button", { name: "Mark curated" });
    await user.click(action);
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark curated" })).toBeDisabled());

    resolveSave({ capture: { ...inbox2, status: "curated" as const } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark curated" })).not.toBeDisabled());

    mockedUpdate.mockRejectedValueOnce(new Error("Network error"));
    await user.click(screen.getByRole("button", { name: "Mark curated" }));
    expect(await screen.findByText("Network error")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save details" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark curated" })).not.toBeDisabled();
  });

  test("surfaces the save error next to the action when details are closed", async () => {
    setupMocks();
    mockedUpdate.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    expect(screen.getByRole("button", { name: "Add details" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark curated" }));

    expect(await screen.findByText("Network error")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark curated" })).not.toBeDisabled();
  });

  test("opens Curation details with the validation error when Mark curated is invalid", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    const sourceUrl = await screen.findByPlaceholderText("https://…");
    fireEvent.change(sourceUrl, { target: { value: "not-a-url" } });
    await closeCaptureDetails(user);
    await user.click(screen.getByRole("button", { name: "Mark curated" }));

    expect(await screen.findByRole("dialog", { name: "Curation details" })).toBeInTheDocument();
    expect(await screen.findByText("Enter a valid URL.")).toBeInTheDocument();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});

describe("capture page curation details sheet", () => {
  test("returns focus to the details button when the sheet closes", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    await closeCaptureDetails(user);

    expect(screen.getByRole("button", { name: /^(edit|add) details$/i })).toHaveFocus();
  });

  test("shows a source URL on the page and counts it as existing details", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, sourceUrl: "https://example.com/notes" } } as never);
    renderCapture("/captures/cap-inbox-2");

    const user = userEvent.setup();
    await screen.findByText("What happened here?");
    expect(screen.getByRole("button", { name: "Edit details" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show details" }));
    const dialog = await screen.findByRole("dialog", { name: "Capture details" });
    expect(within(dialog).getByText("https://example.com/notes")).toBeInTheDocument();
  });

  test("adds the previous and next subtitle cues to Context and marks the form dirty", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "money kicks",
        contextSource: "subtitle",
        subtitleStartMs: 165_000,
        subtitleEndMs: 166_000,
      },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-inbox-2", position: 2, startMs: 165_000, endMs: 166_000, text: "money kicks", kind: "image" },
      previous: [{ id: "cue-previous", position: 1, startMs: 162_000, endMs: 164_000, text: "telling you just how much money", kind: "image" }],
      next: [{ id: "cue-next", position: 3, startMs: 167_000, endMs: 169_000, text: "in, I'm buying a house right here.", kind: "image" }],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    expect(await screen.findByText("Subtitle context")).toBeInTheDocument();
    expect(screen.getByText(/This cue looks unfinished/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add previous cue" }));
    const contextField = screen.getByLabelText("Context");
    expect(contextField).toHaveValue("telling you just how much money kicks");

    await user.click(screen.getByRole("button", { name: "Add next cue" }));
    expect(contextField).toHaveValue("telling you just how much money kicks in, I'm buying a house right here.");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });

  test("advances to the next unadded cue after a tap", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "money kicks",
        contextSource: "subtitle",
        subtitleStartMs: 165_000,
        subtitleEndMs: 166_000,
      },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-inbox-2", position: 2, startMs: 165_000, endMs: 166_000, text: "money kicks", kind: "image" },
      previous: [
        { id: "cue-previous-1", position: 1, startMs: 162_000, endMs: 164_000, text: "telling you just how much money", kind: "image" },
        { id: "cue-previous-2", position: 0, startMs: 159_000, endMs: 161_000, text: "They keep", kind: "image" },
      ],
      next: [],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    expect(await screen.findByText("telling you just how much money")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add previous cue" }));
    const contextField = screen.getByLabelText("Context");
    expect(contextField).toHaveValue("telling you just how much money kicks");
    expect(screen.getByText("They keep")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add previous cue" }));
    expect(contextField).toHaveValue("They keep telling you just how much money kicks");
    expect(screen.queryByRole("button", { name: "Add previous cue" })).not.toBeInTheDocument();
  });

  test("hides a cue already in Context and warns about auto-generated captions", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        contextText: "money kicks in, I'm buying a house right here.",
        contextSource: "subtitle_auto",
        subtitleStartMs: 165_000,
        subtitleEndMs: 166_000,
      },
    } as never);
    mockedSubtitleContext.mockResolvedValue({
      source: "video",
      current: { id: "cap-inbox-2", position: 2, startMs: 165_000, endMs: 166_000, text: "money kicks", kind: "image" },
      previous: [{ id: "cue-previous", position: 1, startMs: 162_000, endMs: 164_000, text: "telling you just how much money", kind: "image" }],
      next: [{ id: "cue-next", position: 3, startMs: 167_000, endMs: 169_000, text: "money kicks in, I'm buying a house right here.", kind: "image" }],
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    expect(await screen.findByText("Subtitle context")).toBeInTheDocument();
    expect(screen.getByText(/Auto-generated captions/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add previous cue" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add next cue" })).not.toBeInTheDocument();
  });
});

describe("capture page content lifecycle", () => {
  function uploadSummaryOf(capture: Capture) {
    return {
      id: capture.id,
      status: capture.status,
      mimeType: capture.mimeType,
      byteSize: capture.byteSize,
      width: capture.width,
      height: capture.height,
      uploadedAt: capture.uploadedAt,
    };
  }

  test("replaces the image in place and shows the fresh capture image URL", async () => {
    setupMocks();
    let current: Capture = inbox2;
    mockedGet.mockImplementation(async () => ({ capture: current }) as never);
    mockedReplaceImage.mockImplementation(async () => {
      current = { ...inbox2, imageUrl: "https://cdn.example/replacement.webp" } as Capture;
      return { capture: uploadSummaryOf(current), duplicate: false };
    });
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const file = new File(["replacement"], "replacement.png", { type: "image/png" });
    fireEvent.change(within(sheet).getByTestId("replace-capture-image-input"), { target: { files: [file] } });

    await waitFor(() => expect(mockedReplaceImage).toHaveBeenCalledWith("cap-inbox-2", file));
    await waitFor(() => expect(screen.getByAltText("Screenshot being curated")).toHaveAttribute("src", "https://cdn.example/replacement.webp"));
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Image replaced.");
    expect(mockedGet.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  test("keeps the current image when the chosen file is already saved on this capture", async () => {
    setupMocks();
    mockedReplaceImage.mockResolvedValue({ capture: uploadSummaryOf(inbox2), duplicate: true });
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const callsBeforeReplace = mockedGet.mock.calls.length;
    const file = new File(["same"], "same.png", { type: "image/png" });
    fireEvent.change(within(sheet).getByTestId("replace-capture-image-input"), { target: { files: [file] } });

    await waitFor(() => expect(mockedReplaceImage).toHaveBeenCalledWith("cap-inbox-2", file));
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith("This image is already on this capture."));
    expect(mockedGet).toHaveBeenCalledTimes(callsBeforeReplace);
  });

  test("clears image content in place, offers a refill action, and uploads a new image to the same capture", async () => {
    setupMocks();
    const cleared: Capture = {
      ...inbox2,
      status: "in_progress",
      imageUrl: null,
      hasContent: false,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
    let current: Capture = inbox2;
    mockedGet.mockImplementation(async () => ({ capture: current }) as never);
    mockedClearContent.mockImplementation(async () => {
      current = cleared;
      return { capture: cleared };
    });
    mockedReplaceImage.mockImplementation(async () => {
      current = { ...cleared, hasContent: true, imageUrl: "https://cdn.example/refilled.webp", mimeType: "image/webp", byteSize: 100, width: 100, height: 50 } as Capture;
      return { capture: uploadSummaryOf(current), duplicate: false };
    });
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    await user.click(within(sheet).getByRole("button", { name: "Clear content" }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: "Clear content" }));

    await waitFor(() => expect(mockedClearContent).toHaveBeenCalledWith("cap-inbox-2"));
    await waitFor(() => expect(screen.queryByAltText("Screenshot being curated")).not.toBeInTheDocument());
    expect(screen.getByText("This capture has no image. Add a new image without losing its details or linked encounters.")).toBeInTheDocument();

    await closeCaptureDetails(user);
    await user.click(await screen.findByRole("button", { name: "Add image" }));
    const reopened = await screen.findByRole("dialog", { name: "Curation details" });
    expect(within(reopened).getByText("Content cleared. Add a new image to refill this capture.")).toBeInTheDocument();
    const file = new File(["refill"], "refill.png", { type: "image/png" });
    fireEvent.change(within(reopened).getByTestId("replace-capture-image-input"), { target: { files: [file] } });

    await waitFor(() => expect(mockedReplaceImage).toHaveBeenCalledWith("cap-inbox-2", file));
    await waitFor(() => expect(screen.getByAltText("Screenshot being curated")).toHaveAttribute("src", "https://cdn.example/refilled.webp"));
  });

  test("clears text content, then saves other details without sending an empty replacement", async () => {
    setupMocks();
    const textCapture: Capture = {
      ...makeCapture("cap-inbox-2"),
      kind: "text",
      textContent: "Saved passage.",
      imageUrl: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
    };
    const cleared: Capture = { ...textCapture, status: "in_progress", textContent: null, hasContent: false };
    let current: Capture = textCapture;
    mockedGet.mockImplementation(async () => ({ capture: current }) as never);
    mockedClearContent.mockImplementation(async () => {
      current = cleared;
      return { capture: cleared };
    });
    mockedUpdate.mockResolvedValue({ capture: { ...cleared, contextText: "Context after clearing" } } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const textField = within(sheet).getByLabelText("Text", { selector: "textarea" });
    expect(textField).toHaveValue("Saved passage.");
    await user.click(within(sheet).getByRole("button", { name: "Clear content" }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: "Clear content" }));

    await waitFor(() => expect(mockedClearContent).toHaveBeenCalledWith("cap-inbox-2"));
    await waitFor(() => expect(within(sheet).getByLabelText("Text", { selector: "textarea" })).toHaveValue(""));
    expect(within(sheet).getByText("Content cleared. Enter replacement text below to refill this capture.")).toBeInTheDocument();

    fireEvent.change(within(sheet).getByLabelText("Context"), { target: { value: "Context after clearing" } });
    await user.click(within(sheet).getByRole("button", { name: /Save changes/ }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
    const payload = mockedUpdate.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.contextText).toBe("Context after clearing");
    expect(payload).not.toHaveProperty("textContent");
  });

  test("links to the existing capture on a duplicate image error and clears the alert after closing", async () => {
    setupMocks();
    mockedReplaceImage.mockRejectedValue(new ApiError(
      409,
      "DUPLICATE_CAPTURE",
      "This image is already saved in another capture.",
      undefined,
      [{ path: "captureId", message: "cap-existing" }],
    ));
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const file = new File(["duplicate"], "duplicate.png", { type: "image/png" });
    fireEvent.change(within(sheet).getByTestId("replace-capture-image-input"), { target: { files: [file] } });

    const alert = await within(sheet).findByRole("alert");
    expect(alert).toHaveTextContent("This image is already saved in another capture.");
    const link = within(alert).getByRole("link", { name: "Open existing capture" });
    expect(link).toHaveAttribute("href", "/captures/cap-existing");
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("This image is already saved in another capture.");

    await closeCaptureDetails(user);
    const reopened = await openCaptureDetails(user);
    expect(within(reopened).queryByText("This image is already saved in another capture.")).not.toBeInTheDocument();
  });
});

describe("capture page encounter forms", () => {
  const encounter = {
    id: "encounter-1",
    captureId: "cap-inbox-2",
    termId: "term-1",
    surfaceForm: "rainy-day fund",
    meaningInContext: "Money set aside for a rainy day.",
    recognition: "unknown" as const,
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    updatedAt: "2026-09-19T12:00:00.000Z",
    term: { id: "term-1", canonicalForm: "rainy-day fund", normalizedForm: "rainy-day fund", partOfSpeech: "noun", generalNote: null },
  };

  function stubSpeech() {
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    return speak;
  }

  test("reads the form shown aloud even when its words match the term", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, encounters: [encounter] } } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Play pronunciation of “rainy-day fund”" }));
    await user.click(screen.getByRole("button", { name: "Play pronunciation of the form shown “rainy-day fund”" }));

    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "rainy-day fund", lang: "en-US" });
    expect(speak.mock.calls[1]?.[0]).toMatchObject({ text: "rainy-day fund", lang: "en-US" });
  });

  test("keeps the canonical form pronounceable when an encounter has no form shown", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, encounters: [{ ...encounter, surfaceForm: null }] } } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByText(/canonical form/i);
    expect(screen.getAllByRole("button", { name: /play pronunciation/i })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Play pronunciation of “rainy-day fund”" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "rainy-day fund", lang: "en-US" });
  });

  test("pronounces the canonical form and a different form shown side by side", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, encounters: [{ ...encounter, surfaceForm: "pat you down", term: { ...encounter.term, canonicalForm: "pat down" } }] } } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await user.click(await screen.findByRole("button", { name: "Play pronunciation of “pat down”" }));
    await user.click(screen.getByRole("button", { name: "Play pronunciation of the form shown “pat you down”" }));

    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "pat down", lang: "en-US" });
    expect(speak.mock.calls[1]?.[0]).toMatchObject({ text: "pat you down", lang: "en-US" });
  });

  test("collapses a long meaning until the reader asks for it", async () => {
    setupMocks();
    const longMeaning = Array.from({ length: 24 }, (_, index) => `Dictionary sense ${index + 1}: a long explanation that keeps going.`).join("\n\n");
    mockedGet.mockResolvedValue({ capture: { ...inbox2, encounters: [{ ...encounter, meaningInContext: longMeaning }] } } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const show = await screen.findByRole("button", { name: "Show full meaning" });
    await user.click(show);

    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show full meaning" })).not.toBeInTheDocument();
  });
});

describe("capture page subtitle extraction", () => {
  test("offers text extraction from the screenshot for image captures", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-1");

    await screen.findByText("What happened here?");
    await openCaptureDetails(user);
    expect(await screen.findByRole("button", { name: /extract from screenshot/i })).toBeInTheDocument();
  });

  test("hides text extraction for text captures", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox2,
        id: "cap-text-1",
        kind: "text",
        textContent: "Saved passage.",
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        imageUrl: undefined,
      },
    } as never);
    renderCapture("/captures/cap-text-1");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: /extract from screenshot/i })).not.toBeInTheDocument();
  });

  test("marks a subtitle frame and hides text extraction because the cue is already known", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({
      capture: {
        ...inbox1,
        id: "cap-subtitle-frame",
        contextText: "I'm Marie.",
        contextSource: "subtitle",
        subtitleStartMs: 165_120,
        subtitleEndMs: 166_120,
      },
    } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-subtitle-frame");

    await openCaptureDetails(user);
    expect(await screen.findByText("From subtitle")).toBeInTheDocument();
    expect(screen.getByText("00:02:45–00:02:46")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /extract from screenshot/i })).not.toBeInTheDocument();
  });
});

describe("capture page read aloud", () => {
  function stubSpeech() {
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class { lang = ""; rate = 0; pitch = 0; voice = null; onstart = null; onend = null; onerror = null; constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() });
    return speak;
  }

  const textCapture = {
    ...inbox2,
    id: "cap-text-1",
    kind: "text" as const,
    textContent: "Saved passage.",
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    imageUrl: undefined,
  };

  test("reads a text capture aloud", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: textCapture } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderCapture("/captures/cap-text-1");

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "Saved passage.", lang: "en-US", rate: 1 });
  });

  test("highlights the spoken word in a text capture", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: textCapture } as never);
    const speak = stubSpeech();
    const user = userEvent.setup();
    renderCapture("/captures/cap-text-1");

    await user.click(await screen.findByRole("button", { name: "Read aloud" }));
    const utterance = speak.mock.calls[0]?.[0] as { onstart?: () => void; onboundary?: (event: { name: string; charIndex: number }) => void };
    act(() => {
      utterance.onstart?.();
      utterance.onboundary?.({ name: "word", charIndex: 6 });
    });

    expect(document.querySelector("[data-read-aloud-highlight]")).toHaveTextContent("passage.");
  });

  test("does not offer read aloud for image captures", async () => {
    setupMocks();
    stubSpeech();
    renderCapture("/captures/cap-inbox-1");

    await screen.findByText("What happened here?");
    expect(screen.queryByRole("button", { name: "Read aloud" })).not.toBeInTheDocument();
  });
});

describe("capture page prefetch navigation", () => {
  function makeTextCapture(id: string, textContent: string): Capture {
    return { ...inbox1, id, kind: "text", textContent, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null, encounters: [] } as Capture;
  }

  test("renders a neighboring capture from the list while its detail is still loading", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    setupMocks();
    const first = makeTextCapture("cap-first", "First passage.");
    const second = makeTextCapture("cap-second", "Second passage.");
    mockedSessionList.mockResolvedValue({ captures: [first, second], nextCursor: null } as never);
    mockedGet.mockImplementation((id: string) => {
      if (id === first.id) return Promise.resolve({ capture: first } as never);
      if (id === second.id) return new Promise(() => undefined) as never;
      return Promise.resolve({ capture: inbox2 } as never);
    });
    const { router } = renderCaptureWithClient(`/captures/${first.id}?from=session&sessionId=session-1&status=inbox`);

    await screen.findByText("First passage.");
    await router.navigate(`/captures/${second.id}?from=session&sessionId=session-1&status=inbox`);

    expect(await screen.findByText("Second passage.")).toBeInTheDocument();
  });

  test("prefetches both neighboring captures after the current detail settles", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await screen.findByText("What happened here?");
    await waitFor(() => expect(mockedGet).toHaveBeenCalledWith("cap-inbox-1"));
    await waitFor(() => expect(mockedGet).toHaveBeenCalledWith("cap-inbox-3"));
  });

  test("prefetches the next list page when the current capture is close to the end", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");

    await waitFor(() => expect(mockedSessionList).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session-1", status: "inbox", cursor: "cursor-2" })));
  });

  test("swipes horizontally to move between captures", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const mockNavigate = setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");
    const area = await screen.findByTestId("capture-swipe-area");
    const screenshot = screen.getByRole("button", { name: "Enlarge screenshot" });

    fireEvent.touchStart(area, { touches: [{ clientX: 220, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 82 }] });
    expect(screenshot.style.transform).toBe("translate3d(-100px, 0px, 0px)");
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 84 }] });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } }));

    fireEvent.touchStart(area, { touches: [{ clientX: 120, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 220, clientY: 82 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 220, clientY: 84 }] });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-1?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } }));
  });

  test("ignores a mostly vertical drag", async () => {
    const mockNavigate = setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");
    const area = await screen.findByTestId("capture-swipe-area");
    const screenshot = screen.getByRole("button", { name: "Enlarge screenshot" });

    fireEvent.touchStart(area, { touches: [{ clientX: 200, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 190, clientY: 160 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 200 }] });

    expect(screenshot.style.transform).toBe("");
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("does not open the image viewer when the swipe ends over the screenshot", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    const mockNavigate = setupMocks();
    renderCapture("/captures/cap-inbox-2?from=session&sessionId=session-1&status=inbox");
    const area = await screen.findByTestId("capture-swipe-area");

    fireEvent.touchStart(area, { touches: [{ clientX: 220, clientY: 80 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 82 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 120, clientY: 84 }] });
    fireEvent.click(screen.getByRole("button", { name: "Enlarge screenshot" }));
    expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/captures/cap-inbox-3?from=session&sessionId=session-1&status=inbox", { state: { captureQueueStep: true } }));
  });
});

describe("capture page detail loading", () => {
  test("shows the detail error instead of the partial list row when the detail request fails", async () => {
    setupMocks();
    mockedGet.mockImplementation(async (id: string) => {
      if (id === inbox2.id) throw new Error("Detail unavailable");
      return { capture: id === inbox3.id ? inbox3 : inbox1 } as never;
    });
    renderCapture(`/captures/${inbox2.id}?from=session&sessionId=session-1&status=inbox`);

    expect(await screen.findByText("Detail unavailable")).toBeInTheDocument();
    expect(screen.queryByText("What happened here?")).not.toBeInTheDocument();
  });

  test("stops reusing a list image URL once its presign is older than the reuse window", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    setupMocks();
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const detailUrl = "https://cdn.example/cap-inbox-2-display.webp?X-Amz-Signature=detail";
    mockedSessionList.mockResolvedValue({ captures: [inbox1, inbox2], nextCursor: null } as never);
    mockedGet.mockImplementation(async (id: string) => {
      if (id === inbox2.id) return { capture: { ...inbox2, imageUrl: detailUrl } } as never;
      return { capture: inbox1 } as never;
    });
    const { router, queryClient } = renderCaptureWithClient(`/captures/${inbox1.id}?from=session&sessionId=session-1&status=inbox`);

    await waitFor(() => expect(screen.getByAltText("Screenshot being curated")).toHaveAttribute("src", inbox1.imageUrl));

    now += 11 * 60_000;
    // A list refetch (save, status change, window focus) moves the infinite
    // query's timestamp. It must not make this capture's older URL look young.
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ["captures"] }); });
    await router.navigate(`/captures/${inbox2.id}?from=session&sessionId=session-1&status=inbox`);

    await waitFor(() => expect(screen.getByAltText("Screenshot being curated")).toHaveAttribute("src", detailUrl));
  });
});

describe("capture detail keyboard shortcuts", () => {
  test("Ctrl/Cmd+E opens Curation details and prevents the browser default", async () => {
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    const notPrevented = fireEvent.keyDown(document.body, { key: "e", ctrlKey: true });

    expect(notPrevented).toBe(false);
    expect(await screen.findByRole("dialog", { name: "Curation details" })).toBeInTheDocument();
  });

  test("Ctrl/Cmd+E closes Curation details from inside a field, keeps the draft, and returns focus", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const contextField = within(sheet).getByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(contextField, { target: { value: "Draft kept after closing" } });
    contextField.focus();

    expect(fireEvent.keyDown(contextField, { key: "e", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: /^(edit|add) details$/i })).toHaveFocus());

    fireEvent.keyDown(document.body, { key: "e", ctrlKey: true });
    const reopened = await screen.findByRole("dialog", { name: "Curation details" });
    expect(within(reopened).getByPlaceholderText("The sentence or surrounding dialogue")).toHaveValue("Draft kept after closing");
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("Ctrl/Cmd+S saves Curation details from inside a field and closes the sheet", async () => {
    setupMocks();
    mockedUpdate.mockResolvedValue({ capture: { ...inbox2, contextText: "Saved with the keyboard" } } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const contextField = within(sheet).getByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(contextField, { target: { value: "Saved with the keyboard" } });
    contextField.focus();

    expect(fireEvent.keyDown(contextField, { key: "s", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith(
      "cap-inbox-2",
      expect.objectContaining({ contextText: "Saved with the keyboard" }),
    ));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument());
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Capture saved.");
  });

  test("Ctrl/Cmd+S keeps Curation details open on a validation error and focuses the invalid field", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const urlField = within(sheet).getByPlaceholderText("https://…");
    fireEvent.change(urlField, { target: { value: "not-a-url" } });
    urlField.focus();

    expect(fireEvent.keyDown(urlField, { key: "s", ctrlKey: true })).toBe(false);
    expect(await within(sheet).findByText("Enter a valid URL.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Curation details" })).toBeInTheDocument();
    await waitFor(() => expect(urlField).toHaveFocus());
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("Ctrl/Cmd+S ignores a pending save but Ctrl/Cmd+E still closes the sheet", async () => {
    setupMocks();
    let resolveSave!: (value: unknown) => void;
    mockedUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve as (value: unknown) => void; }) as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    const sheet = await openCaptureDetails(user);
    const contextField = within(sheet).getByPlaceholderText("The sentence or surrounding dialogue");
    fireEvent.change(contextField, { target: { value: "Saving slowly" } });
    contextField.focus();

    expect(fireEvent.keyDown(contextField, { key: "s", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(fireEvent.keyDown(contextField, { key: "s", ctrlKey: true })).toBe(false);
    expect(mockedUpdate).toHaveBeenCalledTimes(1);

    expect(fireEvent.keyDown(contextField, { key: "e", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument());
    await act(async () => { resolveSave({ capture: { ...inbox2, contextText: "Saving slowly" } }); });
  });

  test("Ctrl/Cmd+C marks the capture curated with unsaved form values", async () => {
    setupMocks();
    mockedUpdate.mockResolvedValue({ capture: { ...inbox2, status: "curated" as const } } as never);
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("The sentence or surrounding dialogue"), { target: { value: "Unsaved shortcut context" } });
    await closeCaptureDetails(user);
    const notPrevented = fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });

    expect(notPrevented).toBe(false);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith(
      "cap-inbox-2",
      expect.objectContaining({ status: "curated", contextText: "Unsaved shortcut context" }),
    ));
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith("Capture marked as curated."));
  });

  test("Ctrl/Cmd+C opens Curation details with the validation error when Mark curated is invalid", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await openCaptureDetails(user);
    fireEvent.change(screen.getByPlaceholderText("https://…"), { target: { value: "not-a-url" } });
    await closeCaptureDetails(user);
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });

    expect(await screen.findByRole("dialog", { name: "Curation details" })).toBeInTheDocument();
    expect(await screen.findByText("Enter a valid URL.")).toBeInTheDocument();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("leaves Ctrl+C alone when curated or when a passage is selected", async () => {
    setupMocks();
    mockedGet.mockResolvedValue({ capture: { ...inbox2, status: "curated" as const } } as never);
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    expect(fireEvent.keyDown(document.body, { key: "c", ctrlKey: true })).toBe(true);
    expect(mockedUpdate).not.toHaveBeenCalled();

    cleanup();
    setupMocks();
    renderCapture("/captures/cap-inbox-2");
    const heading = await screen.findByRole("heading", { name: "What happened here?" });
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(heading);
    selection.removeAllRanges();
    selection.addRange(range);

    expect(fireEvent.keyDown(document.body, { key: "c", ctrlKey: true })).toBe(true);
    expect(mockedUpdate).not.toHaveBeenCalled();
    selection.removeAllRanges();
  });

  test("Ctrl/Cmd+A opens Link a term even with the action rail folded and toggles it closed", async () => {
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY, "closed");
    setupMocks();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    expect(screen.queryByRole("button", { name: "Add term" })).not.toBeInTheDocument();
    expect(fireEvent.keyDown(document.body, { key: "a", ctrlKey: true })).toBe(false);

    const sheet = await screen.findByRole("dialog", { name: "Link a term" });
    expect(within(sheet).getByLabelText("Canonical term")).toBeInTheDocument();
    expect(fireEvent.keyDown(document.body, { key: "e", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "s", ctrlKey: true })).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument();

    const emptySearch = within(sheet).getByLabelText("Canonical term");
    emptySearch.focus();
    expect(fireEvent.keyDown(emptySearch, { key: "a", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Link a term" })).not.toBeInTheDocument());
  });

  test("Ctrl/Cmd+A stays native Select All while the Add term search field has text", async () => {
    setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    const sheet = await screen.findByRole("dialog", { name: "Link a term" });
    const search = within(sheet).getByLabelText("Canonical term");
    await user.type(search, "keep up");
    search.focus();

    expect(fireEvent.keyDown(search, { key: "a", ctrlKey: true })).toBe(true);
    expect(screen.getByRole("dialog", { name: "Link a term" })).toBeInTheDocument();
  });

  test("Ctrl/Cmd+D opens delete confirmation from a folded rail, cancels with D, and only deletes after confirmation", async () => {
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY, "closed");
    const mockNavigate = setupMocks();
    const user = userEvent.setup();
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    expect(screen.queryByRole("button", { name: "Delete capture" })).not.toBeInTheDocument();
    expect(fireEvent.keyDown(document.body, { key: "d", ctrlKey: true })).toBe(false);

    const dialog = await screen.findByRole("alertdialog", { name: "Delete this capture permanently?" });
    expect(mockedDelete).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(document.body, { key: "d", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("alertdialog", { name: "Delete this capture permanently?" })).not.toBeInTheDocument());
    expect(mockedDelete).not.toHaveBeenCalled();

    expect(fireEvent.keyDown(document.body, { key: "d", ctrlKey: true })).toBe(false);
    const reopened = await screen.findByRole("alertdialog", { name: "Delete this capture permanently?" });
    await user.click(within(reopened).getByRole("button", { name: "Delete permanently" }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith("cap-inbox-2"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/sessions/session-1", { replace: true }));
  });

  test("waits for capture detail to load before firing on a list placeholder", async () => {
    setupMocks();
    mockedInboxList.mockResolvedValue({ captures: [inbox1, inbox2], nextCursor: null } as never);
    let resolveCapture!: (value: unknown) => void;
    mockedGet.mockReturnValueOnce(new Promise(resolve => { resolveCapture = resolve as (value: unknown) => void; }) as never);
    renderCapture("/captures/cap-inbox-2?from=inbox&status=inbox");

    await screen.findByLabelText("Next capture");
    expect(fireEvent.keyDown(document.body, { key: "e", ctrlKey: true })).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument();

    await act(async () => { resolveCapture({ capture: inbox2 }); });
    await waitFor(() => expect(fireEvent.keyDown(document.body, { key: "e", ctrlKey: true })).toBe(false));
    expect(await screen.findByRole("dialog", { name: "Curation details" })).toBeInTheDocument();
  });

  test("stays quiet while typing in a field or while a capture mutation is pending", async () => {
    setupMocks();
    let resolveSave!: (value: unknown) => void;
    mockedUpdate.mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve as (value: unknown) => void; }) as never);
    renderCapture("/captures/cap-inbox-2");

    await screen.findByRole("heading", { name: "What happened here?" });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    expect(fireEvent.keyDown(input, { key: "e", ctrlKey: true })).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument();
    input.remove();

    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(fireEvent.keyDown(document.body, { key: "c", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "d", ctrlKey: true })).toBe(true);
    expect(mockedUpdate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog", { name: "Delete this capture permanently?" })).not.toBeInTheDocument();

    resolveSave({ capture: { ...inbox2, status: "curated" as const } });
  });
});
