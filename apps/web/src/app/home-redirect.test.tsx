import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "@/lib/api-client";
import type { DefaultWorkspace } from "@/types/api";
import { HomeRedirect } from "./home-redirect";

vi.mock("@/lib/api-client", () => ({ api: vi.fn() }));

const destinations: Array<{ workspace: DefaultWorkspace; path: string; label: string }> = [
  { workspace: "sessions", path: "/sessions", label: "Sessions" },
  { workspace: "inbox", path: "/inbox", label: "Inbox" },
  { workspace: "terms", path: "/terms", label: "Terms" },
  { workspace: "review", path: "/review", label: "Review" },
  { workspace: "stats", path: "/stats", label: "Stats" },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function renderHome(workspace?: DefaultWorkspace) {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  vi.mocked(api).mockResolvedValue((workspace ? { defaultWorkspace: workspace, reviewDailyGoal: 60, reviewIntervalDays: 7 } : {}) as never);
  const router = createMemoryRouter([
    { path: "/", element: <HomeRedirect /> },
    ...destinations.map(destination => ({ path: destination.path, element: <p>{destination.label} page</p> })),
  ], { initialEntries: ["/"] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("home redirect", () => {
  test.each(destinations)("opens $label for the $workspace start page", async ({ workspace, path, label }) => {
    const router = renderHome(workspace);
    expect(await screen.findByText(`${label} page`)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
  });

  test("falls back to Sessions when the preference is unavailable", async () => {
    const router = renderHome();
    expect(await screen.findByText("Sessions page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/sessions");
  });
});
