import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CaptureSession } from "@/types/api";
import { SessionCombobox } from "./session-combobox";
import { getSession, listSessions } from "./session-api";

vi.mock("./session-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session-api")>();
  return { ...actual, getSession: vi.fn(), listSessions: vi.fn() };
});

const mockedGetSession = vi.mocked(getSession);
const mockedListSessions = vi.mocked(listSessions);

const shameless: CaptureSession = {
  id: "session-1",
  name: "Shameless · S01E02",
  sourceType: "Series",
  sourceTitle: "Shameless",
  sourceDetail: "S01E02",
  sourceUrl: null,
  encounteredAt: null,
  pinnedAt: null,
  createdAt: "2026-09-19T12:00:00.000Z",
  updatedAt: "2026-09-19T12:00:00.000Z",
  captureCount: 4,
};
const atomic: CaptureSession = {
  id: "session-2",
  name: "Atomic Habits",
  sourceType: "Book",
  sourceTitle: "Atomic Habits",
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  pinnedAt: null,
  createdAt: "2026-09-18T12:00:00.000Z",
  updatedAt: "2026-09-18T12:00:00.000Z",
  captureCount: 1,
};
const shamelessNext: CaptureSession = {
  ...shameless,
  id: "session-3",
  name: "Shameless · S01E03",
  sourceDetail: "S01E03",
};

beforeEach(() => {
  mockedGetSession.mockResolvedValue({ session: shameless } as never);
  mockedListSessions.mockImplementation(async (input = {}) => {
    if (!input.query) return { sessions: [shameless, atomic], nextCursor: null } as never;
    const normalized = input.query.toLocaleLowerCase("en-US");
    return {
      sessions: [shameless, atomic, shamelessNext].filter(session => [session.name, session.sourceTitle]
        .some(value => value?.toLocaleLowerCase("en-US").includes(normalized))),
      nextCursor: null,
    } as never;
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderCombobox({ value = null, onChange = vi.fn() }: { value?: string | null; onChange?: (value: string | null) => void } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><SessionCombobox value={value} onChange={onChange} /></QueryClientProvider>);
  return onChange;
}

describe("session combobox", () => {
  test("shows recent sessions and selects one", async () => {
    const user = userEvent.setup();
    const onChange = renderCombobox();

    await user.click(screen.getByRole("button", { name: /Session: No Session/ }));
    expect(await screen.findByText("Recent sessions")).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: /shameless · s01e02/i })).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: /atomic habits/i }));
    expect(onChange).toHaveBeenCalledWith("session-2");
  });

  test("labels pinned sessions and keeps them at the top of the recent list", async () => {
    const pinned = { ...atomic, pinnedAt: "2026-09-20T12:00:00.000Z" };
    mockedListSessions.mockResolvedValue({ sessions: [pinned, shameless], nextCursor: null } as never);
    const user = userEvent.setup();
    renderCombobox();

    await user.click(screen.getByRole("button", { name: /Session: No Session/ }));

    expect(await screen.findByText("Pinned & recent")).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[1]).toHaveTextContent("Atomic Habits");
    expect(within(options[1]!).getByRole("img", { name: "Pinned" })).toBeInTheDocument();
    expect(within(options[2]!).queryByRole("img", { name: "Pinned" })).not.toBeInTheDocument();
  });

  test("searches by name and selects a matching session", async () => {
    const user = userEvent.setup();
    const onChange = renderCombobox();

    await user.click(screen.getByRole("button", { name: /Session: No Session/ }));
    const search = screen.getByRole("combobox", { name: "Search sessions" });
    await user.type(search, "shameless");

    await waitFor(() => {
      expect(mockedListSessions).toHaveBeenCalledWith(expect.objectContaining({ query: "shameless", limit: 20 }));
    });
    const result = await screen.findByRole("option", { name: /shameless · s01e03/i });
    expect(screen.getByText("Search results")).toBeInTheDocument();

    await user.click(result);
    expect(onChange).toHaveBeenCalledWith("session-3");
  });

  test("pins the current session when it is not in the search results", async () => {
    const user = userEvent.setup();
    renderCombobox({ value: "session-1" });

    await user.click(await screen.findByRole("button", { name: /shameless · s01e02/i }));
    const search = screen.getByRole("combobox", { name: "Search sessions" });
    await user.type(search, "atomic");

    expect(await screen.findByRole("option", { name: /atomic habits/i })).toBeInTheDocument();
    const current = screen.getByRole("option", { name: /shameless · s01e02/i });
    expect(current).toHaveAttribute("aria-selected", "true");
  });

  test("detaches with No Session", async () => {
    const user = userEvent.setup();
    const onChange = renderCombobox({ value: "session-1" });

    await user.click(await screen.findByRole("button", { name: /shameless · s01e02/i }));
    await user.click(screen.getByRole("option", { name: /no session/i }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  test("navigates options with the keyboard without submitting the form", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(event => event.preventDefault());
    const onChange = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><form onSubmit={onSubmit}><SessionCombobox value={null} onChange={onChange} /></form></QueryClientProvider>);

    await user.click(screen.getByRole("button", { name: /Session: No Session/ }));
    const search = screen.getByRole("combobox", { name: "Search sessions" });
    await user.type(search, "atomic");
    await screen.findByRole("option", { name: /atomic habits/i });

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("session-2");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("ignores Enter while an IME is composing", async () => {
    const user = userEvent.setup();
    const onChange = renderCombobox();

    await user.click(screen.getByRole("button", { name: /Session: No Session/ }));
    const search = screen.getByRole("combobox", { name: "Search sessions" });
    await user.type(search, "atomic");
    await screen.findByRole("option", { name: /atomic habits/i });

    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter", keyCode: 229, isComposing: true });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Search sessions" })).toBeInTheDocument();
  });
});
