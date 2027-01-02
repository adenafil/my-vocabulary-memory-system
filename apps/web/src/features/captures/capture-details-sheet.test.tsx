import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CaptureDetailsSheet, CaptureDetailsSummary, CaptureDetailsViewSheet } from "./capture-details-sheet";
import type { CaptureDetailsValues } from "./capture-details-schema";
import { formatSubtitleTimecode } from "@/lib/utils";
import { ApiError } from "@/lib/api-client";
import { LoopingSpeechDriver } from "@/features/speech/looping-speech-driver";
import { getLoopingSpeech, stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { READ_ALOUD_HIGHLIGHT_NAME } from "@/lib/markdown-highlight";
import type { Capture, ImageCapture, MomentCapture, TextCapture } from "@/types/api";

function installSpeechSupport() {
  vi.stubGlobal("speechSynthesis", { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] });
}

const baseCapture = {
  id: "cap-1",
  status: "inbox" as const,
  originalFilename: null,
  subtitleStartMs: null,
  subtitleEndMs: null,
  contextText: "The rain stopped over the city.",
  contextSource: "subtitle" as const,
  ocrStatus: "not_applicable" as const,
  ocrText: null,
  ocrConfidence: null,
  ocrWeakWords: null,
  translation: null,
  personalNote: null,
  sourceType: "film",
  sourceTitle: "A film",
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  uploadedAt: "2026-09-19T12:00:00.000Z",
  curatedAt: null,
  updatedAt: "2026-09-19T12:00:00.000Z",
  imageUrl: "/api/v1/captures/cap-1/image",
  captureSessionId: null,
  sessionName: null,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
};

const imageCapture: ImageCapture = {
  ...baseCapture,
  kind: "image",
  textContent: null,
  mimeType: "image/png",
  byteSize: 2048,
  width: 1200,
  height: 800,
};

const momentCapture: MomentCapture = {
  ...baseCapture,
  kind: "moment",
  textContent: null,
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  imageUrl: null,
  contextSource: "subtitle",
  sourceType: "YouTube",
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  subtitleStartMs: 12_000,
  subtitleEndMs: 14_000,
  frameStatus: null,
};

function SheetHarness({
  capture,
  onSave = event => event.preventDefault(),
  onReplaceImage,
  onClearContent,
  contentPending = false,
  contentError = null,
}: {
  capture: Capture;
  onSave?: (event: React.FormEvent<HTMLFormElement>) => void;
  onReplaceImage?: (file: File) => void;
  onClearContent?: () => void;
  contentPending?: boolean;
  contentError?: Error | null;
}) {
  const form = useForm<CaptureDetailsValues>({
    defaultValues: {
      textContent: capture.kind === "text" ? capture.textContent ?? "" : "",
      contextText: "An unsaved draft.",
      translation: "",
      personalNote: "",
      sourceType: "",
      sourceTitle: "",
      sourceDetail: "",
      sourceUrl: "",
      encounteredAt: "",
      subtitleStart: capture.subtitleStartMs === null ? "" : formatSubtitleTimecode(capture.subtitleStartMs),
      subtitleEnd: capture.subtitleEndMs === null ? "" : formatSubtitleTimecode(capture.subtitleEndMs),
    },
  });
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CaptureDetailsSheet
      capture={capture}
      form={form}
      open
      onOpenChange={() => {}}
      contextDraft="An unsaved draft."
      pending={false}
      errorMessage={null}
      onSave={onSave}
      onExtractFromScreenshot={() => {}}
      onAddSubtitleCue={() => {}}
      {...(onReplaceImage ? { onReplaceImage } : {})}
      {...(onClearContent ? { onClearContent } : {})}
      contentPending={contentPending}
      contentError={contentError}
    />
  </QueryClientProvider>;
}

