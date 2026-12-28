import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ArticleListenButton } from "@/features/speech/article-listen-button";
import { ReadAloudPassage, SpokenMarkdown, SpokenText } from "@/features/speech/read-aloud-passage";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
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

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: { name?: string; charIndex: number }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

function installSpeechMock() {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => utterances.push(utterance));
  const synth = { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, synth, utterances };
}

class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) { this.ranges = ranges; }
}

function installCssHighlights() {
  const highlights = new Map<string, FakeHighlight>();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal("Highlight", FakeHighlight);
  return highlights;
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

  test("shares one highlighted article reader with the page listen control", async () => {
    stubStandalone(true);
    const { speak, synth, utterances } = installSpeechMock();
    const highlights = installCssHighlights();
    const user = userEvent.setup();
    const plain = "A brave. new world.";
    render(<MemoryRouter>
      <ReadAloudPassage text={plain}>
        <div data-testid="reader">
          <ArticleListenButton text={plain} />
          <SpokenText text="A brave" start={0} />
          <SpokenMarkdown markdown="**new** world." text="new world." start={9} />
        </div>
        <ArticleToolbar title="A story" listenText={plain} />
      </ReadAloudPassage>
    </MemoryRouter>);

    await user.click(within(screen.getByTestId("reader")).getByRole("button", { name: "Listen to this article" }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe(plain);

    act(() => utterances[0]!.onstart?.());
    expect(within(screen.getByTestId("reader")).getByText("A", { selector: "mark" })).toBeInTheDocument();
    // Both the page listen cue and the mobile toolbar follow the shared reader.
    expect(screen.getAllByRole("button", { name: "Pause reading" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Stop reading" })).toBeInTheDocument();

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 2 }));
    expect(within(screen.getByTestId("reader")).getByText("brave", { selector: "mark" })).toBeInTheDocument();

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 9 }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["new"]);
    expect(within(screen.getByTestId("reader")).getByText("new").tagName).toBe("STRONG");

    await user.click(screen.getAllByRole("button", { name: "Pause reading" })[1]!);
    expect(synth.pause).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Resume reading" })).toHaveLength(2);

    await user.click(screen.getAllByRole("button", { name: "Resume reading" })[1]!);
    expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Pause reading" })).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Stop reading" }));
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /reading/i })).not.toBeInTheDocument();
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);
  });

  test("starts its own reader when rendered without a passage", async () => {
    stubStandalone(true);
    const { speak, utterances } = installSpeechMock();
    const user = userEvent.setup();
    render(<MemoryRouter><ArticleToolbar title="A story" listenText="Some words to read." /></MemoryRouter>);

    await user.click(screen.getByRole("button", { name: "Listen to this article" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("Some words to read.");
    expect(screen.getByRole("button", { name: "Starting read aloud" })).toBeDisabled();

    act(() => utterances[0]!.onstart?.());
    expect(screen.getByRole("button", { name: "Pause reading" })).toBeInTheDocument();
  });
});
