import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { api } from "@/lib/api-client";
import { AppShell } from "./app-shell";

vi.mock("@/features/pwa/install-button", () => ({ InstallButton: () => null }));
vi.mock("@/features/pwa/offline-banner", () => ({ OfflineBanner: () => <p role="status">You are offline</p> }));
vi.mock("@/features/shortcuts/shortcut-help-dialog", () => ({ ShortcutHelpDialog: () => null }));
vi.mock("@/lib/api-client", () => ({ api: vi.fn() }));

afterEach(cleanup);

test("keeps desktop workspace navigation available on Moments", () => {
  vi.mocked(api).mockResolvedValue({ defaultWorkspace: "sessions" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    Component: AppShell,
    children: [{ path: "/moments", element: <p>Moments feed</p> }],
  }], { initialEntries: ["/moments"] });
  render(<QueryClientProvider client={client}><ThemeProvider><RouterProvider router={router} /></ThemeProvider></QueryClientProvider>);

  const header = screen.getByRole("banner");
  expect(header).toHaveClass("hidden", "md:block");
  expect(header).toContainElement(screen.getByRole("link", { name: "Wordkeep home" }));
  expect(header).toContainElement(screen.getAllByRole("link", { name: "Inbox" })[0]!);
  expect(header.querySelector(".scroll-progress")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("You are offline");
  expect(screen.getByText("Moments feed")).toBeInTheDocument();
});
