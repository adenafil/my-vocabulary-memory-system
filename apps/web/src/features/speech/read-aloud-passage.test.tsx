import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { markdownToPlainText } from "@/lib/markdown";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
import { ReadAloudButton } from "./read-aloud-button";
import { ReadAloudPassage, SpokenMarkdown, SpokenText } from "./read-aloud-passage";
import { estimateWordDurationMs } from "./speech-timing";

const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };

type BoundaryEvent = { name?: string; charIndex: number; charLength?: number };

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: BoundaryEvent) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function installSpeechMock(voices: SpeechSynthesisVoice[] = [googleUSEnglish]) {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const synth = { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => voices, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  return { speak, utterances, synth };
}

function Passage({ text = "I don't care" }: { text?: string }) {
  return <ReadAloudPassage text={text}>
    <ReadAloudButton />
    <p data-testid="passage"><SpokenText text={text} /></p>
  </ReadAloudPassage>;
}

function highlightedText(): string | null {
  return document.querySelector("[data-read-aloud-highlight]")?.textContent ?? null;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("read aloud passage highlighting", () => {
  test("highlights the word reported by a boundary event", async () => {
    const { utterances } = installSpeechMock();
    const user = userEvent.setup();
    render(<Passage />);

    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    expect(highlightedText()).toBe("I");

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 8 }));
    expect(highlightedText()).toBe("care");
    expect(screen.getByTestId("passage")).toHaveTextContent("I don't care");

    act(() => utterances[0]!.onboundary?.({ name: "sentence", charIndex: 0 }));
    expect(highlightedText()).toBe("care");
  });

  test("falls back to estimated word timing when boundaries never arrive", () => {
    vi.useFakeTimers();
    const { utterances } = installSpeechMock();
    render(<Passage text="Hello world." />);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    expect(highlightedText()).toBe("Hello");

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(highlightedText()).toBe("world.");
  });

  test("keeps the fallback running as a watchdog after a sparse boundary event", () => {
    vi.useFakeTimers();
    const { utterances } = installSpeechMock();
    render(<Passage text="One two three." />);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(highlightedText()).toBe("two");

    // No more boundary events arrive; the timing fallback still reaches the end.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(highlightedText()).toBe("three.");
  });

  test("pauses the fallback and resumes from the same word", () => {
    vi.useFakeTimers();
    const { utterances, synth } = installSpeechMock();
    render(<Passage text="One two." />);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    act(() => vi.advanceTimersByTime(100));

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    act(() => vi.advanceTimersByTime(5_000));
    expect(highlightedText()).toBe("One");
    expect(synth.pause).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(synth.resume).toHaveBeenCalledTimes(1);
    const firstWord = estimateWordDurationMs("One", 1, 1);
    act(() => vi.advanceTimersByTime(firstWord - 100 - 1));
    expect(highlightedText()).toBe("One");
    act(() => vi.advanceTimersByTime(1));
    expect(highlightedText()).toBe("two.");
  });

  test("clears the highlight when playback stops", async () => {
    const { utterances } = installSpeechMock();
    const user = userEvent.setup();
    render(<Passage />);

    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 8 }));
    expect(highlightedText()).toBe("care");

    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(highlightedText()).toBeNull();
    expect(screen.getByTestId("passage")).toHaveTextContent("I don't care");
  });

  test("scrolls the highlighted word into view", async () => {
    const { utterances } = installSpeechMock();
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<Passage />);

    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });

    scrollSpy.mockClear();
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 8 }));
    expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("does not scroll while the highlighted word stays visible", async () => {
    const { utterances } = installSpeechMock();
    const visible = { top: 100, left: 40, right: 120, bottom: 120, width: 80, height: 20, x: 40, y: 100, toJSON: () => ({}) } as DOMRect;
    const rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(visible);
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<Passage />);

    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    expect(highlightedText()).toBe("I");
    expect(scrollSpy).not.toHaveBeenCalled();

    rectSpy.mockReturnValue({ ...visible, top: 900, bottom: 920, y: 900 });
    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 8 }));
    expect(highlightedText()).toBe("care");
    expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("highlights spoken markdown through the CSS Custom Highlight API", () => {
    class FakeHighlight {
      ranges: Range[];
      constructor(...ranges: Range[]) { this.ranges = ranges; }
    }
    const highlights = new Map<string, FakeHighlight>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal("Highlight", FakeHighlight);
    const { utterances } = installSpeechMock();
    const markdown = "A **brave** new world.";
    const plain = markdownToPlainText(markdown);
    render(<ReadAloudPassage text={plain}>
      <ReadAloudButton />
      <SpokenMarkdown markdown={markdown} text={plain} />
    </ReadAloudPassage>);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["A"]);

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: plain.indexOf("brave") }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["brave"]);
    expect(screen.getByText("brave").tagName).toBe("STRONG");
  });
});
