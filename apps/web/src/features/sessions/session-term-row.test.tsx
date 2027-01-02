import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CaptureFrame, SessionTermEntry } from "@/types/api";
import { SessionTermRow } from "./session-term-row";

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
  const speak = vi.fn((utterance: MockUtterance) => { utterances.push(utterance); });
  const cancel = vi.fn();
  const synth = { speak, cancel, pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  const highlights = new Map<string, FakeHighlight>();
  vi.stubGlobal("CSS", { highlights });
  vi.stubGlobal("Highlight", FakeHighlight);
  return { speak, cancel, utterances };
}

function makeEntry(overrides: Partial<SessionTermEntry> = {}): SessionTermEntry {
  return {
    id: "encounter-1",
    surfaceForm: "alpha form",
    meaningInContext: "A **meaning** recorded here.",
    recognition: "familiar",
    note: null,
    createdAt: "2026-09-19T12:00:00.000Z",
    term: { id: "term-1", canonicalForm: "alpha", normalizedForm: "alpha", partOfSpeech: "noun" },
    capture: {
      id: "cap-1",
      status: "curated",
      kind: "image",
      textContent: null,
      contextText: "The **Committee** thanks the witness.",
      translation: null,
      personalNote: null,
      sourceType: null,
      sourceTitle: "A film frame",
      sourceDetail: null,
      sourceUrl: null,
      subtitleStartMs: null,
      subtitleEndMs: null,
      encounteredAt: null,
      uploadedAt: "2026-09-19T12:00:00.000Z",
      curatedAt: "2026-09-19T12:00:00.000Z",
      imageUrl: "https://cdn.example/cap-1.webp",
    },
    ...overrides,
  };
}

function makeFrame(id: string, imageUrl: string | null, isPrimary = false): CaptureFrame {
  return {
    id,
    isPrimary,
    sourceCaptureId: `source-${id}`,
    imageUrl,
    mimeType: imageUrl ? "image/webp" : null,
    width: imageUrl ? 100 : null,
    height: imageUrl ? 50 : null,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    sourceUrl: null,
  };
}

