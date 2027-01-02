import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Capture } from "@/types/api";
import { CaptureStage } from "./capture-stage";

const baseCapture = {
  id: "cap-cleared",
  status: "in_progress" as const,
  originalFilename: null,
  subtitleStartMs: null,
  subtitleEndMs: null,
  contextText: "The rain stopped over the city.",
  contextSource: "manual" as const,
  ocrStatus: "pending" as const,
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
  hasContent: false,
  sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
};

const clearedImage: Capture = {
  ...baseCapture,
  kind: "image",
  textContent: null,
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  imageUrl: null,
};

const clearedText: Capture = {
  ...baseCapture,
  kind: "text",
  textContent: null,
  mimeType: null,
  byteSize: null,
  width: null,
  height: null,
  imageUrl: null,
};

function renderStage(capture: Capture, onRefillContent = vi.fn()) {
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
      onOpenViewer={vi.fn()}
      onRefillContent={onRefillContent}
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

describe("CaptureStage content cleared state", () => {
  test("shows an image refill action without image-only controls", async () => {
    const onRefillContent = vi.fn();
    renderStage(clearedImage, onRefillContent);

    expect(screen.getByText("Content cleared")).toBeInTheDocument();
    expect(screen.getByText("This capture has no image. Add a new image without losing its details or linked encounters.")).toBeInTheDocument();
    expect(screen.queryByAltText("Screenshot being curated")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enlarge screenshot" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share image" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy AI prompt + OCR" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add image" }));
    expect(onRefillContent).toHaveBeenCalledTimes(1);
  });

  test("shows a text refill action without reading or sharing empty text", async () => {
    const onRefillContent = vi.fn();
    renderStage(clearedText, onRefillContent);

    expect(screen.getByText("Content cleared")).toBeInTheDocument();
    expect(screen.getByText("This capture has no saved text. Add a passage without losing its details or linked encounters.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /read aloud/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share text" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add text" }));
    expect(onRefillContent).toHaveBeenCalledTimes(1);
  });

  test("keeps refill unavailable without a content handler", () => {
    render(<CaptureStage
      capture={clearedImage}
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
      onOpenViewer={vi.fn()}
    />);

    expect(screen.queryByRole("button", { name: "Add image" })).not.toBeInTheDocument();
  });
});
