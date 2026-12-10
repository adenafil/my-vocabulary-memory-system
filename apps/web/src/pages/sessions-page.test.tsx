import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SessionsPage } from "./sessions-page";
import { listSessions, setSessionPinned, updateSession } from "@/features/sessions/session-api";

vi.mock("@/features/sessions/session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/sessions/session-api")>();
  return { ...actual, listSessions: vi.fn(), setSessionPinned: vi.fn(), updateSession: vi.fn() };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedList = vi.mocked(listSessions);
const mockedSetPinned = vi.mocked(setSessionPinned);

const session = {
  id: "session-1",
  name: "Shameless night",
  sourceType: "Series",
  sourceTitle: "Shameless",
  sourceDetail: "S01E02",
  sourceUrl: null,
  encounteredAt: null,
  pinnedAt: null,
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

function renderSessions(initialEntry = "/sessions") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/sessions", Component: SessionsPage },
    { path: "/sessions/:sessionId", Component: () => <div>Detail page</div> },
  ], { initialEntries: [initialEntry] });
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("sessions page edit", () => {
  test("sets a page-specific document title", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    renderSessions();

    expect(document.title).toBe("Sessions · Wordkeep");
  });

  test("opens the edit dialog from the card without navigating", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.click(screen.getByRole("button", { name: /edit shameless night/i }));

    expect(await screen.findByText(/Fix the name or source details/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/sessions");
    expect(vi.mocked(updateSession)).not.toHaveBeenCalled();
  });
});

