import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
import { ContextSentence } from "./context-sentence";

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

class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) { this.ranges = ranges; }
}

function installSpeechMock() {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const cancel = vi.fn();
  const synth = { speak, cancel, pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, cancel, utterances };
}

function installCssHighlights() {
  const highlights = new Map<string, FakeHighlight>();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal("Highlight", FakeHighlight);
  return highlights;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("context sentence speech", () => {
  test("reads the context sentence aloud and highlights each spoken word in place", async () => {
    const { speak, cancel, utterances } = installSpeechMock();
    const highlights = installCssHighlights();
    const user = userEvent.setup();
    render(<ContextSentence text="**shelled out** for pay-per-view" />);

    expect(screen.getByText("shelled out").tagName).toBe("STRONG");
    await user.click(screen.getByRole("button", { name: "Play context sentence" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("shelled out for pay-per-view");
    expect(utterances[0]!.lang).toBe("en-US");
    const button = screen.getByRole("button", { name: "Play context sentence" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("data-starting", "true");

    act(() => utterances[0]!.onstart?.());
    expect(button).not.toBeDisabled();
    expect(button).not.toHaveAttribute("data-starting");
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["shelled"]);

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 13 }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["for"]);
    expect(screen.getByText("shelled out").tagName).toBe("STRONG");

    await user.click(screen.getByRole("button", { name: "Play context sentence" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);
  });

  test("hides the control when speech is unsupported or the sentence is empty", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    const { rerender } = render(<ContextSentence text="A context." />);
    expect(screen.queryByRole("button", { name: "Play context sentence" })).not.toBeInTheDocument();

    installSpeechMock();
    rerender(<ContextSentence text="   " />);
    expect(screen.queryByRole("button", { name: "Play context sentence" })).not.toBeInTheDocument();
  });
});
