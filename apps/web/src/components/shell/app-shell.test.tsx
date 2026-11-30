import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { InstallPromptProvider } from "@/features/pwa/install-prompt";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { AppShell } from "./app-shell";
import { useCaptureSelectionChrome } from "./capture-selection-mode";

vi.mock("@/features/pwa/install-button", () => ({ InstallButton: () => null }));
vi.mock("@/features/pwa/install-banner", () => ({ InstallBanner: () => null }));
vi.mock("@/features/pwa/offline-banner", () => ({ OfflineBanner: () => <p role="status">You are offline</p> }));
vi.mock("@/features/shortcuts/shortcut-help-dialog", () => ({ ShortcutHelpDialog: () => null }));
vi.mock("@/features/search/archive-search-dialog", () => ({ ArchiveSearchDialog: ({ open }: { open: boolean }) => open ? <div role="dialog" aria-label="Search the archive"><input aria-label="Search the archive" /></div> : null }));

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function stubStandalone(matches = true) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches && query === "(display-mode: standalone)",
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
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
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

function renderRoute(path: string, element?: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    Component: AppShell,
    children: [{ path, element: element ?? <p>{path} page</p> }],
  }], { initialEntries: [path] });
  render(<QueryClientProvider client={client}><ThemeProvider><InstallPromptProvider><RouterProvider router={router} /></InstallPromptProvider></ThemeProvider></QueryClientProvider>);
}

function renderShell(path = "/inbox", element?: ReactNode) {
  renderRoute(path, element);
  return screen.getByRole("banner");
}

function getBottomNav() {
  // Query by attribute: once selection mode marks the pill aria-hidden, role
  // queries drop it from the accessibility tree on purpose.
  const nav = Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Workspace"]')).find(element => !element.closest("header"));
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

test("gives the capture detail the whole viewport without shell chrome", () => {
  renderRoute("/captures/cap-1");

  expect(screen.queryByRole("banner")).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Workspace" })).not.toBeInTheDocument();
  expect(screen.getByText("/captures/cap-1 page")).toBeInTheDocument();
  const root = document.querySelector('[data-immersive="true"]');
  expect(root).not.toBeNull();
  expect(root).toHaveClass("pt-[env(safe-area-inset-top)]");
});

test("orders primary navigation without a standalone Settings button", () => {
  const header = renderShell("/inbox");
  const nav = within(header).getByRole("navigation", { name: "Workspace" });

  expect(within(nav).getAllByRole("link").map(link => link.textContent)).toEqual(["Sessions", "Inbox", "Terms", "Review", "Stats"]);
  expect(within(nav).getByRole("link", { name: "Inbox" })).toHaveAttribute("aria-current", "page");
  expect(within(header).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
  expect(within(header).queryByRole("button", { name: /Review cards/ })).not.toBeInTheDocument();
  expect(within(header).queryByText(/Default:/i)).not.toBeInTheDocument();
  expect(within(header).getByText("Your words, your pace.")).toBeInTheDocument();
});

test("offers Settings and Log out in the account popover", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const header = renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(within(header).getByRole("button", { name: "Account" }));

  const popover = await screen.findByRole("dialog");
  expect(within(popover).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  expect(within(popover).getByRole("button", { name: "Log out" })).toBeInTheDocument();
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
  renderShell("/inbox", <SelectionRoute />);
  const bottomNav = getBottomNav();

  await waitFor(() => expect(bottomNav).toHaveAttribute("data-selection-hidden", "true"));
  expect(bottomNav).toHaveAttribute("aria-hidden", "true");
  expect(bottomNav).toHaveAttribute("inert");
});

test("gives Broadsheet a mobile section rail on section routes only", () => {
  window.localStorage.setItem("wordkeep-skin", "broadsheet");
  renderShell("/sessions");
  expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
  cleanup();

  renderShell("/sessions/session-1");
  expect(screen.queryByRole("navigation", { name: "Sections" })).not.toBeInTheDocument();
});

test("replaces the Broadsheet bottom tabs with the story toolbar in the installed app", () => {
  stubStandalone();
  window.localStorage.setItem("wordkeep-skin", "broadsheet");
  renderShell("/sessions/session-1");

  expect(document.querySelector(".app-bottom-bar")).not.toBeInTheDocument();
  expect(document.querySelector('[data-mobile-article="toolbar"]')).not.toBeNull();
});

test("keeps the Broadsheet bottom tabs on mobile web", () => {
  window.localStorage.setItem("wordkeep-skin", "broadsheet");
  renderShell("/sessions/session-1");

  expect(getBottomNav()).toBeInTheDocument();
  expect(document.querySelector('[data-mobile-article="tabs"]')).not.toBeNull();
  expect(document.querySelector(".broadsheet-story-toolbar")).not.toBeInTheDocument();
});

test("keeps the bottom tabs on a Broadsheet article when the reader chooses tabs", () => {
  stubStandalone();
  window.localStorage.setItem("wordkeep-skin", "broadsheet");
  window.localStorage.setItem("wordkeep-mobile-article-tools", "tabs");
  renderShell("/sessions/session-1");

  expect(getBottomNav()).toBeInTheDocument();
  expect(document.querySelector('[data-mobile-article="tabs"]')).not.toBeNull();
});

test("gives Broadsheet four bottom tabs and keeps Stats in the account menu", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  window.localStorage.setItem("wordkeep-skin", "broadsheet");
  const header = renderShell("/inbox");
  const bottomNav = getBottomNav();
  const user = userEvent.setup();

  expect(within(bottomNav).getAllByRole("link").map(link => link.textContent)).toEqual(["Sessions", "Inbox", "Terms", "Review"]);
  expect(bottomNav.querySelector(".grid-cols-4")).not.toBeNull();

  await user.click(within(header).getByRole("button", { name: "Account" }));
  const popover = await screen.findByRole("dialog");
  expect(within(popover).getByRole("link", { name: "Stats" })).toHaveAttribute("href", "/stats");
});

test("keeps the fifth Stats tab outside Broadsheet", () => {
  renderShell("/inbox");

  expect(within(getBottomNav()).getAllByRole("link").map(link => link.textContent)).toEqual(["Sessions", "Inbox", "Terms", "Review", "Stats"]);
  expect(getBottomNav().querySelector(".grid-cols-5")).not.toBeNull();
});
