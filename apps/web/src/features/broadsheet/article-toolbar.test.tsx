import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ArticleToolbar } from "./article-toolbar";

function stubStandalone(matches: boolean) {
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

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Broadsheet story toolbar", () => {
  test("appears in the installed app", () => {
    stubStandalone(true);
    render(<ArticleToolbar title="A story" listenText="Some words to read." />);

    expect(screen.getByRole("navigation", { name: "Article tools" })).toBeInTheDocument();
  });

  test("stays off mobile web even when the toolbar is the saved choice", () => {
    window.localStorage.setItem("wordkeep-mobile-article-tools", "toolbar");
    render(<ArticleToolbar title="A story" listenText="Some words to read." />);

    expect(screen.queryByRole("navigation", { name: "Article tools" })).not.toBeInTheDocument();
  });

  test("honours the installed-app reader who keeps the bottom tabs", () => {
    stubStandalone(true);
    window.localStorage.setItem("wordkeep-mobile-article-tools", "tabs");
    render(<ArticleToolbar title="A story" listenText="Some words to read." />);

    expect(screen.queryByRole("navigation", { name: "Article tools" })).not.toBeInTheDocument();
  });

  test("closes the options sheet before printing", async () => {
    stubStandalone(true);
    const user = userEvent.setup();
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.querySelector(".broadsheet-toolbar-sheet")).toBeNull();
    });
    render(<MemoryRouter><ArticleToolbar title="A story" listenText="Some words to read." /></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("button", { name: "Print edition" }));

    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("moves focus to the article when the toolbar hides", () => {
    stubStandalone(true);
    let callback: IntersectionObserverCallback | undefined;
    class MockIntersectionObserver {
      root = null;
      rootMargin = "";
      thresholds = [];
      constructor(observerCallback: IntersectionObserverCallback) { callback = observerCallback; }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
    }
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    render(<><div id="article-byline" /><div id="main-content" tabIndex={-1} /><ArticleToolbar title="A story" listenText="Some words to read." /></>);

    screen.getByRole("button", { name: "More" }).focus();
    act(() => callback?.([{ isIntersecting: true, boundingClientRect: { top: 100 } } as IntersectionObserverEntry], {} as IntersectionObserver));

    expect(document.activeElement).toBe(document.getElementById("main-content"));
  });
});
