import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { InstallPromptProvider } from "@/features/pwa/install-prompt";
import { clearCaptureContent, deleteCapture, getCapture, listCaptures, replaceCaptureImage, requestCaptureFrame, updateCapture } from "@/features/captures/capture-api";
import { deleteSession, listSessions, setSessionPinned } from "@/features/sessions/session-api";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { AppShell } from "./app-shell";
import { useCaptureSelectionChrome } from "./capture-selection-mode";
import type { Capture, ImageCapture, MomentCapture, TextCapture } from "@/types/api";

vi.mock("@/features/captures/youtube-moment-player", () => ({
  YouTubeMomentPlayer: ({ title }: { title?: string | null }) => <div data-testid="youtube-moment-player">{title}</div>,
}));
vi.mock("@/features/pwa/install-button", () => ({ InstallButton: () => null }));
vi.mock("@/features/pwa/install-banner", () => ({ InstallBanner: () => null }));
vi.mock("@/features/pwa/offline-banner", () => ({ OfflineBanner: () => <p role="status">You are offline</p> }));
vi.mock("@/features/search/archive-search-dialog", () => ({ ArchiveSearchDialog: ({ open }: { open: boolean }) => open ? <div role="dialog" aria-label="Search the archive"><input aria-label="Search the archive" /></div> : null }));
vi.mock("@/features/auth/auth", () => ({
  logout: vi.fn(async () => undefined),
  sessionQuery: { queryKey: ["session"], queryFn: async () => ({ user: { id: "u1", username: "emmanuel" } }), staleTime: 60_000, retry: false },
}));
vi.mock("@/features/sessions/session-api", () => ({
  listSessions: vi.fn(async () => ({
    sessions: ["Latihan soal CPNS 2026", "Filosofi logo Wordkeep", "Sesi ketiga", "Sesi keempat", "Sesi kelima", "Sesi keenam"].map((name, index) => ({
      id: `s${index + 1}`, name, sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null, pinnedAt: null as string | null,
      createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    })),
    nextCursor: null,
  })),
  getSession: vi.fn(async () => { throw new Error("not used"); }),
  createSession: vi.fn(async () => { throw new Error("not used"); }),
  updateSession: vi.fn(async () => { throw new Error("not used"); }),
  setSessionPinned: vi.fn(async () => { throw new Error("not used"); }),
  deleteSession: vi.fn(async () => undefined),
  createUploadBatch: vi.fn(async () => { throw new Error("not used"); }),
  listSessionTerms: vi.fn(async () => { throw new Error("not used"); }),
}));
vi.mock("@/features/captures/capture-api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return {
    ...actual,
    listCaptures: vi.fn(async () => ({ captures: [] as Capture[], nextCursor: null as string | null })),
    clearCaptureContent: vi.fn(async () => { throw new Error("not used"); }),
    getCapture: vi.fn(async () => { throw new Error("not used"); }),
    updateCapture: vi.fn(async () => { throw new Error("not used"); }),
    replaceCaptureImage: vi.fn(async () => { throw new Error("not used"); }),
    requestCaptureFrame: vi.fn(async () => { throw new Error("not used"); }),
    deleteCapture: vi.fn(async () => { throw new Error("not used"); }),
  };
});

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

function stubDrawerMobileViewport() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 1023px)",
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

const originalInnerWidth = window.innerWidth;

beforeEach(() => {
  // jsdom now evaluates media queries against its 1024px viewport, which makes
  // the Claude drawer close at the desktop breakpoint. Default to the mobile
  // viewport where that drawer is used; tests that need another viewport
  // override matchMedia themselves.
  stubDrawerMobileViewport();
  setDocumentScroll(0);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-scroll-root]").forEach(node => node.remove());
  window.localStorage.clear();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
});

function renderRoute(path: string, element?: ReactNode, initialPath = path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{
    Component: AppShell,
    children: [{ path, element: element ?? <p>{path} page</p> }],
  }], { initialEntries: [initialPath] });
  render(<QueryClientProvider client={client}><ThemeProvider><InstallPromptProvider><RouterProvider router={router} /></InstallPromptProvider></ThemeProvider></QueryClientProvider>);
}

function renderShell(path = "/inbox", element?: ReactNode, initialPath = path) {
  renderRoute(path, element, initialPath);
  return screen.getByRole("banner");
}

