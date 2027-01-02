import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LoopingSpeechDriver } from "@/features/speech/looping-speech-driver";
import { stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { CaptureTile } from "./capture-tile";
import { MomentPreviewProvider } from "./moment-preview-context";
import type { Capture, ImageCapture, MomentCapture, TextCapture } from "@/types/api";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

vi.mock("./youtube-moment-player", () => ({
  YouTubeMomentPlayer: ({ soundOn, onSoundChange, posterUrl, posterFit }: { soundOn?: boolean | undefined; onSoundChange?: ((soundOn: boolean) => void) | undefined; posterUrl?: string | null | undefined; posterFit?: string | undefined }) => (
    <div data-testid="youtube-preview" data-sound={soundOn ? "on" : "off"} data-poster={posterUrl ?? ""} data-fit={posterFit ?? ""}>
      <button type="button" aria-label={soundOn ? "Mute this moment" : "Unmute this moment"} onClick={() => onSoundChange?.(!soundOn)}>
        Toggle preview sound
      </button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const baseCapture = {
  id: "cap-1",
  status: "inbox" as const,
  originalFilename: null,
  subtitleStartMs: null,
  subtitleEndMs: null,
  contextText: null,
  contextSource: null,
  ocrStatus: "not_applicable" as const,
  ocrText: null,
  ocrConfidence: null,
  ocrWeakWords: null,
  translation: null,
  personalNote: null,
  sourceType: "article",
  sourceTitle: "Football news",
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  uploadedAt: "2026-09-19T12:00:00.000Z",
  curatedAt: null,
  updatedAt: "2026-09-19T12:00:00.000Z",
  imageUrl: null,
  captureSessionId: null,
  sessionName: null,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
};

const textCapture: TextCapture = {
  ...baseCapture,
  kind: "text",
  textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza",
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
};

const imageCapture: ImageCapture = {
  ...baseCapture,
  kind: "image",
  textContent: null,
  mimeType: "image/png",
  byteSize: 2048,
  width: 1200,
  height: 800,
  imageUrl: "/api/v1/captures/cap-1/image",
  ocrStatus: "applied",
  ocrText: "The rain stopped over the city before dawn.",
};

const contextText = "Oh, yeah. You tried to run me over with your car.";
const textWithContext: TextCapture = { ...textCapture, contextText };
const imageWithContext: ImageCapture = { ...imageCapture, contextText };

const momentCapture: MomentCapture = {
  ...baseCapture,
  kind: "moment",
  textContent: null,
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  contextText: "Va-t'en, espèce de crétin.",
  contextSource: "subtitle",
  sourceType: "YouTube",
  sourceTitle: "A French film scene",
  sourceDetail: "Cinema Clips",
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s",
  subtitleStartMs: 12_000,
  subtitleEndMs: 14_000,
  frameStatus: null,
};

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
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const synth = { speak, cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), speaking: false, pending: false, getVoices: () => [], addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, synth, utterances };
}

function renderTile(capture: Capture, overrides: Partial<ComponentProps<typeof CaptureTile>> = {}) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <LoopingSpeechDriver />
      <CaptureTile capture={capture} selecting={false} selected={false} onToggle={() => {}} {...overrides} />
    </MemoryRouter>,
  );
}

/** A real selection mode around one card, so taps update the props they own. */
function SelectionHarness({ capture = momentCapture, selecting: initialSelecting = true, selected: initialSelected = false }: {
  capture?: Capture;
  selecting?: boolean;
  selected?: boolean;
}) {
  const [selecting, setSelecting] = useState(initialSelecting);
  const [selected, setSelected] = useState(initialSelected ? [capture.id] : []);

  return <MemoryRouter initialEntries={["/"]}>
    <MomentPreviewProvider>
      <CaptureTile
        capture={capture}
        selecting={selecting}
        selected={selected.includes(capture.id)}
        onStartSelection={() => {
          setSelecting(true);
          setSelected([capture.id]);
        }}
        onToggle={() => setSelected(current => current.includes(capture.id) ? current.filter(id => id !== capture.id) : [...current, capture.id])}
      />
    </MomentPreviewProvider>
  </MemoryRouter>;
}

describe("capture tile", () => {
  test("shows the frame count only for a merged image capture", () => {
    const { rerender } = renderTile({ ...imageCapture, frameCount: 3 });
    expect(screen.getByLabelText("3 frames in this capture")).toBeInTheDocument();
    expect(screen.getByText("3 frames")).toBeInTheDocument();

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <CaptureTile capture={{ ...imageCapture, frameCount: 1 }} selecting={false} selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByLabelText(/frames in this capture/)).not.toBeInTheDocument();
    expect(screen.queryByText("1 frames")).not.toBeInTheDocument();
  });

  test("renders a text panel instead of an image", () => {
    render(<CaptureTile capture={textCapture} selecting selected={false} onToggle={() => {}} />);
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.getAllByText(/Brobbey hat-trick/).length).toBeGreaterThan(0);
    expect(document.querySelector("img")).toBeNull();
  });

  test("prefers an explicit context over the passage for the title", () => {
    render(<CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected={false} onToggle={() => {}} />);
    expect(screen.getByText("Title context")).toBeInTheDocument();
  });

  test("shows a cleared placeholder for a text capture without a passage", () => {
    renderTile({ ...textCapture, textContent: null, hasContent: false });

    expect(screen.getAllByText("Content cleared").length).toBeGreaterThan(0);
    expect(screen.getByText("Open to add text.")).toBeInTheDocument();
  });

  test("shows a cleared placeholder for an image capture without an image", () => {
    renderTile({ ...imageCapture, imageUrl: null, hasContent: false });

    expect(screen.getAllByText("Content cleared").length).toBeGreaterThan(0);
    expect(screen.getByText("Open to add an image.")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  test("loops the context of a text capture", async () => {
    const { speak, utterances } = installSpeechMock();
    renderTile(textWithContext);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe(contextText);
  });

  test("loops the context of an image capture", async () => {
    const { speak, utterances } = installSpeechMock();
    renderTile(imageWithContext);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe(contextText);
  });

  test("reads the context without its markdown syntax", async () => {
    const { utterances } = installSpeechMock();
    renderTile({ ...textCapture, contextText: `**${contextText}**` });

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(utterances[0]!.text).toBe(contextText);
  });

  test("highlights the looping context on the card and expands it while active", async () => {
    const { utterances } = installSpeechMock();
    renderTile(imageWithContext);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveClass("truncate");

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(heading).not.toHaveClass("truncate");
    expect(heading).toHaveTextContent(contextText);

    act(() => utterances[0]!.onstart?.());
    expect(heading.querySelector("mark")?.textContent).toBe("Oh,");

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(heading.querySelector("mark")?.textContent).toBe("yeah.");

    await userEvent.click(screen.getByRole("button", { name: "Stop looping context" }));
    expect(heading).toHaveClass("truncate");
    expect(heading.querySelector("mark")).toBeNull();
  });

  test("keeps a text capture heading clamped until its context is read aloud", async () => {
    const { utterances } = installSpeechMock();
    renderTile({ ...textWithContext, contextText: "**A long saved context that needs more than two lines to show in full when it is read aloud on a card.**" });
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveClass("line-clamp-2");

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(heading).not.toHaveClass("line-clamp-2");

    act(() => utterances[0]!.onstart?.());
    expect(heading.querySelector("mark")).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Stop looping context" }));
    expect(heading).toHaveClass("line-clamp-2");
  });

  test("hides the loop control for a text capture without context", () => {
    installSpeechMock();
    renderTile(textCapture);

    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("hides the loop control for an image capture without context", () => {
    installSpeechMock();
    renderTile(imageCapture);

    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("hides the loop control when the context is only whitespace", () => {
    installSpeechMock();
    renderTile({ ...textCapture, contextText: "   " });

    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("stops looping from the card", async () => {
    const { synth } = installSpeechMock();
    renderTile(textWithContext);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop looping context" }));

    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Loop context aloud" })).toBeInTheDocument();
  });

  test("keeps the loop control available in selection mode without toggling the capture", async () => {
    const { speak } = installSpeechMock();
    const onToggle = vi.fn();
    renderTile(textWithContext, { selecting: true, onToggle });

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  test("keeps reading when the card enters selection mode", async () => {
    installSpeechMock();
    const { rerender } = render(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={textWithContext} selecting={false} selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={textWithContext} selecting selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("hides the loop control when the browser cannot speak", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    renderTile(textWithContext);

    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("looping a card does not open the capture", async () => {
    installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<CaptureTile capture={textWithContext} selecting={false} selected={false} onToggle={() => {}} />} />
          <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();
  });

  test("starting one card returns the previous card to idle", async () => {
    installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={textWithContext} selecting={false} selected={false} onToggle={() => {}} />
        <CaptureTile capture={{ ...textWithContext, id: "cap-2", contextText: "A second passage to read." }} selecting={false} selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getAllByRole("button", { name: "Loop context aloud" })[0]!);
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Loop context aloud" })).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("loops the context on a double click without opening the capture", async () => {
    const { speak } = installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<><LoopingSpeechDriver /><CaptureTile capture={textWithContext} selecting={false} selected={false} onToggle={() => {}} /></>} />
          <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.dblClick(screen.getByRole("link"));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
    await new Promise(resolve => window.setTimeout(resolve, 300));
    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();
  });

  test("still opens a capture with context on a single click", async () => {
    installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<CaptureTile capture={textWithContext} selecting={false} selected={false} onToggle={() => {}} />} />
          <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("link"));

    expect(await screen.findByText("Capture detail", {}, { timeout: 1_000 })).toBeInTheDocument();
  });

  test("loops the context on a long press while starting selection", () => {
    vi.useFakeTimers();
    const { speak } = installSpeechMock();
    const onStartSelection = vi.fn();
    renderTile(textWithContext, { onStartSelection });
    const link = screen.getByRole("link");

    fireEvent.pointerDown(link, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    act(() => vi.advanceTimersByTime(500));

    expect(onStartSelection).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });
});

describe("capture tile moments", () => {
  test("renders a timestamped YouTube moment with its cover and list metadata", () => {
    renderTile(momentCapture);

    expect(screen.getByText("Moment")).toBeInTheDocument();
    expect(screen.getByText("00:12")).toBeInTheDocument();
    expect(screen.getAllByText("Va-t'en, espèce de crétin.").length).toBeGreaterThan(0);
    expect(document.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/captures/cap-1");
    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("does not loop an imported YouTube frame", () => {
    installSpeechMock();
    renderTile({
      ...imageCapture,
      contextText: "The rain stopped over the city.",
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 12_000,
      subtitleEndMs: 14_000,
    });

    expect(screen.queryByRole("button", { name: "Loop context aloud" })).not.toBeInTheDocument();
  });

  test("opens a sound-on preview when the card is hovered", async () => {
    const user = userEvent.setup();
    const { container } = renderTile(momentCapture);
    const wrapper = container.firstElementChild as HTMLElement;

    expect(screen.queryByTestId("youtube-preview")).not.toBeInTheDocument();
    await user.hover(wrapper);

    const preview = await screen.findByTestId("youtube-preview");
    expect(preview).toHaveAttribute("data-sound", "on");

    await user.click(screen.getByRole("button", { name: "Mute this moment" }));
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "off");
  });

  test("keeps the preview playing after the pointer leaves", async () => {
    const user = userEvent.setup();
    const { container } = renderTile(momentCapture);
    const wrapper = container.firstElementChild as HTMLElement;

    await user.hover(wrapper);
    await screen.findByTestId("youtube-preview");

    await user.unhover(wrapper);
    await new Promise(resolve => window.setTimeout(resolve, 300));

    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");
  });

  test("keeps the preview playing when focus leaves the card", async () => {
    const user = userEvent.setup();
    renderTile(momentCapture);

    await user.tab();
    await screen.findByTestId("youtube-preview");

    await user.click(document.body);

    expect(screen.getByTestId("youtube-preview")).toBeInTheDocument();
  });

  test("opens the preview from keyboard focus", async () => {
    const user = userEvent.setup();
    renderTile(momentCapture);

    await user.tab();

    expect(await screen.findByTestId("youtube-preview")).toBeInTheDocument();
  });

  test("keeps a deliberate mute when focus stays in the preview controls", async () => {
    const user = userEvent.setup();
    renderTile(momentCapture);

    await user.tab();
    await screen.findByTestId("youtube-preview");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "off");

    // Focusing the sound button schedules the preview's open delay again; it
    // must not close over the card's newer sound intent and unmute the video.
    await new Promise(resolve => window.setTimeout(resolve, 300));

    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "off");
  });

  test("previews an imported YouTube frame that still carries cue timing", async () => {
    const user = userEvent.setup();
    const { container } = renderTile({
      ...imageCapture,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 12_000,
      subtitleEndMs: 14_000,
    });

    await user.hover(container.firstElementChild as HTMLElement);

    expect(await screen.findByTestId("youtube-preview")).toBeInTheDocument();
  });

  test("uses the YouTube thumbnail as the loading poster for a timestamp-only moment", async () => {
    const user = userEvent.setup();
    const { container } = renderTile(momentCapture);

    await user.hover(container.firstElementChild as HTMLElement);

    const preview = await screen.findByTestId("youtube-preview");
    expect(preview).toHaveAttribute("data-poster", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
    expect(preview).toHaveAttribute("data-fit", "cover");
  });

  test("keeps a saved frame as the poster instead of the thumbnail", async () => {
    const user = userEvent.setup();
    const frame: ImageCapture = {
      ...imageCapture,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 12_000,
      subtitleEndMs: 14_000,
    };
    const { container } = renderTile(frame);

    await user.hover(container.firstElementChild as HTMLElement);

    const preview = await screen.findByTestId("youtube-preview");
    expect(preview).toHaveAttribute("data-poster", "/api/v1/captures/cap-1/image");
    expect(preview).toHaveAttribute("data-fit", "contain");
  });

  test("does not preview a card without a YouTube moment", async () => {
    const user = userEvent.setup();
    const { container } = renderTile(imageCapture);

    await user.hover(container.firstElementChild as HTMLElement);
    await new Promise(resolve => window.setTimeout(resolve, 300));

    expect(screen.queryByTestId("youtube-preview")).not.toBeInTheDocument();
  });

  test("keeps selection taps free of the preview", async () => {
    const user = userEvent.setup();
    const { container } = render(<CaptureTile capture={momentCapture} selecting selected={false} onToggle={() => {}} />);

    await user.hover(container.firstElementChild as HTMLElement);
    await new Promise(resolve => window.setTimeout(resolve, 300));

    expect(screen.queryByTestId("youtube-preview")).not.toBeInTheDocument();
  });

  test("plays with sound on a double click without opening the capture", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<CaptureTile capture={momentCapture} selecting={false} selected={false} onToggle={() => {}} />} />
          <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await user.dblClick(screen.getByRole("link"));

    expect(await screen.findByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");
    await new Promise(resolve => window.setTimeout(resolve, 300));
    expect(screen.queryByText("Capture detail")).not.toBeInTheDocument();
  });

  test("still opens the capture on a single click", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<CaptureTile capture={momentCapture} selecting={false} selected={false} onToggle={() => {}} />} />
          <Route path="/captures/:captureId" element={<p>Capture detail</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("link"));

    expect(await screen.findByText("Capture detail", {}, { timeout: 1_000 })).toBeInTheDocument();
  });

  test("keeps one preview mounted when the pointer moves between cards", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <MomentPreviewProvider>
          <CaptureTile capture={momentCapture} selecting={false} selected={false} onToggle={() => {}} />
          <CaptureTile capture={{ ...momentCapture, id: "cap-2" }} selecting={false} selected={false} onToggle={() => {}} />
        </MomentPreviewProvider>
      </MemoryRouter>,
    );

    const wrappers = container.querySelectorAll<HTMLElement>(".capture-tile");
    await user.hover(wrappers[0]!);
    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());

    await user.hover(wrappers[1]!);

    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-2"]')).not.toBeNull());
    expect(screen.getAllByTestId("youtube-preview")).toHaveLength(1);
    expect(wrappers[1]).toHaveAttribute("data-preview-active");
    expect(wrappers[0]).not.toHaveAttribute("data-preview-active");
  });

  test.each([
    ["queued", "Frame queued"],
    ["processing", "Rendering frame"],
    ["failed", "Frame failed"],
  ] as const)("labels the %s frame state", (frameStatus, label) => {
    renderTile({ ...momentCapture, frameStatus });
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  test("does not show the auto-caption sticker for a moment", () => {
    renderTile({ ...momentCapture, contextSource: "subtitle_auto" });
    expect(screen.queryByText("Auto caption")).not.toBeInTheDocument();
  });

  test("selects a moment from its media area", async () => {
    const onToggle = vi.fn();
    render(<CaptureTile capture={momentCapture} selecting selected={false} onToggle={onToggle} />);

    await userEvent.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  test("selecting a moment plays its preview with sound", async () => {
    const user = userEvent.setup();
    render(<SelectionHarness />);

    await user.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));

    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");
    expect(screen.getByRole("group", { name: "Moment preview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deselect Va-t'en, espèce de crétin." })).toBeInTheDocument();
  });

  test("selecting an imported YouTube frame plays its preview", async () => {
    const user = userEvent.setup();
    const frame: ImageCapture = {
      ...imageCapture,
      contextText: "The rain stopped over the city.",
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 12_000,
      subtitleEndMs: 14_000,
    };
    render(<SelectionHarness capture={frame} />);

    await user.click(screen.getByRole("button", { name: "Select The rain stopped over the city." }));

    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");
  });

  test("deselecting a moment stops its preview", async () => {
    const user = userEvent.setup();
    render(<SelectionHarness selected />);

    await user.click(screen.getByRole("button", { name: "Deselect Va-t'en, espèce de crétin." }));
    await waitFor(() => expect(document.querySelector("[data-preview-for]")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));
    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());
  });

  test("selecting another moment replaces the playing preview", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <MomentPreviewProvider>
          <CaptureTile capture={momentCapture} selecting selected={false} onToggle={() => {}} />
          <CaptureTile capture={{ ...momentCapture, id: "cap-2", contextText: "A second moment." }} selecting selected={false} onToggle={() => {}} />
        </MomentPreviewProvider>
      </MemoryRouter>,
    );
    const wrappers = container.querySelectorAll<HTMLElement>(".capture-tile");

    await user.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));
    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Select A second moment." }));

    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-2"]')).not.toBeNull());
    expect(screen.getAllByTestId("youtube-preview")).toHaveLength(1);
    expect(wrappers[1]).toHaveAttribute("data-preview-active");
    expect(wrappers[0]).not.toHaveAttribute("data-preview-active");
  });

  test("deselecting another moment leaves the active preview playing", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <MomentPreviewProvider>
          <CaptureTile capture={momentCapture} selecting selected={false} onToggle={() => {}} />
          <CaptureTile capture={{ ...momentCapture, id: "cap-2", contextText: "A second moment." }} selecting selected onToggle={() => {}} />
        </MomentPreviewProvider>
      </MemoryRouter>,
    );
    const wrappers = container.querySelectorAll<HTMLElement>(".capture-tile");

    await user.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));
    await user.click(screen.getByRole("button", { name: "Deselect A second moment." }));

    await waitFor(() => expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull());
    expect(wrappers[0]).toHaveAttribute("data-preview-active");
  });

  test("entering selection mode closes a hover preview", async () => {
    const user = userEvent.setup();
    const { container, rerender } = renderTile(momentCapture);
    await user.hover(container.firstElementChild as HTMLElement);
    await screen.findByTestId("youtube-preview");

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={momentCapture} selecting selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.queryByTestId("youtube-preview")).not.toBeInTheDocument());
  });

  test("selecting every capture stays silent", async () => {
    const user = userEvent.setup();
    const { container, rerender } = renderTile(momentCapture);
    await user.hover(container.firstElementChild as HTMLElement);
    await screen.findByTestId("youtube-preview");

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={momentCapture} selecting selected onToggle={() => {}} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.queryByTestId("youtube-preview")).not.toBeInTheDocument());
  });

  test("long-pressing a moment enters selection and plays it", () => {
    vi.useFakeTimers();
    render(<SelectionHarness selecting={false} />);
    const link = screen.getByRole("link");

    fireEvent.pointerDown(link, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    act(() => vi.advanceTimersByTime(500));

    expect(document.querySelector('[data-preview-for="cap-1"]')).not.toBeNull();
    expect(screen.getByTestId("youtube-preview")).toHaveAttribute("data-sound", "on");
    expect(screen.getByRole("button", { name: "Deselect Va-t'en, espèce de crétin." })).toBeInTheDocument();
  });
});

