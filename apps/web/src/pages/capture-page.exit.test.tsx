import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, type InitialEntry } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChromeVisibilityProvider } from "@/components/shell/chrome-visibility";
import { deleteCapture, getCapture, listCaptures, listSessionCaptures } from "@/features/captures/capture-api";
import { getSession, listSessions } from "@/features/sessions/session-api";
import type { Capture, CaptureSession } from "@/types/api";
import { CapturePage } from "./capture-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return {
    ...actual,
    getCapture: vi.fn(),
    listCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    listSessionCaptures: vi.fn(async () => ({ captures: [], nextCursor: null })),
    deleteCapture: vi.fn(async () => undefined),
  };
});

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return {
    ...actual,
    getSession: vi.fn(),
    listSessions: vi.fn(async () => ({ sessions: [], nextCursor: null })),
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedGet = vi.mocked(getCapture);
const mockedListInbox = vi.mocked(listCaptures);
const mockedListSession = vi.mocked(listSessionCaptures);
const mockedDelete = vi.mocked(deleteCapture);
const mockedGetSession = vi.mocked(getSession);
const mockedListSessions = vi.mocked(listSessions);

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

function makeCapture(id: string): Capture {
  return {
    id,
    status: "in_progress",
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
    sessionName: "Test Session",
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

const captures = [makeCapture("cap-1"), makeCapture("cap-2"), makeCapture("cap-3")];
const capturesById = new Map(captures.map(capture => [capture.id, capture]));
let deletedIds = new Set<string>();

const inboxListUrl = "/inbox?status=in_progress&sort=random&seed=seed-123&q=chatty";
const inboxCaptureSearch = "?from=inbox&status=in_progress&sort=random&seed=seed-123&q=chatty";
const sessionListUrl = "/sessions/session-1?status=in_progress&sort=random&seed=seed-123&q=Fancy+School";
const sessionCaptureSearch = "?from=session&sessionId=session-1&status=in_progress&sort=random&seed=seed-123&q=Fancy%20School";

function CapturePageWithChrome() {
  return <ChromeVisibilityProvider enabled><CapturePage /></ChromeVisibilityProvider>;
}

function renderCaptureRouter(initialEntries: InitialEntry[], initialIndex = initialEntries.length - 1) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/inbox", element: <p>Inbox list</p> },
    { path: "/sessions/:sessionId", element: <p>Session list</p> },
    { path: "/moments", element: <p>Moments feed</p> },
    { path: "/captures/:captureId", Component: CapturePageWithChrome },
  ], { initialEntries, initialIndex });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

function stubMobileViewport() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 1023.98px)",
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  deletedIds = new Set();
  window.history.replaceState({ idx: 1 }, "", window.location.pathname);
  mockedGet.mockImplementation(async (id: string) => ({ capture: capturesById.get(id) ?? captures[0] }) as never);
  mockedListInbox.mockImplementation(async () => ({
    captures: captures.filter(capture => !deletedIds.has(capture.id)),
    nextCursor: null,
  }) as never);
  mockedListSession.mockImplementation(async () => ({
    captures: captures.filter(capture => !deletedIds.has(capture.id)),
    nextCursor: null,
  }) as never);
  mockedDelete.mockImplementation(async (id: string) => {
    deletedIds.add(id);
  });
  mockedGetSession.mockResolvedValue({ session: testSession } as never);
  mockedListSessions.mockResolvedValue({ sessions: [], nextCursor: null } as never);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", window.location.pathname);
  window.localStorage.clear();
});

