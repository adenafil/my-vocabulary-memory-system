import { describe, expect, test } from "vitest";
import { ApiError } from "@/lib/api-client";
import type { Capture } from "@/types/api";
import {
  captureContentSupport,
  captureHasContent,
  duplicateCaptureIdFromError,
  MERGED_CONTENT_LOCKED_MESSAGE,
  TEXT_CONTENT_EMPTY_ERROR,
  textContentPatch,
} from "./capture-content";

const base = {
  id: "cap-1",
  status: "curated" as const,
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
};

function textCapture(overrides: Partial<Extract<Capture, { kind: "text" }>> = {}): Extract<Capture, { kind: "text" }> {
  return {
    ...base,
    kind: "text",
    textContent: "Saved passage.",
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    imageUrl: null,
    ...overrides,
  };
}

function imageCapture(overrides: Partial<Extract<Capture, { kind: "image" }>> = {}): Extract<Capture, { kind: "image" }> {
  return {
    ...base,
    kind: "image",
    textContent: null,
    mimeType: "image/webp",
    byteSize: 42,
    width: 100,
    height: 100,
    imageUrl: "https://cdn.example/cap.webp",
    ...overrides,
  };
}

describe("capture content helpers", () => {
  test("reports content from the API flag or cached content fields", () => {
    expect(captureHasContent(textCapture())).toBe(true);
    expect(captureHasContent(textCapture({ textContent: null }))).toBe(false);
    expect(captureHasContent(textCapture({ textContent: " ", hasContent: false }))).toBe(false);
    expect(captureHasContent(imageCapture())).toBe(true);
    expect(captureHasContent(imageCapture({ imageUrl: null, hasContent: false }))).toBe(false);
  });

  test("supports image and text captures, locks merged captures, and rejects moments", () => {
    expect(captureContentSupport(imageCapture())).toBe("supported");
    expect(captureContentSupport(textCapture())).toBe("supported");
    expect(captureContentSupport(imageCapture({ frameCount: 2 }))).toBe("merged");
    expect(captureContentSupport(imageCapture({ frames: [{ id: "frame-1" } as never, { id: "frame-2" } as never] }))).toBe("merged");
    const moment: Capture = { ...base, kind: "moment", textContent: null, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null };
    expect(captureContentSupport(moment)).toBe("unsupported");
    expect(MERGED_CONTENT_LOCKED_MESSAGE).toBe("Split before replacing or clearing content");
  });

  test("never patches empty replacement text for a capture that still has content", () => {
    const capture = textCapture();
    expect(textContentPatch(capture, "   ")).toEqual({ error: TEXT_CONTENT_EMPTY_ERROR });
    expect(textContentPatch(capture, "New passage.")).toEqual({ patch: { textContent: "New passage." } });
    expect(textContentPatch(imageCapture(), "")).toEqual({ patch: {} });
  });

  test("allows a cleared text capture to save other fields without refilling", () => {
    const cleared = textCapture({ textContent: null, hasContent: false });
    expect(textContentPatch(cleared, "")).toEqual({ patch: {} });
    expect(textContentPatch(cleared, "Refilled passage.")).toEqual({ patch: { textContent: "Refilled passage." } });
  });

  test("reads the existing capture id from a duplicate capture error", () => {
    const error = new ApiError(409, "DUPLICATE_CAPTURE", "This image is already saved in another capture.", undefined, [
      { path: "captureId", message: "cap-existing" },
    ]);
    expect(duplicateCaptureIdFromError(error)).toBe("cap-existing");
    expect(duplicateCaptureIdFromError(new ApiError(409, "OTHER", "Other"))).toBeNull();
    expect(duplicateCaptureIdFromError(new Error("Duplicate"))).toBeNull();
  });
});
