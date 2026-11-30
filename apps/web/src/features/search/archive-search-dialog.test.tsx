import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { useState } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { listSessions } from "@/features/sessions/session-api";
import { searchTerms } from "@/features/terms/term-api";
import { ArchiveSearchDialog } from "./archive-search-dialog";
import { getRecentSearches } from "./recent-searches";

vi.mock("@/features/sessions/session-api", () => ({ listSessions: vi.fn() }));
vi.mock("@/features/terms/term-api", () => ({ searchTerms: vi.fn() }));

const mockedList = vi.mocked(listSessions);
const mockedSearchTerms = vi.mocked(searchTerms);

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
};

const term = {
  id: "term-1",
  canonicalForm: "shameless",
  normalizedForm: "shameless",
  partOfSpeech: "adjective",
};

function Layout() {
  const [open, setOpen] = useState(true);
  return <><ArchiveSearchDialog open={open} onOpenChange={setOpen} /><Outlet /></>;
}

function renderArchive() {
  // jsdom's AbortController cannot be attached to Node's Request, which React
  // Router builds during navigation.
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    path: "/",
    Component: Layout,
    children: [
      { index: true, element: <p>Home</p> },
      { path: "sessions/:id", element: <p>Session detail</p> },
      { path: "terms/:id", element: <p>Term detail</p> },
    ],
  }], { initialEntries: ["/"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

function TriggeredArchive() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open archive</button>
    {open && <ArchiveSearchDialog open onOpenChange={setOpen} />}
  </>;
}

function renderTriggeredArchive() {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", Component: TriggeredArchive }], { initialEntries: ["/"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("archive search", () => {
  test("searches stories and the lexicon after the second character", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    mockedSearchTerms.mockResolvedValue({ terms: [term] } as never);
    const user = userEvent.setup();
    renderArchive();

    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "sha");

    expect(await screen.findByText("Shameless night")).toBeInTheDocument();
    expect(await screen.findByText("shameless")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stories" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Dictionary" })).toBeInTheDocument();
    expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ query: "sha", limit: 6 }));
    expect(mockedSearchTerms).toHaveBeenCalledWith("sha", expect.anything());
  });

  test("does not query until the query has two characters", async () => {
    const user = userEvent.setup();
    renderArchive();

    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "s");
    await waitFor(() => expect(mockedList).not.toHaveBeenCalled());
    expect(mockedSearchTerms).not.toHaveBeenCalled();
  });

  test("opens a story, closes the dialog, and remembers the query", async () => {
    mockedList.mockResolvedValue({ sessions: [session], nextCursor: null } as never);
    mockedSearchTerms.mockResolvedValue({ terms: [] } as never);
    const user = userEvent.setup();
    const router = renderArchive();

    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "sha");
    await user.click(await screen.findByRole("button", { name: /Shameless night/ }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/sessions/session-1"));
    expect(screen.getByText("Session detail")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox", { name: "Search the archive" })).not.toBeInTheDocument();
    expect(getRecentSearches()).toEqual(["sha"]);
  });

  test("shows recent searches before a query", () => {
    window.localStorage.setItem("wordkeep-recent-searches", JSON.stringify(["annotation", "lexicon"]));
    renderArchive();

    expect(screen.getByRole("heading", { name: "Recent searches" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /annotation/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The Lexicon" })).toHaveAttribute("href", "/terms");
  });

  test("returns focus to its trigger after Escape", async () => {
    const user = userEvent.setup();
    renderTriggeredArchive();
    const trigger = screen.getByRole("button", { name: "Open archive" });

    await user.click(trigger);
    const searchbox = await screen.findByRole("searchbox", { name: "Search the archive" });
    await waitFor(() => expect(searchbox).toHaveFocus());

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("searchbox", { name: "Search the archive" })).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
