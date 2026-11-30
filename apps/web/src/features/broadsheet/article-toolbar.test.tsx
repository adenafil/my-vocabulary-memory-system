import { cleanup, render, screen } from "@testing-library/react";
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
});
