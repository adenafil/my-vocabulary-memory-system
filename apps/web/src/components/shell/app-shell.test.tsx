import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { api } from "@/lib/api-client";
import type { DefaultWorkspace } from "@/types/api";
import { AppShell } from "./app-shell";
import { useCaptureSelectionChrome } from "./capture-selection-mode";

vi.mock("@/features/pwa/install-button", () => ({ InstallButton: () => null }));
vi.mock("@/features/pwa/install-banner", () => ({ InstallBanner: () => null }));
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

function setDocumentScroll(scrollTop: number) {
  const scroller = document.scrollingElement ?? document.documentElement;
  Object.defineProperty(window, "scrollY", { configurable: true, value: scrollTop });
  Object.defineProperty(scroller, "scrollTop", { configurable: true, value: scrollTop });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2000 });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 1000 });
}

function scrollDocumentTo(scrollTop: number) {
  setDocumentScroll(scrollTop);
  window.dispatchEvent(new Event("scroll"));
}

beforeEach(() => {
  setDocumentScroll(0);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-scroll-root]").forEach(node => node.remove());
  vi.unstubAllGlobals();
});

function renderShell(path = "/inbox", defaultWorkspace: DefaultWorkspace = "sessions", element?: ReactNode) {
  vi.mocked(api).mockImplementation(async (_path, init) => {
    const request = init?.body ? JSON.parse(String(init.body)) as { defaultWorkspace?: DefaultWorkspace } : undefined;
    return { defaultWorkspace: request?.defaultWorkspace ?? defaultWorkspace, reviewDailyGoal: 60 } as never;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    Component: AppShell,
    children: [{ path, element: element ?? <p>{path} page</p> }],
  }], { initialEntries: [path] });
  render(<QueryClientProvider client={client}><ThemeProvider><RouterProvider router={router} /></ThemeProvider></QueryClientProvider>);
  return screen.getByRole("banner");
}

function getBottomNav() {
  // Query by attribute: once selection mode marks the pill aria-hidden, role
  // queries drop it from the accessibility tree on purpose.
  const nav = Array.from(document.querySelectorAll('nav[aria-label="Workspace"]')).find(element => !element.closest("header"));
  if (!nav) throw new Error("Bottom navigation was not rendered");
  return nav;
}

function SelectionRoute() {
  useCaptureSelectionChrome(true);
  return <p>selecting page</p>;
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

test("offers every workspace as a start page and saves the chosen one", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const header = renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(within(header).getByRole("button", { name: "Account and preferences" }));

  const group = await screen.findByRole("group", { name: "Start page" });
  expect(within(group).getAllByRole("button").map(button => button.textContent)).toEqual(["Sessions", "Inbox", "Terms", "Review", "Stats"]);
  expect(within(group).getByRole("button", { name: "Sessions" })).toHaveAttribute("aria-pressed", "true");

  await user.click(within(group).getByRole("button", { name: "Stats" }));

  await waitFor(() => expect(vi.mocked(api)).toHaveBeenCalledWith("/api/v1/me/preferences", {
    method: "PATCH",
    body: JSON.stringify({ defaultWorkspace: "stats" }),
  }));
  expect(within(group).getByRole("button", { name: "Stats" })).toHaveAttribute("aria-pressed", "true");
  expect(within(group).getByRole("button", { name: "Sessions" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
});

test("opens the Termux API keys dialog from the account popover", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const header = renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(within(header).getByRole("button", { name: "Account and preferences" }));
  await user.click(await screen.findByRole("button", { name: "Termux API keys" }));

  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("heading", { name: "Termux API keys" })).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Create key" })).toBeInTheDocument();
  expect(within(dialog).getByText(/No API keys yet/)).toBeInTheDocument();
});

test("slides the shell chrome away while reading down and restores it on the way up", async () => {
  const header = renderShell("/inbox");
  const bottomNav = getBottomNav();
  expect(header).toHaveAttribute("data-hidden", "false");
  expect(bottomNav).toHaveAttribute("data-hidden", "false");
  expect(bottomNav).toHaveClass("app-bottom-bar");

  scrollDocumentTo(320);
  await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));
  expect(bottomNav).toHaveAttribute("data-hidden", "true");

  scrollDocumentTo(310);
  await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  expect(bottomNav).toHaveAttribute("data-hidden", "false");
});

test("always keeps the shell chrome near the top of the page", async () => {
  const header = renderShell("/inbox");
  const bottomNav = getBottomNav();

  scrollDocumentTo(500);
  await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));
  expect(bottomNav).toHaveAttribute("data-hidden", "true");

  scrollDocumentTo(12);
  await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  expect(bottomNav).toHaveAttribute("data-hidden", "false");
});

test("keeps the shell chrome in place on the full-height Moments shell", async () => {
  const header = renderShell("/moments");
  const bottomNav = getBottomNav();

  scrollDocumentTo(320);
  scrollDocumentTo(640);

  expect(header).toHaveAttribute("data-hidden", "false");
  expect(bottomNav).toHaveAttribute("data-hidden", "false");
  expect(bottomNav).not.toHaveClass("app-bottom-bar");
});

test("moves the workspace pill aside while a capture selection is active", async () => {
  renderShell("/inbox", "sessions", <SelectionRoute />);
  const bottomNav = getBottomNav();

  await waitFor(() => expect(bottomNav).toHaveAttribute("data-selection-hidden", "true"));
  expect(bottomNav).toHaveAttribute("aria-hidden", "true");
  expect(bottomNav).toHaveAttribute("inert");
});
