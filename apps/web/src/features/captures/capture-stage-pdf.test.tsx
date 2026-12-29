import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ImageCapture } from "@/types/api";
import { CAPTURE_PDF_VIEW_STORAGE_KEY } from "./capture-media-view";
import { CaptureStage } from "./capture-stage";

const pdfCapture: ImageCapture = {
  id: "cap-pdf",
  status: "inbox",
  kind: "image",
  originalFilename: "page-2.png",
  subtitleStartMs: null,
  subtitleEndMs: null,
  contextText: null,
  contextSource: null,
  ocrStatus: "skipped",
  ocrText: null,
  ocrConfidence: null,
  ocrWeakWords: null,
  translation: null,
  personalNote: null,
  sourceType: null,
  sourceTitle: null,
  sourceDetail: null,
  sourceUrl: null,
  encounteredAt: null,
  uploadedAt: "2026-09-19T12:00:00.000Z",
  curatedAt: null,
  updatedAt: "2026-09-19T12:00:00.000Z",
  captureSessionId: null,
  sessionName: null,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  textContent: null,
  mimeType: "image/webp",
  byteSize: 1024,
  width: 612,
  height: 792,
  imageUrl: "https://cdn.example/page-2.webp",
  pdfPageNumber: 2,
  pdfPageCount: 5,
  pdfDocumentName: "Annual Report",
  pdfPageText: "Hello selectable world",
  pdfTextSpans: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.05, text: "Hello selectable" }],
};

function renderStage(capture: ImageCapture, onOpenViewer = vi.fn()) {
  return render(
    <CaptureStage
      capture={capture}
      frames={[]}
      activeFrameIndex={0}
      moment={null}
      momentPaused={false}
      isMobile={false}
      promptCopied={false}
      sharePhase="idle"
      textSharePending={false}
      navEnabled={false}
      navIndex={-1}
      navItemCount={0}
      navHasNextPage={false}
      showExit={false}
      onBack={vi.fn()}
      onExit={vi.fn()}
      onPrevious={vi.fn()}
      onNext={vi.fn()}
      onFrameChange={vi.fn()}
      onCopyPrompt={vi.fn()}
      onOpenOcr={vi.fn()}
      onShareImage={vi.fn()}
      onShareText={vi.fn()}
      onOpenViewer={onOpenViewer}
    />,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("CaptureStage PDF reading view", () => {
  test("opens PDF pages in the clean text reader and remembers switching to Page", async () => {
    const { unmount } = renderStage(pdfCapture);

    expect(screen.getByTestId("pdf-text-reader")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Text" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("pdf-text-overlay")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Page" }));

    expect(window.localStorage.getItem(CAPTURE_PDF_VIEW_STORAGE_KEY)).toBe("page");
    expect(screen.getByTestId("pdf-text-overlay")).toBeInTheDocument();

    unmount();
    renderStage(pdfCapture);
    expect(screen.getByRole("radio", { name: "Page" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("pdf-text-reader")).not.toBeInTheDocument();
  });

  test("keeps the saved Thread paragraphs and their labels in reading order", () => {
    renderStage({
      ...pdfCapture,
      threadItems: [
        { id: "item-2", captureId: "cap-pdf", position: 2, text: "Second paragraph.", translation: null, startOffset: null, endOffset: null, createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z" },
        { id: "item-1", captureId: "cap-pdf", position: 1, text: "First paragraph.", translation: null, startOffset: null, endOffset: null, createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-19T12:00:00.000Z" },
      ],
    });

    const first = screen.getByRole("region", { name: "Paragraph p1" });
    expect(within(first).getByText("First paragraph.")).toBeInTheDocument();
    const second = screen.getByRole("region", { name: "Paragraph p2" });
    expect(within(second).getByText("Second paragraph.")).toBeInTheDocument();
  });

  test("leaves the image view untouched when a PDF has no readable text", () => {
    renderStage({ ...pdfCapture, pdfPageText: "", pdfTextSpans: [] });

    expect(screen.queryByRole("radiogroup", { name: "PDF view" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("pdf-text-reader")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /screenshot being curated/i })).toBeInTheDocument();
  });
});

describe("CaptureStage media scroll area", () => {
  test("safe-centers media so tall PDF pages can scroll from the top", async () => {
    renderStage(pdfCapture);
    await userEvent.click(screen.getByRole("radio", { name: "Page" }));

    const area = screen.getByRole("region", { name: "Capture media" });
    expect(area).toHaveClass("place-items-center-safe");
    expect(area).not.toHaveClass("place-items-center");
    expect(screen.getByRole("img", { name: /screenshot being curated/i })).toBeInTheDocument();
  });
});

describe("CaptureStage PDF text overlay", () => {
  test("renders selectable spans positioned over the page image", async () => {
    const onOpenViewer = vi.fn();
    renderStage(pdfCapture, onOpenViewer);
    await userEvent.click(screen.getByRole("radio", { name: "Page" }));

    const overlay = screen.getByTestId("pdf-text-overlay");
    expect(overlay).toBeInTheDocument();
    const span = screen.getByText("Hello selectable");
    expect(span.style.left).toBe("10%");
    expect(span.style.top).toBe("20%");
    expect(span.style.width).toBe("30%");

    await userEvent.click(screen.getByRole("button", { name: /enlarge screenshot/i }));
    expect(onOpenViewer).toHaveBeenCalledTimes(1);
  });

  test("suppresses the zoom viewer after a text selection drag", async () => {
    const onOpenViewer = vi.fn();
    vi.stubGlobal("getSelection", () => ({ toString: () => "Hello selectable" }));
    renderStage(pdfCapture, onOpenViewer);
    await userEvent.click(screen.getByRole("radio", { name: "Page" }));

    await userEvent.click(screen.getByText("Hello selectable"));
    expect(onOpenViewer).not.toHaveBeenCalled();
  });

  test("renders no overlay for ordinary screenshots", () => {
    renderStage({ ...pdfCapture, pdfPageNumber: null, pdfPageCount: null, pdfDocumentName: null, pdfPageText: null, pdfTextSpans: null });

    expect(screen.queryByTestId("pdf-text-overlay")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /screenshot being curated/i })).toBeInTheDocument();
  });
});
