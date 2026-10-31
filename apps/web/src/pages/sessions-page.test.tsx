import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SessionsPage } from "./sessions-page";
import { listSessions, updateSession } from "@/features/sessions/session-api";

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, listSessions: vi.fn(), updateSession: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedList = vi.mocked(listSessions);

const session = {
  id: "session-1",
  name: "Shameless night",
  sourceType: "Series",
  sourceTitle: "Shameless",
  sourceDetail: "S01E02",
  sourceUrl: null,
  encounteredAt: null,
  createdAt: "2026-09-19T12:00:00.000Z",
  updatedAt: "2026-09-19T12:00:00.000Z",
  captureCount: 2,
  inboxCount: 1,
  inProgressCount: 1,
  curatedCount: 0,
  archivedCount: 0,
};

const secondSession = { ...session, id: "session-2", name: "Quiet pages", sourceTitle: "Separation" };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function renderSessions() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/sessions", Component: SessionsPage },
    { path: "/sessions/:sessionId", Component: () => <div>Detail page</div> },
  ], { initialEntries: ["/sessions"] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("sessions page edit", () => {
  test("opens the edit dialog from the card without navigating", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderSessions();

    await screen.findByText("Shameless night");
    await user.click(screen.getByRole("button", { name: /edit shameless night/i }));

    expect(await screen.findByText(/Fix the name or source details/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/sessions");
    expect(vi.mocked(updateSession)).not.toHaveBeenCalled();
  });
});

describe("sessions page load more", () => {
  test("appends the next page when the load more button is clicked", async () => {
    mockedList.mockResolvedValueOnce({ sessions: [session], nextCursor: "cursor-next" } as never)
      .mockResolvedValueOnce({ sessions: [secondSession], nextCursor: null } as never);
    const user = userEvent.setup();
    renderSessions();

    await screen.findByText("Shameless night");
    await user.click(screen.getByRole("button", { name: "Load more sessions" }));

    expect(await screen.findByText("Quiet pages")).toBeInTheDocument();
    expect(mockedList).toHaveBeenLastCalledWith({ cursor: "cursor-next" });
  });

  test("fetches the next page automatically when the sentinel scrolls into view", async () => {
    const observers: Array<{ callback: IntersectionObserverCallback; observer: IntersectionObserver; target: Element }> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(element: Element) { observers.push({ callback: this.callback, observer: this as unknown as IntersectionObserver, target: element }); }
      disconnect() {}
    });
    mockedList.mockResolvedValueOnce({ sessions: [session], nextCursor: "cursor-next" } as never)
      .mockResolvedValueOnce({ sessions: [secondSession], nextCursor: null } as never);
    renderSessions();

    await screen.findByText("Shameless night");
    await waitFor(() => expect(observers).toHaveLength(1));
    const visible = observers[0]!;
    await act(async () => {
      visible.callback([{ target: visible.target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], visible.observer);
    });

    expect(await screen.findByText("Quiet pages")).toBeInTheDocument();
    expect(mockedList).toHaveBeenLastCalledWith({ cursor: "cursor-next" });
  });

  test("clamps long titles and renders a long source detail as a two-line teaser", async () => {
    const synopsis = "In the wake of her mother's tragic death, French teenager Junie transfers to a different high school.";
    mockedList.mockResolvedValue({
      sessions: [{ ...session, name: "The Beautiful Person (2008)", sourceType: "Movie", sourceTitle: "The Beautiful Person (2008)", sourceDetail: synopsis }],
      nextCursor: null,
    } as never);
    renderSessions();

    const teaser = await screen.findByText(synopsis);
    expect(teaser).toHaveClass("line-clamp-2");
    expect(teaser).toHaveClass("font-sans");
    expect(screen.getByRole("heading", { name: "The Beautiful Person (2008)" })).toHaveClass("line-clamp-2");
    expect(screen.getByText("Movie")).toBeInTheDocument();
  });

  test("shows the failure with a retry when loading more fails", async () => {
    mockedList.mockResolvedValueOnce({ sessions: [session], nextCursor: "cursor-next" } as never)
      .mockRejectedValueOnce(new Error("Sessions unavailable"))
      .mockResolvedValueOnce({ sessions: [secondSession], nextCursor: null } as never);
    const user = userEvent.setup();
    renderSessions();

    await screen.findByText("Shameless night");
    await user.click(screen.getByRole("button", { name: "Load more sessions" }));

    expect(await screen.findByText("Sessions unavailable")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Quiet pages")).toBeInTheDocument();
  });
});