test("hides Exit on the initially opened capture from Inbox and Session", async () => {
  renderCaptureRouter([inboxListUrl, `/captures/cap-2${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  cleanup();
  renderCaptureRouter([sessionListUrl, `/captures/cap-2${sessionCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();
});

test("shows Exit after Next and returns to the originating Inbox list with filters intact", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(router.state.location.state).toEqual({ captureQueueStep: true });

  const back = screen.getByRole("button", { name: "Back" });
  const exit = await screen.findByRole("button", { name: "Exit" });
  expect(exit.previousElementSibling).toBe(back);

  await user.click(exit);
  await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
  expect(router.state.location.search).toBe("?status=in_progress&sort=random&seed=seed-123&q=chatty");
  expect(screen.getByText("Inbox list")).toBeInTheDocument();
});

test("shows Exit after Previous and returns to the originating Session list with filters intact", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([sessionListUrl, `/captures/cap-3${sessionCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  await user.click(await screen.findByLabelText("Previous capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(router.state.location.state).toEqual({ captureQueueStep: true });
  expect(mockedListSession).toHaveBeenCalledWith(expect.objectContaining({
    sessionId: "session-1",
    status: "in_progress",
    sort: "random",
    seed: "seed-123",
    query: "Fancy School",
  }));

  await user.click(await screen.findByRole("button", { name: "Exit" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/sessions/session-1"));
  expect(router.state.location.search).toBe("?status=in_progress&sort=random&seed=seed-123&q=Fancy+School");
  expect(screen.getByText("Session list")).toBeInTheDocument();
});

test("shows Exit after viewer navigation moves to another capture", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-2${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  await user.click(await screen.findByRole("button", { name: "Enlarge screenshot" }));
  expect(screen.getByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Next image" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-3"));
  expect(router.state.location.state).toEqual({ captureQueueStep: true });

  await user.click(screen.getByRole("button", { name: "Close image viewer" }));
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();
});

test("keeps Back as history navigation, hides Exit on the entry capture, and restores it on Forward", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-1"));
  expect(router.state.location.search).toBe(inboxCaptureSearch);
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  await router.navigate(1);
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();
});

test("keeps the queue-step flag across a remount/reload", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  const { pathname, search, state } = router.state.location;
  expect(state).toEqual({ captureQueueStep: true });

  cleanup();
  const reloaded = renderCaptureRouter([{ pathname, search, state }]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(reloaded.state.location.pathname).toBe("/captures/cap-2");
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();
});

test("never shows Exit for Moments or direct-link captures even when the flag is present", async () => {
  renderCaptureRouter([{
    pathname: "/captures/cap-2",
    search: "?from=moments&sort=random&seed=seed-123&captureId=cap-2",
    state: { captureQueueStep: true },
  }]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();

  cleanup();
  renderCaptureRouter([{ pathname: "/captures/cap-2", state: { captureQueueStep: true } }]);
  await screen.findByRole("heading", { name: "What happened here?" });
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Exit" })).not.toBeInTheDocument();
});

test("keeps the unsaved-changes confirmation when leaving with Exit", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();

  let trigger = screen.queryByRole("button", { name: /^(edit|add) details$/i });
  if (!trigger) {
    await user.click(screen.getByRole("button", { name: "Capture actions" }));
    trigger = await screen.findByRole("button", { name: /^(edit|add) details$/i });
  }
  await user.click(trigger);
  const details = await screen.findByRole("dialog", { name: "Curation details" });
  const context = await within(details).findByPlaceholderText("The sentence or surrounding dialogue");
  await user.type(context, "Unsaved note");
  await user.click(screen.getByRole("button", { name: "Close details" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Curation details" })).not.toBeInTheDocument());

  await user.click(screen.getByRole("button", { name: "Exit" }));
  const confirm = await screen.findByRole("alertdialog");
  expect(within(confirm).getByText("Leave with unsaved changes?")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/captures/cap-2");

  await user.click(within(confirm).getByRole("button", { name: "Keep editing" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(router.state.location.pathname).toBe("/captures/cap-2");
  expect(screen.getByRole("button", { name: "Exit" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Exit" }));
  const confirmAgain = await screen.findByRole("alertdialog");
  await user.click(within(confirmAgain).getByRole("button", { name: "Discard and leave" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
  expect(router.state.location.search).toBe("?status=in_progress&sort=random&seed=seed-123&q=chatty");
});

test("keeps Exit beside Back in the collapsed mobile stage bar", async () => {
  stubMobileViewport();
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  await user.click(await screen.findByRole("button", { name: "Hide capture" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument());

  const back = screen.getByRole("button", { name: "Back" });
  const exit = screen.getByRole("button", { name: "Exit" });
  const show = screen.getByRole("button", { name: "Show capture" });
  expect(exit.previousElementSibling).toBe(back);
  expect(back.parentElement).toContainElement(exit);
  expect(back.parentElement?.parentElement).toContainElement(show);
  expect(back.parentElement).toHaveClass("flex-wrap");
  expect(back.parentElement?.parentElement).toHaveClass("flex-wrap");

  await user.click(exit);
  await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
});

test("preserves the queue-step flag when Delete replaces the entry with the next capture", async () => {
  const user = userEvent.setup();
  const router = renderCaptureRouter([inboxListUrl, `/captures/cap-1${inboxCaptureSearch}`]);
  await screen.findByRole("heading", { name: "What happened here?" });

  await user.click(await screen.findByLabelText("Next capture"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-2"));
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();

  if (!screen.queryByRole("button", { name: "Delete capture" })) {
    await user.click(screen.getByRole("button", { name: "Capture actions" }));
  }
  await user.click(await screen.findByRole("button", { name: "Delete capture" }));
  await user.click(await screen.findByRole("button", { name: "Delete permanently" }));

  await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith("cap-2"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/captures/cap-3"));
  expect(router.state.location.state).toEqual({ captureQueueStep: true });
  expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();
});