function renderRow(entry: SessionTermEntry, frames?: CaptureFrame[]) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<SessionTermRow entry={entry} frames={frames} sessionId="session-1" sort="recent" query="" />} />
        <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("SessionTermRow", () => {
  test("shows resolved Context with read-aloud and capture Translation", async () => {
    const { speak, cancel, utterances } = installSpeechMock();
    const user = userEvent.setup();
    const longTranslation = ["**Komite** berterima kasih kepada saksi.", ...Array.from({ length: 20 }, (_, index) => `Kalimat terjemahan ${index + 1} yang panjang.`)].join("\n\n");
    renderRow(makeEntry({
      capture: { ...makeEntry().capture, translation: longTranslation },
    }));

    expect(screen.getByText("Context")).toBeInTheDocument();
    expect(screen.getByText("Committee").tagName).toBe("STRONG");
    expect(screen.getByText("Komite").tagName).toBe("STRONG");

    const play = screen.getByRole("button", { name: "Play context sentence" });
    await user.click(play);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("The Committee thanks the witness.");
    act(() => utterances[0]!.onstart?.());
    await user.click(screen.getByRole("button", { name: "Play context sentence" }));
    expect(cancel).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Show full translation" }));
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
  });

  test("prefers the anchored paragraph and hides Context on text captures", () => {
    const image = makeEntry({
      threadItem: { id: "p2", position: 2, text: "Anchored paragraph context." },
      capture: { ...makeEntry().capture, contextText: "Capture fallback context." },
    });
    const { unmount } = renderRow(image);
    expect(screen.getByText("Anchored paragraph context.")).toBeInTheDocument();
    expect(screen.queryByText("Capture fallback context.")).not.toBeInTheDocument();
    unmount();

    renderRow(makeEntry({
      capture: {
        ...makeEntry().capture,
        kind: "text",
        textContent: "Passage body.",
        contextText: "Text capture context should not repeat.",
        imageUrl: null,
      },
    }));
    expect(screen.queryByText("Context")).not.toBeInTheDocument();
    expect(screen.queryByText("Text capture context should not repeat.")).not.toBeInTheDocument();
  });

  test("hides capture Translation when it is empty", () => {
    renderRow(makeEntry({ capture: { ...makeEntry().capture, translation: "   " } }));
    expect(screen.queryByText("Translation")).not.toBeInTheDocument();
  });

  test("opens capture detail on a single click", async () => {
    const user = userEvent.setup();
    renderRow(makeEntry());
    await user.click(screen.getByRole("link", { name: /Open capture from/ }));
    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();
    expect(await screen.findByText("Capture detail", {}, { timeout: 1_000 })).toBeInTheDocument();
  });

  test("opens the image viewer on a double click without navigating", async () => {
    const user = userEvent.setup();
    renderRow(makeEntry());
    await user.dblClick(screen.getByRole("link", { name: /Open capture from/ }));

    expect(await screen.findByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();
  });

  test("opens the viewer from the enlarge button and returns focus on close", async () => {
    const user = userEvent.setup();
    renderRow(makeEntry());
    const enlarge = screen.getByRole("button", { name: "Enlarge image" });
    await user.click(enlarge);
    expect(await screen.findByRole("dialog", { name: "Image detail viewer" })).toBeInTheDocument();
    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();

    act(() => { screen.getByRole("button", { name: "Close image viewer" }).click(); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Image detail viewer" })).not.toBeInTheDocument());
    expect(enlarge).toHaveFocus();
  });

  test("only offers the zoom affordance for image captures with a preview", () => {
    const { unmount } = renderRow(makeEntry({
      capture: { ...makeEntry().capture, kind: "image", imageUrl: null },
    }));
    expect(screen.queryByRole("button", { name: "Enlarge image" })).not.toBeInTheDocument();
    unmount();

    renderRow(makeEntry({
      capture: { ...makeEntry().capture, kind: "text", textContent: "Passage body.", imageUrl: null },
    }));
    expect(screen.queryByRole("button", { name: "Enlarge image" })).not.toBeInTheDocument();
  });

  test("shows a cleared placeholder for image and text previews without content", () => {
    const { unmount } = renderRow(makeEntry({
      capture: { ...makeEntry().capture, kind: "image", imageUrl: null },
    }));
    expect(screen.getByText("Content cleared")).toBeInTheDocument();
    unmount();

    renderRow(makeEntry({
      capture: { ...makeEntry().capture, kind: "text", textContent: null, contextText: null, imageUrl: null },
    }));
    expect(screen.getByText("Content cleared")).toBeInTheDocument();
  });

  test("previews the encounter frame and browses merged frames in the viewer", async () => {
    const user = userEvent.setup();
    const frames = [
      makeFrame("frame-1", "https://cdn.example/frame-1.webp", true),
      makeFrame("frame-2", "https://cdn.example/frame-2.webp"),
      makeFrame("frame-3", "https://cdn.example/frame-3.webp"),
    ];
    renderRow(makeEntry({ frameId: "frame-2", capture: { ...makeEntry().capture, imageUrl: null } }), frames);

    expect(screen.getByAltText("The Committee thanks the witness. — frame 2 of 3")).toHaveAttribute("src", "https://cdn.example/frame-2.webp");
    expect(screen.getByLabelText("Frame 2 of 3")).toHaveTextContent("2 / 3");
    expect(screen.getByRole("link", { name: /Open capture from/ })).toHaveAttribute("href", "/captures/cap-1?from=session&sessionId=session-1&frame=frame-2");

    await user.click(screen.getByRole("button", { name: "Enlarge image" }));
    const viewer = await screen.findByRole("dialog", { name: "Image detail viewer" });
    expect(within(viewer).getByText("Frame 2 / 3")).toBeInTheDocument();
    expect(within(viewer).getByRole("img")).toHaveAttribute("src", "https://cdn.example/frame-2.webp");

    await user.click(within(viewer).getByRole("button", { name: "Next image" }));
    expect(within(viewer).getByText("Frame 3 / 3")).toBeInTheDocument();
    expect(within(viewer).getByRole("img")).toHaveAttribute("src", "https://cdn.example/frame-3.webp");
    expect(within(viewer).getByRole("button", { name: "Next image" })).toBeDisabled();

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(within(viewer).getByText("Frame 2 / 3")).toBeInTheDocument();
    await user.click(within(viewer).getByRole("button", { name: "Previous image" }));
    expect(within(viewer).getByText("Frame 1 / 3")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "Previous image" })).toBeDisabled();
  });

  test("falls back to the primary frame and hides the badge for one image", () => {
    const { unmount } = renderRow(
      makeEntry({ frameId: "missing-frame", capture: { ...makeEntry().capture, imageUrl: null } }),
      [
        makeFrame("frame-1", "https://cdn.example/frame-1.webp"),
        makeFrame("frame-2", "https://cdn.example/frame-2.webp", true),
      ],
    );
    expect(screen.getByAltText("The Committee thanks the witness. — frame 2 of 2")).toHaveAttribute("src", "https://cdn.example/frame-2.webp");
    expect(screen.getByLabelText("Frame 2 of 2")).toHaveTextContent("2 / 2");
    expect(screen.getByRole("link", { name: /Open capture from/ })).toHaveAttribute("href", "/captures/cap-1?from=session&sessionId=session-1");
    unmount();

    renderRow(makeEntry());
    expect(screen.getByAltText("The Committee thanks the witness.")).toHaveAttribute("src", "https://cdn.example/cap-1.webp");
    expect(screen.queryByText(/^\d+ \/ \d+$/)).not.toBeInTheDocument();
  });

  test("keeps far rows as a light preview until they approach the viewport", () => {
    installSpeechMock();
    const observers: Array<{ callback: IntersectionObserverCallback; target: Element }> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) { observers.push({ callback: this.callback, target }); }
      disconnect() {}
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 5000, bottom: 5600, left: 0, right: 300, width: 300, height: 600, x: 0, y: 5000, toJSON: () => ({}),
    });

    renderRow(makeEntry());

    expect(document.querySelector("[data-markdown]")).toBeNull();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play pronunciation of “alpha”" })).not.toBeInTheDocument();
    expect(screen.getByText("A meaning recorded here.")).toBeInTheDocument();
    expect(screen.getByText("The Committee thanks the witness.")).toBeInTheDocument();
    expect(observers).toHaveLength(1);

    act(() => {
      observers[0]!.callback([{ target: observers[0]!.target, isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(document.querySelectorAll("[data-markdown]").length).toBeGreaterThan(0);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://cdn.example/cap-1.webp");
    expect(screen.getByRole("button", { name: "Play pronunciation of “alpha”" })).toBeInTheDocument();
  });
});