const textCapture: TextCapture = {
  ...baseCapture,
  kind: "text",
  textContent: "Saved passage.",
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  imageUrl: null,
};

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("capture details summary looping", () => {
  test("offers to loop the saved Context", async () => {
    installSpeechSupport();
    render(<CaptureDetailsSummary capture={imageCapture} />);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "The rain stopped over the city." });
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("does not offer looping for a YouTube capture", () => {
    installSpeechSupport();
    render(<CaptureDetailsSummary capture={momentCapture} />);

    expect(screen.queryByRole("button", { name: /loop .* aloud/i })).not.toBeInTheDocument();
  });

  test("does not offer looping when Context is empty", () => {
    installSpeechSupport();
    render(<CaptureDetailsSummary capture={{ ...imageCapture, contextText: null }} />);

    expect(screen.queryByRole("button", { name: /loop .* aloud/i })).not.toBeInTheDocument();
  });

  test("shows the PDF page metadata and page text panel", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const pdfCapture: ImageCapture = {
      ...imageCapture,
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello page text",
      pdfTextSpans: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" }],
    };
    render(<SheetHarness capture={pdfCapture} />);

    expect(screen.getByText("Page text")).toBeInTheDocument();
    expect(screen.getByText(/Annual Report · Page 2 of 5/)).toBeInTheDocument();
    expect(screen.getByText("Hello page text")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /copy page text/i }));
    expect(writeText).toHaveBeenCalledWith("Hello page text");
  });

  test("summarizes a PDF capture by document and page", () => {
    render(<CaptureDetailsSummary capture={{
      ...imageCapture,
      contextText: null,
      translation: null,
      personalNote: null,
      sourceType: null,
      sourceTitle: null,
      pdfPageNumber: 3,
      pdfPageCount: 9,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Text",
      pdfTextSpans: [],
    }} />);

    expect(screen.getByText(/Annual Report · Page 3 of 9/)).toBeInTheDocument();
  });

  test("highlights the spoken word in markdown context and expands the clip while looping", async () => {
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
    const highlights = new Map<string, FakeHighlight>();
    const utterances: MockUtterance[] = [];
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal("Highlight", FakeHighlight);
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("speechSynthesis", {
      speak: vi.fn((utterance: MockUtterance) => utterances.push(utterance)),
      cancel: vi.fn(),
      getVoices: () => [],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    render(<>
      <LoopingSpeechDriver />
      <CaptureDetailsSummary capture={{ ...imageCapture, contextText: "A **bright** new day." }} />
    </>);
    const markdown = document.querySelector("[data-markdown]") as HTMLElement | null;
    expect(markdown).not.toBeNull();
    expect(markdown).toHaveClass("line-clamp-3");
    expect(screen.getByText("bright").tagName).toBe("STRONG");

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(markdown).not.toHaveClass("line-clamp-3");
    expect(utterances[0]!.text).toBe("A bright new day.");

    act(() => utterances[0]!.onstart?.());
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["A"]);

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 2 }));
    expect(highlights.get(READ_ALOUD_HIGHLIGHT_NAME)?.ranges.map(range => range.toString())).toEqual(["bright"]);
    expect(screen.getByText("bright").tagName).toBe("STRONG");

    await userEvent.click(screen.getByRole("button", { name: "Stop looping context" }));
    expect(markdown).toHaveClass("line-clamp-3");
    expect(highlights.has(READ_ALOUD_HIGHLIGHT_NAME)).toBe(false);
  });
});

describe("capture details view sheet", () => {
  test("shows saved details without editable fields", () => {
    render(<CaptureDetailsViewSheet
      capture={{ ...imageCapture, personalNote: "Keep **this**." }}
      open
      onOpenChange={() => {}}
    />);

    const dialog = screen.getByRole("dialog", { name: "Capture details" });
    expect(within(dialog).getByText("this").tagName).toBe("STRONG");
    expect(within(dialog).getByText("Read-only")).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });
});

describe("capture details sheet looping", () => {
  test("loops the saved Context instead of the unsaved draft", async () => {
    installSpeechSupport();
    render(<SheetHarness capture={imageCapture} />);

    await userEvent.click(screen.getByRole("button", { name: "Loop saved context aloud" }));

    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "The rain stopped over the city." });
  });

  test("does not offer looping for a YouTube capture", () => {
    installSpeechSupport();
    render(<SheetHarness capture={momentCapture} />);

    expect(screen.queryByRole("button", { name: /loop .* aloud/i })).not.toBeInTheDocument();
  });
});

