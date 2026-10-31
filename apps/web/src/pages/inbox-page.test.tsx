import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { deleteCaptures, getCaptureCounts, listCaptures } from "@/features/captures/capture-api";
import { InboxPage } from "./inbox-page";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, deleteCaptures: vi.fn(), getCaptureCounts: vi.fn(), listCaptures: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedList = vi.mocked(listCaptures);
const mockedCounts = vi.mocked(getCaptureCounts);
const mockedDelete = vi.mocked(deleteCaptures);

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

function setupMocks() {
  mockedCounts.mockResolvedValue({ total: 1, byStatus: { inbox: 1, in_progress: 0, curated: 0, archived: 0 } } as never);
  mockedList.mockResolvedValue({ captures: [makeCapture("cap-1")], nextCursor: null } as never);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function renderInbox(initialEntry: string) {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/inbox", Component: InboxPage }], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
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

  test("counts multiple selected captures in the bar and the dialog", async () => {
    mockedCounts.mockResolvedValue({ total: 2, byStatus: { inbox: 2, in_progress: 0, curated: 0, archived: 0 } } as never);
    mockedList.mockResolvedValue({ captures: [makeCapture("cap-1"), makeCapture("cap-2")], nextCursor: null } as never);
    const user = userEvent.setup();
    renderInbox("/inbox");

    const links = await screen.findAllByRole("link", { name: /hello/i });
    fireEvent.pointerDown(links[0]!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    const toolbar = await screen.findByRole("toolbar", { name: "Capture selection" }, { timeout: 1500 });

    await user.click(document.getElementById("capture-cap-2")!);
    expect(within(toolbar).getByRole("status")).toHaveAccessibleName("2 selected");

    await user.click(within(toolbar).getByRole("button", { name: "Delete 2 selected captures" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Permanently delete 2 captures?")).toBeInTheDocument();
  });
});