describe("sessions page create", () => {
  test("opens the create sheet from the new-session flag and clears it on close", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderSessions("/sessions?new=1");

    expect(await screen.findByRole("dialog", { name: "Create a Session" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(router.state.location.search).toBe(""));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Create a Session" })).not.toBeInTheDocument());
  });

  test("opens the create sheet from the page action and records the flag", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.click(screen.getByRole("button", { name: "New Session" }));

    expect(await screen.findByRole("dialog", { name: "Create a Session" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?new=1");
  });
});

describe("sessions page pin", () => {
  test("pins a card from the list", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    mockedSetPinned.mockResolvedValue({ session: { ...session, pinnedAt: "2026-09-20T12:00:00.000Z" } } as never);
    const user = userEvent.setup();
    renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.click(screen.getByRole("button", { name: "Pin Shameless night" }));

    await waitFor(() => expect(mockedSetPinned).toHaveBeenCalledWith("session-1", true));
  });

  test("shows a pinned card as pressed and unpins it", async () => {
    const pinned = { ...session, pinnedAt: "2026-09-20T12:00:00.000Z" };
    mockedList.mockResolvedValue({ sessions: [pinned], nextCursor: null } as never);
    mockedSetPinned.mockResolvedValue({ session: { ...pinned, pinnedAt: null } } as never);
    const user = userEvent.setup();
    renderSessions();

    const unpin = await screen.findByRole("button", { name: "Unpin Shameless night" });
    expect(unpin).toHaveAttribute("aria-pressed", "true");
    await user.click(unpin);

    await waitFor(() => expect(mockedSetPinned).toHaveBeenCalledWith("session-1", false));
  });
});

describe("sessions page YouTube cover", () => {
  const videoSession = {
    ...session,
    name: "Rickroll notes",
    sourceType: "YouTube",
    sourceTitle: "Never Gonna Give You Up",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  };

  test("pictures the first YouTube Session as the lead story", async () => {
    mockedList.mockResolvedValue({ sessions: [videoSession], nextCursor: null } as never);
    renderSessions();

    const heading = await screen.findByRole("heading", { name: "Rickroll notes" });
    const article = heading.closest("article")!;
    const figure = article.querySelector("figure.broadsheet-lead-figure");
    expect(figure).toBeInTheDocument();
    expect(figure).toHaveTextContent("Never Gonna Give You Up");
    expect(figure).toHaveTextContent("YouTube");
    const image = figure!.querySelector("img");
    expect(image).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveAttribute("loading", "eager");
    expect(image).toHaveAttribute("fetchpriority", "high");
    expect(article).toHaveAttribute("data-cover", "youtube");
    expect(article.querySelector(".broadsheet-lead-kicker")).toHaveTextContent("Laporan Utama");
    expect(screen.getByText(/By The Sessions Desk/)).toBeInTheDocument();
  });

  test("ghosts the still behind a secondary YouTube Session card", async () => {
    mockedList.mockResolvedValue({
      sessions: [session, { ...videoSession, id: "session-2", name: "Rickroll notes" }],
      nextCursor: null,
    } as never);
    renderSessions();

    const heading = await screen.findByRole("heading", { name: "Rickroll notes" });
    const article = heading.closest("article")!;
    expect(article.querySelector("figure.broadsheet-lead-figure")).not.toBeInTheDocument();
    const cover = article.querySelector("img.session-cover-image");
    expect(cover).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
    expect(cover).toHaveAttribute("alt", "");
    expect(article).toHaveAttribute("data-cover", "youtube");
  });

  test("leaves a non-YouTube Session without a cover", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    expect(document.querySelector(".session-cover-image")).not.toBeInTheDocument();
    expect(document.querySelector(".broadsheet-lead-image")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Shameless night" }).closest("article")).not.toHaveAttribute("data-cover");
  });
});

describe("sessions page search", () => {
  test("waits for two characters before searching", async () => {
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    const router = renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.type(screen.getByLabelText("Search sessions"), "q");

    expect(screen.getByText("Type one more character to search.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe("?q=q"));
    expect(mockedList).not.toHaveBeenCalledWith(expect.objectContaining({ query: "q" }));
    expect(screen.queryByText("Search results")).not.toBeInTheDocument();
  });

  test("searches sessions and clears the query", async () => {
    // jsdom ships its own AbortController while Request comes from Node, so
    // React Router's URL navigation rejects the jsdom signal. Use Node's
    // transferable implementation so the debounced navigation settles.
    vi.stubGlobal("AbortController", transferableAbortController().constructor);
    mockedList.mockImplementation(async (input = {}) => input.query
      ? { sessions: [secondSession], nextCursor: null } as never
      : { sessions: [session], nextCursor: null } as never);
    const user = userEvent.setup();
    renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.type(screen.getByLabelText("Search sessions"), "quiet");

    expect(await screen.findByText("Search results")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Quiet pages" })).toBeInTheDocument();
    expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ query: "quiet", limit: 50 }));

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByRole("heading", { name: "Shameless night" })).toBeInTheDocument();
  });
});

describe("sessions page load more", () => {
  test("marks the edition totals as partial while another page remains", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: "cursor-next" } as never);
    renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    const edition = screen.getByText("The edition").closest("section")!;
    expect(within(edition).getByText("Sessions").nextElementSibling).toHaveTextContent("1+");
    expect(within(edition).getByText("Captures").nextElementSibling).toHaveTextContent("2+");
    expect(within(edition).getByText("Pinned").nextElementSibling).toHaveTextContent("0+");
  });

  test("appends the next page when the load more button is clicked", async () => {
    mockedList.mockResolvedValueOnce({ sessions: [session], nextCursor: "cursor-next" } as never)
      .mockResolvedValueOnce({ sessions: [secondSession], nextCursor: null } as never);
    const user = userEvent.setup();
    renderSessions();

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.click(screen.getByRole("button", { name: "Load more sessions" }));

    expect(await screen.findByRole("heading", { name: "Quiet pages" })).toBeInTheDocument();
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

    await screen.findByRole("heading", { name: "Shameless night" });
    await waitFor(() => expect(observers).toHaveLength(1));
    const visible = observers[0]!;
    await act(async () => {
      visible.callback([{ target: visible.target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], visible.observer);
    });

    expect(await screen.findByRole("heading", { name: "Quiet pages" })).toBeInTheDocument();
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

    await screen.findByRole("heading", { name: "Shameless night" });
    await user.click(screen.getByRole("button", { name: "Load more sessions" }));

    expect(await screen.findByText("Sessions unavailable")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Quiet pages" })).toBeInTheDocument();
  });
});