function sessionFixture(index: number) {
  return {
    id: `s${index}`,
    name: `Recent ${index}`,
    sourceType: null,
    sourceTitle: null,
    sourceDetail: null,
    sourceUrl: null,
    encounteredAt: null,
    pinnedAt: null as string | null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function recentsIn(sidebar: HTMLElement) {
  return within(sidebar).getAllByRole("link").filter(link => link.getAttribute("href")?.startsWith("/sessions/"));
}

function captureBase(index: number) {
  return {
    id: `c${index}`,
    status: "inbox" as const,
    originalFilename: null as string | null,
    subtitleStartMs: null as number | null,
    subtitleEndMs: null as number | null,
    contextText: null as string | null,
    contextSource: "manual" as const,
    ocrStatus: "not_applicable" as const,
    ocrText: null as string | null,
    ocrConfidence: null as number | null,
    ocrWeakWords: null as number | null,
    translation: null as string | null,
    personalNote: null as string | null,
    sourceType: null as string | null,
    sourceTitle: null as string | null,
    sourceDetail: null as string | null,
    sourceUrl: null as string | null,
    encounteredAt: null as string | null,
    uploadedAt: "2026-12-01T00:00:00.000Z",
    curatedAt: null as string | null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    captureSessionId: null as string | null,
    sessionName: null as string | null,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };
}

function textCapture(index: number, overrides: Partial<TextCapture> = {}): TextCapture {
  return { ...captureBase(index), kind: "text", textContent: `Passage ${index}`, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null, ...overrides };
}

function imageCapture(index: number, overrides: Partial<ImageCapture> = {}): ImageCapture {
  return { ...captureBase(index), kind: "image", textContent: null, mimeType: "image/png", byteSize: 12, width: 10, height: 10, imageUrl: "/image.png", ...overrides };
}

function momentCapture(index: number, overrides: Partial<MomentCapture> = {}): MomentCapture {
  return { ...captureBase(index), kind: "moment", textContent: null, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null, ...overrides };
}

function inboxIn(sidebar: HTMLElement) {
  return within(sidebar).getAllByRole("link").filter(link => link.getAttribute("href")?.startsWith("/captures/"));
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

test("lists capture detail shortcuts in keyboard help on capture detail", () => {
  renderRoute("/captures/cap-1");

  fireEvent.keyDown(window, { key: "?" });

  const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
  expect(within(dialog).getByText("Mark this capture curated")).toBeInTheDocument();
  expect(within(dialog).getByText("Open or close Edit curation details")).toBeInTheDocument();
  expect(within(dialog).getByText("Save changes while Edit details is open")).toBeInTheDocument();
  expect(within(dialog).getByText("Open or close Add term")).toBeInTheDocument();
  expect(within(dialog).getByText("Open or cancel delete confirmation")).toBeInTheDocument();
  expect(within(dialog).queryByText("Search the archive")).not.toBeInTheDocument();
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

test("gives Claude the spark, Recents-first navigation, and a plan in the account row", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar")!;
  const user = userEvent.setup();

  expect(sidebar).not.toBeNull();
  expect(document.querySelector(".app-header")).toBeNull();
  expect(document.querySelector('[data-claude-sidebar="expanded"]')).not.toBeNull();
  expect(sidebar.querySelector(".claude-brand-spark")).not.toBeNull();
  expect(within(sidebar as HTMLElement).getByRole("navigation", { name: "Workspace" }).querySelectorAll("a").length).toBe(5);
  const account = await within(sidebar as HTMLElement).findByRole("button", { name: /Account emmanuel/ });
  expect(account).toHaveTextContent("emmanuel");
  expect(account).toHaveTextContent("Ultra");
  expect(account).not.toHaveTextContent("Free");
  const recentLink = await within(sidebar as HTMLElement).findByRole("link", { name: "Latihan soal CPNS 2026" });
  expect(recentLink).toHaveAttribute("href", "/sessions/s1");
  expect(recentLink).toHaveClass("text-base", "lg:text-[15px]", "min-h-10", "lg:min-h-9");
  expect(recentLink.querySelector("svg")?.classList.contains("lucide-message-circle")).toBe(true);
  const recents = within(sidebar as HTMLElement).getByText("Recents");
  expect(recents).toHaveClass("text-[13px]");
  const workspace = within(sidebar as HTMLElement).getByRole("navigation", { name: "Workspace" });
  expect(recents.compareDocumentPosition(workspace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(sidebar as HTMLElement).queryByRole("button", { name: "Show more recents" })).not.toBeInTheDocument();

  await user.click(within(sidebar as HTMLElement).getByRole("button", { name: "Collapse sidebar" }));
  expect(sidebar).toHaveClass("w-[64px]");
  expect(document.querySelector('[data-claude-sidebar="collapsed"]')).not.toBeNull();
  expect(window.localStorage.getItem("wordkeep-claude-sidebar.v1")).toBe("collapsed");

  await user.click(within(sidebar as HTMLElement).getByRole("button", { name: "Expand sidebar" }));
  expect(sidebar).toHaveClass("w-[288px]");
  expect(window.localStorage.getItem("wordkeep-claude-sidebar.v1")).toBe("expanded");
});

test("hides the native scrollbar on the Claude sidebar and mobile drawer without removing scroll", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const desktopScroller = sidebar.querySelector("[data-claude-sidebar-scroll]") as HTMLElement;
  expect(desktopScroller).not.toBeNull();
  expect(desktopScroller).toHaveClass("overflow-y-auto", "[scrollbar-width:none]", "[&::-webkit-scrollbar]:hidden");
  expect(within(sidebar).getByRole("navigation", { name: "Workspace" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  const drawerScroller = drawer.querySelector("[data-claude-sidebar-scroll]") as HTMLElement;
  expect(drawerScroller).not.toBeNull();
  expect(drawerScroller).toHaveClass("overflow-y-auto", "[scrollbar-width:none]", "[&::-webkit-scrollbar]:hidden");
  expect(within(drawer).getByRole("navigation", { name: "Workspace" })).toBeInTheDocument();
});

test("switches Claude theme mode from the account popover", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const account = await within(sidebar).findByRole("button", { name: /Account emmanuel/ });
  await user.click(account);
  await user.click(await screen.findByRole("combobox", { name: "Theme" }));
  await user.click(await screen.findByRole("option", { name: "Dark" }));
  await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
  expect(window.localStorage.getItem("wordkeep-mode")).toBe("dark");

  await user.click(screen.getByRole("combobox", { name: "Theme" }));
  await user.click(await screen.findByRole("option", { name: "System" }));
  await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(false));
  expect(window.localStorage.getItem("wordkeep-mode")).toBeNull();

  await user.click(screen.getByRole("combobox", { name: "Theme" }));
  await user.click(await screen.findByRole("option", { name: "Light" }));
  await waitFor(() => expect(window.localStorage.getItem("wordkeep-mode")).toBe("light"));
});

test("pages Claude Recents ten at a time", async () => {
  const firstPage = Array.from({ length: 10 }, (_, index) => sessionFixture(index + 1));
  const secondPage = Array.from({ length: 10 }, (_, index) => sessionFixture(index + 11));
  vi.mocked(listSessions)
    .mockResolvedValueOnce({ sessions: firstPage, nextCursor: "cursor-2" })
    .mockResolvedValueOnce({ sessions: secondPage, nextCursor: null });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await waitFor(() => expect(recentsIn(sidebar)).toHaveLength(10));
  expect(within(sidebar).getByRole("button", { name: "Show more recents" })).toBeInTheDocument();
  expect(listSessions).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));

  await user.click(within(sidebar).getByRole("button", { name: "Show more recents" }));

  await waitFor(() => expect(recentsIn(sidebar)).toHaveLength(20));
  expect(within(sidebar).queryByRole("button", { name: "Show more recents" })).not.toBeInTheDocument();
  expect(listSessions).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 10, cursor: "cursor-2" }));
});

