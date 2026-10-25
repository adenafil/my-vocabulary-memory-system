import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { api } from "@/lib/api-client";
import { AppShell } from "./app-shell";

vi.mock("@/features/pwa/install-button", () => ({ InstallButton: () => null }));
vi.mock("@/features/pwa/offline-banner", () => ({ OfflineBanner: () => <p role="status">You are offline</p> }));
vi.mock("@/features/notifications/review-cards-menu", () => ({
  ReviewCardsMenu: () => <button type="button" aria-label="Review cards: On" />,
}));
vi.mock("@/features/shortcuts/shortcut-help-dialog", () => ({ ShortcutHelpDialog: () => null }));
vi.mock("@/lib/api-client", () => ({ api: vi.fn() }));

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderShell(path = "/inbox") {
  vi.mocked(api).mockResolvedValue({ defaultWorkspace: "sessions" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    Component: AppShell,
    children: [{ path, element: <p>{path} page</p> }],
  }], { initialEntries: [path] });
  render(<QueryClientProvider client={client}><ThemeProvider><RouterProvider router={router} /></ThemeProvider></QueryClientProvider>);
  return screen.getByRole("banner");
}

test("keeps desktop workspace navigation available on Moments", () => {
  const header = renderShell("/moments");

  expect(header).toHaveClass("hidden", "md:block");
  expect(header).toContainElement(screen.getByRole("link", { name: "Wordkeep home" }));
  expect(header).toContainElement(screen.getAllByRole("link", { name: "Inbox" })[0]!);
  expect(header.querySelector(".scroll-progress")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("You are offline");
  expect(screen.getByText("/moments page")).toBeInTheDocument();
});

test("orders primary navigation and keeps the default-page toggle out of the bar", () => {
  const header = renderShell("/inbox");
  const nav = within(header).getByRole("navigation", { name: "Workspace" });

  expect(within(nav).getAllByRole("link").map(link => link.textContent)).toEqual(["Sessions", "Inbox", "Terms", "Review", "Stats"]);
  expect(within(nav).getByRole("link", { name: "Inbox" })).toHaveAttribute("aria-current", "page");
  expect(within(header).getByRole("button", { name: "Review cards: On" })).toBeInTheDocument();
  expect(within(header).queryByText(/Default:/i)).not.toBeInTheDocument();
  expect(within(header).getByText("Your words, your pace.")).toBeInTheDocument();
});

test("keeps start-page and sign-out actions in the account menu", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const header = renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(within(header).getByRole("button", { name: "Account and preferences" }));

  expect(await screen.findByRole("group", { name: "Start page" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sessions" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
});