describe("capture tile selection", () => {
  test("toggles the selection from the media area only", async () => {
    const onToggle = vi.fn();
    render(<CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected={false} onToggle={onToggle} />);

    await userEvent.click(screen.getByRole("button", { name: "Select Title context" }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("heading", { name: "Title context" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  test("marks the media toggle as pressed while selected", () => {
    render(<CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected onToggle={() => {}} />);

    expect(screen.getByRole("button", { name: "Deselect Title context" })).toHaveAttribute("aria-pressed", "true");
  });

  test("announces the checked Selected sticker instead of the status sticker", () => {
    render(<CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected onToggle={() => {}} />);

    expect(screen.getByText("Selected")).toBeInTheDocument();
    expect(screen.queryByText("Inbox")).not.toBeInTheDocument();
  });

  test("dims an unselected tile only while another capture is selected", () => {
    const { container, rerender } = render(
      <CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected={false} dimUnselected onToggle={() => {}} />,
    );
    expect(container.firstElementChild).toHaveClass("opacity-60");

    rerender(
      <CaptureTile capture={{ ...textCapture, contextText: "Title context" }} selecting selected dimUnselected onToggle={() => {}} />,
    );
    expect(container.firstElementChild).not.toHaveClass("opacity-60");
  });

  test("wraps a selected capture's full context instead of truncating it", () => {
    const { rerender } = renderTile(imageWithContext);
    const resting = screen.getByRole("heading", { name: contextText });
    expect(resting).toHaveClass("truncate");
    expect(resting).toHaveClass("group-hover:whitespace-normal");
    expect(resting).toHaveClass("group-focus-within:whitespace-normal");

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <CaptureTile capture={imageWithContext} selecting selected onToggle={() => {}} />
      </MemoryRouter>,
    );

    const heading = screen.getByRole("heading", { name: contextText });
    expect(heading).not.toHaveClass("truncate");
    expect(heading).toHaveClass("break-words");
  });

  test("keeps a text capture's passage clamped in every state", () => {
    const longPassage = "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in an eight-goal extravaganza that kept every supporter on their feet until the final whistle.";
    const capture: TextCapture = { ...textCapture, textContent: longPassage };
    const { rerender } = renderTile(capture);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveClass("line-clamp-2");
    expect(heading).not.toHaveClass("group-hover:whitespace-normal");
    expect(heading).not.toHaveClass("group-focus-within:whitespace-normal");
    expect(heading.textContent).toMatch(/…$/);

    rerender(
      <MemoryRouter initialEntries={["/"]}>
        <CaptureTile capture={capture} selecting selected onToggle={() => {}} />
      </MemoryRouter>,
    );

    const selectedHeading = screen.getByRole("heading", { level: 2 });
    expect(selectedHeading).toHaveClass("line-clamp-2");
    expect(selectedHeading).not.toHaveClass("group-hover:whitespace-normal");
    expect(selectedHeading.textContent).toBe(heading.textContent);
  });

  test("selecting a capture starts its context loop", async () => {
    const { speak, utterances } = installSpeechMock();
    const onToggle = vi.fn();
    renderTile(textWithContext, { selecting: true, onToggle });

    await userEvent.click(screen.getByRole("button", { name: `Select ${contextText}` }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe(contextText);
  });

  test("selecting a capture that already loops keeps the reader running", async () => {
    const { speak, synth } = installSpeechMock();
    renderTile(textWithContext, { selecting: true });

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    await userEvent.click(screen.getByRole("button", { name: `Select ${contextText}` }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(synth.cancel).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("deselecting a capture stops its context loop", async () => {
    const { synth } = installSpeechMock();
    const onToggle = vi.fn();
    renderTile(textWithContext, { selecting: true, selected: true, onToggle });

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    await userEvent.click(screen.getByRole("button", { name: `Deselect ${contextText}` }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Loop context aloud" })).toBeInTheDocument();
  });

  test("deselecting another capture leaves the active loop reading", async () => {
    installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={textWithContext} selecting selected onToggle={() => {}} />
        <CaptureTile capture={{ ...textWithContext, id: "cap-2", contextText: "A second passage to read." }} selecting selected onToggle={() => {}} />
      </MemoryRouter>,
    );
    const firstTile = document.getElementById("capture-cap-1")!;
    const secondTile = document.getElementById("capture-cap-2")!;

    await userEvent.click(within(firstTile.parentElement!).getByRole("button", { name: "Loop context aloud" }));
    await userEvent.click(within(secondTile).getByRole("button", { name: "Deselect A second passage to read." }));

    expect(within(firstTile.parentElement!).getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("selecting another capture replaces the looping reader", async () => {
    const { speak, utterances } = installSpeechMock();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <LoopingSpeechDriver />
        <CaptureTile capture={textWithContext} selecting selected={false} onToggle={() => {}} />
        <CaptureTile capture={{ ...textWithContext, id: "cap-2", contextText: "A second passage to read." }} selecting selected={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: `Select ${contextText}` }));
    await userEvent.click(screen.getByRole("button", { name: "Select A second passage to read." }));

    expect(speak).toHaveBeenCalledTimes(2);
    expect(utterances.map(utterance => utterance.text)).toEqual([contextText, "A second passage to read."]);
    expect(within(document.getElementById("capture-cap-1")!.parentElement!).getByRole("button", { name: "Loop context aloud" })).toBeInTheDocument();
    expect(within(document.getElementById("capture-cap-2")!.parentElement!).getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("selecting a YouTube moment does not start the reader", async () => {
    const { speak } = installSpeechMock();
    const onToggle = vi.fn();
    renderTile(momentCapture, { selecting: true, onToggle });

    await userEvent.click(screen.getByRole("button", { name: "Select Va-t'en, espèce de crétin." }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });

  test("selecting a capture without context does not start the reader", async () => {
    const { speak } = installSpeechMock();
    const onToggle = vi.fn();
    renderTile(textCapture, { selecting: true, onToggle });

    await userEvent.click(screen.getByRole("button", { name: /^Select Manchester City/ }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });
});