test("pins, renames, and deletes a recent from its desktop actions", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.mocked(setSessionPinned).mockResolvedValueOnce({ session: { ...sessionFixture(1), name: "Latihan soal CPNS 2026", pinnedAt: "2026-12-02T00:00:00.000Z" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const trigger = await within(sidebar).findByRole("button", { name: "Actions for Latihan soal CPNS 2026" });
  expect(trigger).toHaveClass("opacity-0");

  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "Pin session" }));
  await waitFor(() => expect(setSessionPinned).toHaveBeenCalledWith("s1", true));

  await user.click(within(sidebar).getByRole("button", { name: "Actions for Latihan soal CPNS 2026" }));
  await user.click(await screen.findByRole("menuitem", { name: "Rename session" }));
  expect(await screen.findByRole("heading", { name: "Edit session" })).toBeInTheDocument();
  expect(screen.getByDisplayValue("Latihan soal CPNS 2026")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Edit session" })).not.toBeInTheDocument());

  await user.click(within(sidebar).getByRole("button", { name: "Actions for Latihan soal CPNS 2026" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete session" }));
  expect(await screen.findByText("What should happen to the captures?")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete session & captures" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Keep captures" }));
  await waitFor(() => expect(deleteSession).toHaveBeenCalledWith("s1", "detach"));
});

test("opens the mobile session action sheet above the drawer", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.mocked(setSessionPinned).mockResolvedValueOnce({ session: { ...sessionFixture(1), name: "Latihan soal CPNS 2026", pinnedAt: "2026-12-02T00:00:00.000Z" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  await user.click(await within(drawer).findByRole("button", { name: "Session actions for Latihan soal CPNS 2026" }));

  const sheet = await screen.findByRole("dialog", { name: "Latihan soal CPNS 2026" });
  expect(within(sheet).getByRole("button", { name: "Pin session" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Rename session" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Delete session" })).toBeInTheDocument();

  await user.click(within(sheet).getByRole("button", { name: "Pin session" }));
  await waitFor(() => expect(setSessionPinned).toHaveBeenCalledWith("s1", true));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Latihan soal CPNS 2026" })).not.toBeInTheDocument());

  await user.click(await within(drawer).findByRole("button", { name: "Session actions for Latihan soal CPNS 2026" }));
  await user.click(within(await screen.findByRole("dialog", { name: "Latihan soal CPNS 2026" })).getByRole("button", { name: "Rename session" }));
  expect(await screen.findByRole("heading", { name: "Edit session" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Edit session" })).not.toBeInTheDocument());
});

test("expands Claude Recents rows into In progress and Inbox queue links", async () => {
  vi.mocked(listSessions).mockResolvedValueOnce({
    sessions: [
      { ...sessionFixture(1), name: "Mixed session", inProgressCount: 2, inboxCount: 3 },
      { ...sessionFixture(2), name: "Inbox only", inProgressCount: 0, inboxCount: 4 },
      { ...sessionFixture(3), name: "Empty queues", inProgressCount: 0, inboxCount: 0 },
      { ...sessionFixture(4), name: "Legacy counts" },
    ],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const expand = await within(sidebar).findByRole("button", { name: "Expand queues for Mixed session" });
  expect(expand).toHaveAttribute("aria-expanded", "false");
  expect(within(sidebar).queryByRole("link", { name: "In progress (2)" })).not.toBeInTheDocument();
  expect(within(sidebar).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();

  await user.click(expand);
  const collapse = within(sidebar).getByRole("button", { name: "Collapse queues for Mixed session" });
  expect(collapse).toHaveAttribute("aria-expanded", "true");
  const inProgressLink = within(sidebar).getByRole("link", { name: "In progress (2)" });
  const inboxLink = within(sidebar).getByRole("link", { name: "Inbox (3)" });
  expect(inProgressLink).toHaveAttribute("href", "/sessions/s1?status=in_progress");
  expect(inboxLink).toHaveAttribute("href", "/sessions/s1?status=inbox");
  expect(inProgressLink.compareDocumentPosition(inboxLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  await user.click(collapse);
  expect(within(sidebar).getByRole("button", { name: "Expand queues for Mixed session" })).toHaveAttribute("aria-expanded", "false");
  expect(within(sidebar).queryByRole("link", { name: "In progress (2)" })).not.toBeInTheDocument();
  expect(within(sidebar).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();

  await user.click(within(sidebar).getByRole("button", { name: "Expand queues for Inbox only" }));
  expect(within(sidebar).getByRole("link", { name: "Inbox (4)" })).toHaveAttribute("href", "/sessions/s2?status=inbox");
  expect(within(sidebar).queryByRole("link", { name: /In progress/ })).not.toBeInTheDocument();
  expect(within(sidebar).queryByRole("button", { name: /queues for Empty queues/ })).not.toBeInTheDocument();
  expect(within(sidebar).queryByRole("button", { name: /queues for Legacy counts/ })).not.toBeInTheDocument();
});

test("aligns Claude Recents titles with the section heading and scopes row controls to the row", async () => {
  vi.mocked(listSessions).mockResolvedValueOnce({
    sessions: [
      { ...sessionFixture(1), name: "Queued session", inProgressCount: 1, inboxCount: 2 },
      { ...sessionFixture(2), name: "Plain session" },
    ],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const queuedLink = await within(sidebar).findByRole("link", { name: "Queued session" });
  expect(within(sidebar).getByText("Recents")).toHaveClass("px-2.5");
  expect(queuedLink).toHaveClass("pl-2.5", "pr-[4.5rem]");
  expect(queuedLink.previousElementSibling).toBeNull();
  const row = queuedLink.parentElement as HTMLElement;
  expect(row).toHaveClass("relative", "flex");
  const expand = within(row).getByRole("button", { name: "Expand queues for Queued session" });
  expect(expand).toHaveClass("right-10");
  expect(queuedLink.compareDocumentPosition(expand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const plainLink = within(sidebar).getByRole("link", { name: "Plain session" });
  expect(plainLink).toHaveClass("pl-2.5", "pr-9");
  expect(plainLink.previousElementSibling).toBeNull();
  expect(within(plainLink.parentElement as HTMLElement).queryByRole("button", { name: /queues for Plain session/ })).not.toBeInTheDocument();

  await user.click(expand);
  const inProgress = within(sidebar).getByRole("link", { name: "In progress (1)" });
  expect(inProgress.closest("ul")?.parentElement).toHaveClass("claude-recents-row");
  expect(inProgress.closest("ul")?.parentElement).not.toBe(row);
  expect(within(row).getByRole("button", { name: "Collapse queues for Queued session" })).toBeInTheDocument();
});

test("expands session queues in the mobile drawer and closes it on navigation", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.mocked(listSessions).mockResolvedValueOnce({
    sessions: [{ ...sessionFixture(1), name: "Drawer session", inProgressCount: 1, inboxCount: 2 }],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  const expand = await within(drawer).findByRole("button", { name: "Expand queues for Drawer session" });
  expect(expand).toHaveAttribute("aria-expanded", "false");

  await user.click(expand);
  expect(within(drawer).getByRole("link", { name: "In progress (1)" })).toHaveAttribute("href", "/sessions/s1?status=in_progress");
  const inboxLink = within(drawer).getByRole("link", { name: "Inbox (2)" });
  expect(inboxLink).toHaveAttribute("href", "/sessions/s1?status=inbox");
  expect(within(drawer).getByRole("button", { name: "Session actions for Drawer session" })).toBeInTheDocument();

  await user.click(inboxLink);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());
});

test("keeps Claude queue expansion across sidebar collapse and drawer remounts", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.mocked(listSessions).mockResolvedValueOnce({
    sessions: [{ ...sessionFixture(1), name: "Persistent session", inProgressCount: 2, inboxCount: 3 }],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const expand = await within(sidebar).findByRole("button", { name: "Expand queues for Persistent session" });
  await user.click(expand);
  expect(within(sidebar).getByRole("link", { name: "In progress (2)" })).toBeInTheDocument();

  await user.click(within(sidebar).getByRole("button", { name: "Collapse sidebar" }));
  expect(within(sidebar).queryByRole("link", { name: "In progress (2)" })).not.toBeInTheDocument();
  await user.click(within(sidebar).getByRole("button", { name: "Expand sidebar" }));
  expect(await within(sidebar).findByRole("link", { name: "In progress (2)" })).toBeInTheDocument();
  expect(within(sidebar).getByRole("button", { name: "Collapse queues for Persistent session" })).toHaveAttribute("aria-expanded", "true");

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  let drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  expect(await within(drawer).findByRole("button", { name: "Collapse queues for Persistent session" })).toHaveAttribute("aria-expanded", "true");
  expect(within(drawer).getByRole("link", { name: "Inbox (3)" })).toBeInTheDocument();

  await user.click(within(drawer).getByRole("button", { name: "Collapse queues for Persistent session" }));
  expect(within(drawer).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();
  await user.click(within(drawer).getByRole("button", { name: "Close menu" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  expect(await within(drawer).findByRole("button", { name: "Expand queues for Persistent session" })).toHaveAttribute("aria-expanded", "false");
  expect(within(drawer).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();
});

test("reveals and marks the active Claude queue for a deep link without duplicating aria-current", async () => {
  vi.mocked(listSessions).mockResolvedValueOnce({
    sessions: [{ ...sessionFixture(1), name: "Deep linked", inProgressCount: 2, inboxCount: 3 }],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/sessions/s1", undefined, "/sessions/s1?status=in_progress");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const sessionLink = await within(sidebar).findByRole("link", { name: "Deep linked" });
  expect(within(sidebar).getByRole("button", { name: "Collapse queues for Deep linked" })).toHaveAttribute("aria-expanded", "true");
  expect(sessionLink).toHaveAttribute("data-active", "true");
  expect(sessionLink).not.toHaveAttribute("aria-current");

  const inProgressLink = within(sidebar).getByRole("link", { name: "In progress (2)" });
  const inboxLink = within(sidebar).getByRole("link", { name: "Inbox (3)" });
  expect(inProgressLink).toHaveAttribute("aria-current", "page");
  expect(inProgressLink).toHaveClass("claude-nav-link");
  expect(inboxLink).not.toHaveAttribute("aria-current");

  await user.click(inboxLink);
  await waitFor(() => expect(within(sidebar).getByRole("link", { name: "Inbox (3)" })).toHaveAttribute("aria-current", "page"));
  expect(within(sidebar).getByRole("link", { name: "In progress (2)" })).not.toHaveAttribute("aria-current");
  const activeSessionLink = within(sidebar).getByRole("link", { name: "Deep linked" });
  expect(activeSessionLink).toHaveAttribute("data-active", "true");
  expect(activeSessionLink).not.toHaveAttribute("aria-current");

  await user.click(within(sidebar).getByRole("button", { name: "Collapse queues for Deep linked" }));
  await waitFor(() => expect(within(sidebar).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument());
  expect(within(sidebar).getByRole("button", { name: "Expand queues for Deep linked" })).toHaveAttribute("aria-expanded", "false");
  expect(activeSessionLink).toHaveAttribute("data-active", "true");
  // Let effects settle to confirm the manual collapse is not undone by the auto-reveal.
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(within(sidebar).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();

  await user.click(activeSessionLink);
  await waitFor(() => expect(within(sidebar).getByRole("link", { name: "Deep linked" })).toHaveAttribute("aria-current", "page"));
  expect(within(sidebar).getByRole("link", { name: "Deep linked" })).toHaveAttribute("data-active", "true");
  expect(within(sidebar).queryByRole("link", { name: "Inbox (3)" })).not.toBeInTheDocument();
});

test("lists inbox captures in the sidebar and pages them ten at a time", async () => {
  const firstPage = Array.from({ length: 10 }, (_, index) => textCapture(index + 1, { contextText: `Inbox context ${index + 1}` }));
  const secondPage = Array.from({ length: 10 }, (_, index) => textCapture(index + 11, { contextText: `Inbox context ${index + 11}` }));
  vi.mocked(listCaptures)
    .mockResolvedValueOnce({ captures: firstPage, nextCursor: "inbox-2" })
    .mockResolvedValueOnce({ captures: secondPage, nextCursor: null });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await waitFor(() => expect(inboxIn(sidebar)).toHaveLength(10));
  expect(inboxIn(sidebar)[0]?.querySelector("svg")?.classList.contains("lucide-inbox")).toBe(true);
  expect(within(sidebar).getByText("Inbox", { selector: "p" })).toBeInTheDocument();
  expect(listCaptures).toHaveBeenCalledWith(expect.objectContaining({ status: "inbox", limit: 10 }));
  expect(within(sidebar).getByRole("button", { name: "Show more inbox captures" })).toBeInTheDocument();

  await user.click(within(sidebar).getByRole("button", { name: "Show more inbox captures" }));

  await waitFor(() => expect(inboxIn(sidebar)).toHaveLength(20));
  expect(within(sidebar).queryByRole("button", { name: "Show more inbox captures" })).not.toBeInTheDocument();
  expect(listCaptures).toHaveBeenLastCalledWith(expect.objectContaining({ status: "inbox", limit: 10, cursor: "inbox-2" }));
});

test("labels inbox rows by context, passage, source, filename, and fallback", async () => {
  vi.mocked(listCaptures).mockResolvedValueOnce({
    captures: [
      textCapture(1, { contextText: "A typed context" }),
      textCapture(2, { contextText: null, textContent: "A passage from the text" }),
      imageCapture(3, { sourceTitle: "A saved source" }),
      imageCapture(4, { originalFilename: "scan-page.png" }),
      momentCapture(5),
      imageCapture(6, { imageUrl: null, hasContent: false }),
      textCapture(7, { textContent: null, hasContent: false }),
    ],
    nextCursor: null,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;

  await waitFor(() => expect(inboxIn(sidebar)).toHaveLength(7));
  expect(within(sidebar).getByRole("link", { name: "A typed context" })).toHaveAttribute("href", "/captures/c1");
  expect(within(sidebar).getByRole("link", { name: "A passage from the text" })).toHaveAttribute("href", "/captures/c2");
  expect(within(sidebar).getByRole("link", { name: "A saved source" })).toHaveAttribute("href", "/captures/c3");
  expect(within(sidebar).getByRole("link", { name: "scan-page.png" })).toHaveAttribute("href", "/captures/c4");
  expect(within(sidebar).getByRole("link", { name: "Untitled capture" })).toHaveAttribute("href", "/captures/c5");
  const clearedLinks = within(sidebar).getAllByRole("link", { name: "Content cleared" });
  expect(clearedLinks.map(link => link.getAttribute("href"))).toEqual(["/captures/c6", "/captures/c7"]);
});

test("changes status and curates an inbox capture from its desktop actions", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = textCapture(1, { contextText: "Desktop inbox capture" });
  vi.mocked(listCaptures)
    .mockResolvedValueOnce({ captures: [capture], nextCursor: null })
    .mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(updateCapture)
    .mockResolvedValueOnce({ capture: { ...capture, status: "curated" } })
    .mockResolvedValueOnce({ capture: { ...capture, status: "curated" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  const trigger = await within(sidebar).findByRole("button", { name: "Actions for Desktop inbox capture" });
  expect(trigger).toHaveClass("opacity-0");
  await user.click(trigger);

  expect(await screen.findByRole("menuitemradio", { name: "Inbox" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("menuitemradio", { name: "In progress" })).toBeInTheDocument();
  expect(screen.getByRole("menuitemradio", { name: "Curated" })).toBeInTheDocument();
  expect(screen.getByRole("menuitemradio", { name: "Archived" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Curate" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Edit details" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Details" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Add term" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Play moment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: /still frame/i })).not.toBeInTheDocument();

  await user.click(screen.getByRole("menuitemradio", { name: "Curated" }));
  await waitFor(() => expect(updateCapture).toHaveBeenCalledWith("c1", { status: "curated" }));

  await waitFor(() => expect(within(sidebar).getByRole("button", { name: "Actions for Desktop inbox capture" })).toBeInTheDocument());
  await user.click(within(sidebar).getByRole("button", { name: "Actions for Desktop inbox capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Curate" }));
  await waitFor(() => expect(updateCapture).toHaveBeenCalledWith("c1", { status: "curated" }));
});

test("saves Curation details from an inbox row without leaving the page", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = textCapture(1, { contextText: "Inbox sheet capture" });
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(getCapture).mockResolvedValueOnce({ capture });
  vi.mocked(updateCapture).mockResolvedValueOnce({ capture: { ...capture, contextText: "Updated sidebar context" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await user.click(await within(sidebar).findByRole("button", { name: "Actions for Inbox sheet capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));
  const contextField = await screen.findByLabelText("Context");
  await user.clear(contextField);
  await user.type(contextField, "Updated sidebar context");
  await user.click(screen.getByRole("button", { name: /Save changes/ }));

  await waitFor(() => expect(updateCapture).toHaveBeenCalledWith("c1", expect.objectContaining({
    textContent: "Passage 1",
    contextText: "Updated sidebar context",
  })));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Curation details" })).not.toBeInTheDocument());
});

test("clears and refills image content from the sidebar edit sheet", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = imageCapture(1, { contextText: "Sidebar image capture" });
  const cleared: Capture = {
    ...capture,
    imageUrl: null,
    hasContent: false,
    originalFilename: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
  };
  const refilled: Capture = {
    ...cleared,
    imageUrl: "/image-new.png",
    hasContent: true,
    mimeType: "image/png",
    byteSize: 12,
    width: 10,
    height: 10,
  };
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(getCapture)
    .mockResolvedValueOnce({ capture })
    .mockResolvedValueOnce({ capture: cleared })
    .mockResolvedValueOnce({ capture: refilled });
  vi.mocked(clearCaptureContent).mockResolvedValueOnce({ capture: cleared });
  vi.mocked(replaceCaptureImage).mockResolvedValueOnce({
    capture: {
      id: refilled.id,
      status: refilled.status,
      mimeType: refilled.mimeType,
      byteSize: refilled.byteSize,
      width: refilled.width,
      height: refilled.height,
      uploadedAt: refilled.uploadedAt,
    },
    duplicate: false,
  });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await user.click(await within(sidebar).findByRole("button", { name: "Actions for Sidebar image capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));
  const dialog = await screen.findByRole("dialog", { name: "Curation details" });

  await user.click(within(dialog).getByRole("button", { name: "Clear content" }));
  const confirm = await screen.findByRole("alertdialog");
  await user.click(within(confirm).getByRole("button", { name: "Clear content" }));

  await waitFor(() => expect(clearCaptureContent).toHaveBeenCalledWith("c1"));
  expect(await screen.findByText("Content cleared. Add a new image to refill this capture.")).toBeInTheDocument();
  const clearedSheet = screen.getByRole("dialog", { name: "Curation details" });
  expect(within(clearedSheet).getByRole("button", { name: "Add image" })).toBeInTheDocument();

  const file = new File(["refill"], "refill.png", { type: "image/png" });
  fireEvent.change(within(clearedSheet).getByTestId("replace-capture-image-input"), { target: { files: [file] } });

  await waitFor(() => expect(replaceCaptureImage).toHaveBeenCalledWith("c1", file));
  const refilledSheet = screen.getByRole("dialog", { name: "Curation details" });
  expect(await within(refilledSheet).findByRole("button", { name: "Replace image" })).toBeInTheDocument();
  expect(within(refilledSheet).getByText(/Replace this image with a new one/)).toBeInTheDocument();
  expect(getCapture).toHaveBeenCalledTimes(3);
});

test("opens edit, details, and term sheets, then deletes an inbox capture from its desktop actions", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = textCapture(1, { contextText: "Inbox sheet capture" });
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(getCapture)
    .mockResolvedValueOnce({ capture })
    .mockResolvedValueOnce({ capture });
  vi.mocked(deleteCapture).mockResolvedValueOnce(undefined);
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await within(sidebar).findByRole("button", { name: "Actions for Inbox sheet capture" });
  await user.click(within(sidebar).getByRole("button", { name: "Actions for Inbox sheet capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Edit details" }));
  expect(await screen.findByRole("heading", { name: "Curation details" })).toBeInTheDocument();
  await waitFor(() => expect(getCapture).toHaveBeenCalledWith("c1"));
  expect(screen.getByDisplayValue("Inbox sheet capture")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Curation details" })).not.toBeInTheDocument());

  await user.click(within(sidebar).getByRole("button", { name: "Actions for Inbox sheet capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Details" }));
  const detailsHeading = await screen.findByRole("heading", { name: "Capture details" });
  const detailsSheet = detailsHeading.closest('[role="dialog"]') as HTMLElement;
  expect(within(detailsSheet).getByText("Inbox sheet capture")).toBeInTheDocument();
  await user.click(within(detailsSheet).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Capture details" })).not.toBeInTheDocument());

  await user.click(within(sidebar).getByRole("button", { name: "Actions for Inbox sheet capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Add term" }));
  expect(await screen.findByRole("heading", { name: "Link a term" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Link a term" })).not.toBeInTheDocument());

  await user.click(within(sidebar).getByRole("button", { name: "Actions for Inbox sheet capture" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete capture" }));
  expect(await screen.findByText("Delete this capture permanently?")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Delete permanently" }));
  await waitFor(() => expect(deleteCapture).toHaveBeenCalledWith("c1"));
});

test("plays a YouTube moment and requests a still frame for inbox moments only", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = momentCapture(1, {
    contextText: "YouTube moment context",
    sourceTitle: "Saved video",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    subtitleStartMs: 1_000,
    subtitleEndMs: 4_000,
  });
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(requestCaptureFrame).mockResolvedValueOnce({ capture: { ...capture, frameStatus: "queued" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;
  const user = userEvent.setup();

  await user.click(await within(sidebar).findByRole("button", { name: "Actions for YouTube moment context" }));
  expect(screen.getByRole("menuitem", { name: "Play moment" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Generate still frame" })).toBeInTheDocument();
  await user.click(screen.getByRole("menuitem", { name: "Play moment" }));
  expect(await screen.findByRole("heading", { name: "Hear this moment." })).toBeInTheDocument();
  expect(screen.getByTestId("youtube-moment-player")).toHaveTextContent("Saved video");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Hear this moment." })).not.toBeInTheDocument());

  await user.click(within(sidebar).getByRole("button", { name: "Actions for YouTube moment context" }));
  await user.click(await screen.findByRole("menuitem", { name: "Generate still frame" }));
  const frameTitle = await screen.findByText("Generate a still frame?");
  const frameDialog = frameTitle.closest('[role="alertdialog"]') as HTMLElement;
  expect(within(frameDialog).getByText(/re-downloads this section around/)).toBeInTheDocument();
  await user.click(within(frameDialog).getByRole("button", { name: "Generate still frame" }));
  await waitFor(() => expect(requestCaptureFrame).toHaveBeenCalledWith("c1"));
});

test("opens the mobile capture action sheet above the drawer and runs an action", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  const capture = imageCapture(1, { contextText: "Drawer inbox capture" });
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [capture], nextCursor: null });
  vi.mocked(updateCapture).mockResolvedValueOnce({ capture: { ...capture, status: "archived" } });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  const trigger = await within(drawer).findByRole("button", { name: "Capture actions for Drawer inbox capture" });
  expect(trigger).toHaveClass("lg:hidden");
  await user.click(trigger);

  const sheet = await screen.findByRole("dialog", { name: "Drawer inbox capture" });
  expect(sheet).toHaveClass("z-[70]");
  expect(within(sheet).getByRole("button", { name: "Inbox" })).toHaveAttribute("aria-pressed", "true");
  expect(within(sheet).getByRole("button", { name: "In progress" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Curated" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Archived" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Edit details" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Details" })).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Add term" })).toBeInTheDocument();
  expect(within(sheet).queryByRole("button", { name: "Play moment" })).not.toBeInTheDocument();
  expect(within(sheet).queryByRole("button", { name: /still frame/i })).not.toBeInTheDocument();

  await user.click(within(sheet).getByRole("button", { name: "Archived" }));
  await waitFor(() => expect(updateCapture).toHaveBeenCalledWith("c1", { status: "archived" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Drawer inbox capture" })).not.toBeInTheDocument());
});

test("hides the inbox section when the queue is empty", async () => {
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const sidebar = document.querySelector("#claude-sidebar") as HTMLElement;

  await waitFor(() => expect(listCaptures).toHaveBeenCalled());
  expect(within(sidebar).queryByText("Inbox", { selector: "p" })).not.toBeInTheDocument();
});

test("opens an inbox capture from the drawer and closes it", async () => {
  vi.mocked(listCaptures).mockResolvedValueOnce({ captures: [textCapture(1, { contextText: "Drawer capture" })], nextCursor: null });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  await user.click(await within(drawer).findByRole("link", { name: "Drawer capture" }));

  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());
});

test("restores the Claude sidebar collapsed from storage", () => {
  window.localStorage.setItem("wordkeep-skin", "claude");
  window.localStorage.setItem("wordkeep-claude-sidebar.v1", "collapsed");
  renderShell("/inbox");

  const sidebar = document.querySelector("#claude-sidebar")!;
  expect(sidebar).toHaveClass("w-[64px]");
  expect(within(sidebar as HTMLElement).getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  expect(document.querySelector('[data-claude-sidebar="collapsed"]')).not.toBeNull();
});

test("omits Claude Recents when there are no sessions", async () => {
  vi.mocked(listSessions).mockResolvedValueOnce({ sessions: [], nextCursor: null });
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");

  await waitFor(() => expect(listSessions).toHaveBeenCalled());
  expect(screen.queryByText("Recents")).not.toBeInTheDocument();
});

test("opens the Claude drawer from the mobile header and closes it on navigation", async () => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  const user = userEvent.setup();

  const mobileHeader = document.querySelector(".claude-mobile-header")!;
  expect(mobileHeader.querySelector(".claude-brand-spark")).not.toBeNull();
  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  expect(drawer).toHaveClass("w-full", "max-w-none");
  expect(drawer).not.toHaveClass("w-[min(300px,85vw)]");
  expect(within(drawer).getByRole("link", { name: "New session" })).toHaveAttribute("href", "/sessions?new=1");
  expect(within(drawer).getByRole("link", { name: "Inbox" })).toHaveClass("text-base", "lg:text-[15px]");
  expect(within(drawer).getByRole("navigation", { name: "Workspace" })).toBeInTheDocument();

  await user.click(within(drawer).getByRole("link", { name: "Inbox" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());
});

test("opens the Claude drawer by swiping right and closes it by swiping left", async () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  stubDrawerMobileViewport();
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");
  await waitFor(() => expect(listSessions).toHaveBeenCalled());

  const point = (clientX: number) => ({ identifier: 1, clientX, clientY: 80 });
  const page = screen.getByText("/inbox page");
  fireEvent.touchStart(page, { touches: [point(40)], changedTouches: [point(40)] });
  fireEvent.touchMove(page, { touches: [point(140)], changedTouches: [point(140)] });
  const drawer = await screen.findByRole("dialog", { name: "Navigation menu" });
  expect(drawer.style.transform).toContain("translate3d(-243px");
  expect(drawer.style.animation).toBe("none");
  fireEvent.touchMove(page, { touches: [point(240)], changedTouches: [point(240)] });
  expect(drawer.style.transform).toContain("translate3d(-68px");
  fireEvent.touchEnd(page, { changedTouches: [point(240)] });
  await waitFor(() => expect(drawer.style.transform).toBe(""));
  expect(screen.getByRole("dialog", { name: "Navigation menu" })).toBeInTheDocument();

  fireEvent.touchStart(drawer, { touches: [point(300)], changedTouches: [point(300)] });
  fireEvent.touchMove(drawer, { touches: [point(150)], changedTouches: [point(150)] });
  expect(drawer.style.transform).toContain("translate3d(-180.9");
  fireEvent.touchEnd(drawer, { changedTouches: [point(150)] });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument());
});

test("hides the bottom tabs for Claude outside Moments and keeps the docked bar on Moments", () => {
  window.localStorage.setItem("wordkeep-skin", "claude");
  renderShell("/inbox");

  expect(document.querySelector(".app-bottom-bar")).toBeNull();
  expect(document.querySelector("nav[data-selection-hidden]")).toBeNull();
  cleanup();

  renderShell("/moments");
  const dockedNav = document.querySelector("nav[data-selection-hidden]");
  expect(dockedNav).not.toBeNull();
  expect(dockedNav).not.toHaveClass("app-bottom-bar");
});
