import { describe, expect, test } from "vitest";
import { activeViewerSlotIndex, captureHasViewerImage, findAdjacentImageCapture, resolveViewerImageSlots } from "./capture-viewer-navigation";
import type { Capture, CaptureFrame } from "@/types/api";

function frame(id: string, imageUrl: string | null, primary = false): CaptureFrame {
  return {
    id,
    isPrimary: primary,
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

function imageCapture(id: string, imageUrl: string | null, frames?: CaptureFrame[]): Capture {
  return { id, kind: "image", imageUrl, ...(frames ? { frames } : {}) } as Capture;
}

function textCapture(id: string): Capture {
  return { id, kind: "text", imageUrl: null, textContent: "Hello" } as Capture;
}

function momentCapture(id: string): Capture {
  return { id, kind: "moment", imageUrl: null } as Capture;
}

describe("viewer image slots", () => {
  test("keeps only image-bearing frames in their capture order", () => {
    const capture = imageCapture("cap-1", "https://cdn.example/fallback.webp", [
      frame("frame-1", "https://cdn.example/one.webp"),
      frame("frame-2", null),
      frame("frame-3", "https://cdn.example/three.webp", true),
    ]);

    expect(resolveViewerImageSlots(capture)).toEqual([
      { frameId: "frame-1", imageUrl: "https://cdn.example/one.webp" },
      { frameId: "frame-3", imageUrl: "https://cdn.example/three.webp" },
    ]);
  });

  test("falls back to the capture image when the list row has no frames", () => {
    const capture = imageCapture("cap-1", "https://cdn.example/display.webp");

    expect(resolveViewerImageSlots(capture)).toEqual([{ frameId: null, imageUrl: "https://cdn.example/display.webp" }]);
  });

  test("skips text, moment, and image captures without a display URL", () => {
    expect(resolveViewerImageSlots(textCapture("text-1"))).toEqual([]);
    expect(resolveViewerImageSlots(momentCapture("moment-1"))).toEqual([]);
    expect(resolveViewerImageSlots(imageCapture("image-empty", null))).toEqual([]);
    expect(captureHasViewerImage(imageCapture("image-empty", null))).toBe(false);
  });
});

describe("active viewer slot", () => {
  const slots = [
    { frameId: "frame-1", imageUrl: "https://cdn.example/one.webp" },
    { frameId: "frame-3", imageUrl: "https://cdn.example/three.webp" },
  ];

  test("prefers the selected frame, then the primary frame, then the first image", () => {
    const frames = [frame("frame-1", "https://cdn.example/one.webp"), frame("frame-2", null, true), frame("frame-3", "https://cdn.example/three.webp")];

    expect(activeViewerSlotIndex(slots, frames, "frame-3")).toBe(1);
    expect(activeViewerSlotIndex(slots, frames, null)).toBe(0);
    expect(activeViewerSlotIndex(slots, [], "missing")).toBe(0);
    expect(activeViewerSlotIndex([], frames, null)).toBe(-1);
  });

  test("matches the primary frame when it carries an image", () => {
    const frames = [frame("frame-1", "https://cdn.example/one.webp"), frame("frame-3", "https://cdn.example/three.webp", true)];

    expect(activeViewerSlotIndex(slots, frames, null)).toBe(1);
  });
});

describe("adjacent image captures", () => {
  const first = imageCapture("first", "https://cdn.example/first.webp");
  const emptyImage = imageCapture("empty-image", null);
  const text = textCapture("text");
  const moment = momentCapture("moment");
  const last = imageCapture("last", "https://cdn.example/last.webp");
  const items = [first, emptyImage, text, moment, last];

  test("skips non-image captures in both directions", () => {
    expect(findAdjacentImageCapture(items, 0, 1)).toBe(last);
    expect(findAdjacentImageCapture(items, 4, -1)).toBe(first);
  });

  test("stops at the ends of the loaded list", () => {
    expect(findAdjacentImageCapture(items, 4, 1)).toBeNull();
    expect(findAdjacentImageCapture(items, 0, -1)).toBeNull();
    expect(findAdjacentImageCapture(items, -1, 1)).toBeNull();
  });

  test("treats a merged capture with rendered frames as image-bearing", () => {
    const merged = imageCapture("merged", null, [frame("frame-1", "https://cdn.example/frame.webp")]);

    expect(captureHasViewerImage(merged)).toBe(true);
    expect(findAdjacentImageCapture([first, merged], 0, 1)).toBe(merged);
  });
});
