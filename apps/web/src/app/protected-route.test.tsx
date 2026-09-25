import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { transferableAbortController } from "node:util";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { ProtectedRoute } from "./protected-route";

const controller = vi.hoisted(() => ({ mode: "offline" as "offline" | "unauthorized" | "ok" }));

vi.mock("@/features/auth/auth", () => ({
  sessionQuery: {
    queryKey: ["session"],
    queryFn: () => {
      if (controller.mode === "offline") return Promise.reject(new TypeError("Failed to fetch"));
      if (controller.mode === "unauthorized") return Promise.reject(new ApiError(401, "UNAUTHORIZED", "No session."));
      return Promise.resolve({ user: { id: "user-1", username: "owner" } });
    },
    retry: false,
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function renderProtected(initialEntry: string) {
  vi.stubGlobal("AbortController", transferableAbortController().constructor);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        Component: ProtectedRoute,
        children: [{ path: "/share", Component: () => <p>Share page</p> }],
      },
      { path: "/login", Component: () => <p>Login page</p> },
    ],
    { initialEntries: [initialEntry] },
  );
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe("protected route", () => {
  test("shows an offline state without protected details when the session request fails", async () => {
    controller.mode = "offline";
    renderProtected("/share?received=2");
    expect(await screen.findByRole("heading", { name: /you appear to be offline/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry connection/i })).toBeInTheDocument();
    // Generic reassurance only: no filenames or file contents leak here.
    expect(screen.queryByText(/share page/i)).not.toBeInTheDocument();
  });

  test("retries the session and opens the original destination once back", async () => {
    controller.mode = "offline";
    renderProtected("/share?received=2");
    await screen.findByRole("button", { name: /retry connection/i });
    controller.mode = "ok";
    await userEvent.click(screen.getByRole("button", { name: /retry connection/i }));
    expect(await screen.findByText("Share page")).toBeInTheDocument();
  });

  test("keeps real 401 responses on the login path", async () => {
    controller.mode = "unauthorized";
    const router = renderProtected("/share?received=2");
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toContain("next=");
  });
});