describe("capture details moment timing", () => {
  test("shows the saved cue timing and the padded playback window", () => {
    render(<SheetHarness capture={momentCapture} />);

    expect(screen.getByLabelText("Start")).toHaveValue("00:00:12");
    expect(screen.getByLabelText("End")).toHaveValue("00:00:14");
    expect(screen.getByText(/plays 00:00:11\.800–00:00:14\.500/)).toBeInTheDocument();
  });

  test("nudges the cue end in half-second steps", async () => {
    const user = userEvent.setup();
    render(<SheetHarness capture={momentCapture} />);

    await user.click(screen.getByRole("button", { name: "Move end 0.5 seconds earlier" }));

    expect(screen.getByLabelText("End")).toHaveValue("00:00:13.500");
    expect(screen.getByText(/plays 00:00:11\.800–00:00:14/)).toBeInTheDocument();
  });

  test("edits the continuous window of a merged capture", () => {
    render(<SheetHarness capture={{ ...momentCapture, frameCount: 2 }} />);

    expect(screen.getByLabelText("Start")).toHaveValue("00:00:12");
    expect(screen.getByLabelText("End")).toHaveValue("00:00:14");
    expect(screen.getByText(/one continuous window/i)).toBeInTheDocument();
    expect(screen.getByText(/2\.0s window · plays 00:00:11\.800–00:00:14\.500/)).toBeInTheDocument();
  });

  test("hides the timing editor for captures without a YouTube cue", () => {
    render(<SheetHarness capture={imageCapture} />);

    expect(screen.queryByText("Moment timing")).not.toBeInTheDocument();
  });
});

describe("capture details content lifecycle", () => {
  test("blocks saving an empty replacement and points to Clear content", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<SheetHarness capture={textCapture} onSave={onSave} />);

    await user.clear(screen.getByLabelText("Text", { selector: "textarea" }));
    await user.click(screen.getByRole("button", { name: /Save changes/ }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Enter replacement text, or use Clear content to remove the saved passage.")).toBeInTheDocument();
  });

  test("saves a cleared text capture with other field changes and allows refilling", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<SheetHarness capture={{ ...textCapture, textContent: null, hasContent: false }} onSave={onSave} />);

    expect(screen.getByText("Content cleared. Enter replacement text below to refill this capture.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Save changes/ }));
    expect(onSave).toHaveBeenCalledTimes(1);

    await user.type(screen.getByLabelText("Text", { selector: "textarea" }), "Refilled passage.");
    await user.click(screen.getByRole("button", { name: /Save changes/ }));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  test("clears text content only after confirmation", async () => {
    const onClearContent = vi.fn();
    const user = userEvent.setup();
    render(<SheetHarness capture={textCapture} onClearContent={onClearContent} />);

    await user.click(screen.getByRole("button", { name: "Clear content" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Clear this content?")).toBeInTheDocument();
    expect(onClearContent).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Clear content" }));

    expect(onClearContent).toHaveBeenCalledTimes(1);
  });

  test("replaces an image in place through the file input", async () => {
    const onReplaceImage = vi.fn();
    render(<SheetHarness capture={imageCapture} onReplaceImage={onReplaceImage} />);

    const file = new File(["replacement"], "replacement.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("replace-capture-image-input"), { target: { files: [file] } });

    expect(onReplaceImage).toHaveBeenCalledWith(file);
  });

  test("offers an Add image refill action after image content is cleared", async () => {
    render(<SheetHarness capture={{ ...imageCapture, imageUrl: null, hasContent: false }} />);

    expect(screen.getByText("Content cleared. Add a new image to refill this capture.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add image" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear content" })).not.toBeInTheDocument();
  });

  test("clears image content only after confirmation", async () => {
    const onClearContent = vi.fn();
    const user = userEvent.setup();
    render(<SheetHarness capture={imageCapture} onClearContent={onClearContent} />);

    await user.click(screen.getByRole("button", { name: "Clear content" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Clear content" }));

    expect(onClearContent).toHaveBeenCalledTimes(1);
  });

  test("shows the duplicate capture link from an upload error", () => {
    const error = new ApiError(409, "DUPLICATE_CAPTURE", "This image is already saved in another capture.", undefined, [
      { path: "captureId", message: "cap-existing" },
    ]);
    render(<MemoryRouter><SheetHarness capture={imageCapture} contentError={error} /></MemoryRouter>);

    expect(screen.getByRole("alert")).toHaveTextContent("This image is already saved in another capture.");
    expect(screen.getByRole("link", { name: "Open existing capture" })).toHaveAttribute("href", "/captures/cap-existing");
  });

  test("locks content actions for merged captures until they are split", () => {
    render(<SheetHarness capture={{ ...imageCapture, frameCount: 2 }} />);

    expect(screen.getByText("Split before replacing or clearing content")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace image" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear content" })).toBeDisabled();
  });

  test("does not offer content actions for raw YouTube moments", () => {
    render(<SheetHarness capture={momentCapture} />);

    expect(screen.queryByRole("button", { name: "Replace image" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear content" })).not.toBeInTheDocument();
  });
});
