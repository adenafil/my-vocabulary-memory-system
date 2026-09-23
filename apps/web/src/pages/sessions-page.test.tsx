import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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
    mockedList.mockResolvedValue({ sessions: [session] } as never);
    const user = userEvent.setup();
    const router = renderSessions();

    await screen.findByText("Shameless night");
    await user.click(screen.getByRole("button", { name: /edit shameless night/i }));

    expect(await screen.findByText(/Fix the name or source details/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/sessions");
    expect(vi.mocked(updateSession)).not.toHaveBeenCalled();
  });
});
