import { describe, expect, test } from "vitest";
import type { Capture } from "@/types/api";
import { planCaptureSelectionMerge } from "./capture-selection-merge";

type CaptureOptions = {
  id: string;
  kind?: "image" | "moment" | "text";
  sessionId?: string | null;
  importId?: string | null;
  position?: number | null;
  frameCount?: number;
};

function makeCapture(options: CaptureOptions): Capture {
  const base = {
    id: options.id,
    status: "inbox" as const,
    originalFilename: `${options.id}.jpeg`,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    contextSource: null,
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
    captureSessionId: options.sessionId === undefined ? "session-1" : options.sessionId,
    sessionName: null,
    frameCount: options.frameCount ?? 1,
    videoImportId: options.importId === undefined ? "import-1" : options.importId,
    videoCuePosition: options.position === undefined ? 0 : options.position,
    sourceOverrides: { sourceType: null, sourceTitle: null, sourceDetail: null, sourceUrl: null, encounteredAt: null },
  };

  if (options.kind === "text") {
    return { ...base, kind: "text", textContent: "A passage", mimeType: null, byteSize: null, width: null, height: null, imageUrl: null };
  }
  if (options.kind === "moment") {
    return { ...base, kind: "moment", textContent: null, mimeType: null, byteSize: null, width: null, height: null, imageUrl: null };
  }
  return { ...base, kind: "image", textContent: null, mimeType: "image/webp", byteSize: 100, width: 100, height: 50, imageUrl: "https://cdn.example/frame.webp" };
}

describe("capture selection merge plan", () => {
  test("merges adjacent frames and keeps the earliest cue as the target", () => {
    const third = makeCapture({ id: "cap-3", position: 2 });
    const first = makeCapture({ id: "cap-1", position: 0 });
    const second = makeCapture({ id: "cap-2", position: 1 });

    const { plan, reason } = planCaptureSelectionMerge([third, first, second]);

    expect(reason).toBeNull();
    expect(plan?.target.id).toBe("cap-1");
    expect(plan?.sources.map((capture) => capture.id)).toEqual(["cap-2", "cap-3"]);
    expect(plan?.ordered.map((capture) => capture.id)).toEqual(["cap-1", "cap-2", "cap-3"]);
    expect(plan?.units).toBe("frames");
  });

  test("labels merged moments as moments", () => {
    const { plan } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", kind: "moment", position: 0 }),
      makeCapture({ id: "cap-2", kind: "moment", position: 1 }),
    ]);

    expect(plan?.units).toBe("moments");
  });

  test("allows two selections without a Session when both share the same video", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", sessionId: null, position: 0 }),
      makeCapture({ id: "cap-2", sessionId: null, position: 1 }),
    ]);

    expect(reason).toBeNull();
    expect(plan?.target.id).toBe("cap-1");
  });

  test("does not ask for a hint before two captures are selected", () => {
    expect(planCaptureSelectionMerge([])).toEqual({ plan: null, reason: null });
    expect(planCaptureSelectionMerge([makeCapture({ id: "cap-1" })])).toEqual({ plan: null, reason: null });
  });

  test("blocks selections across Sessions", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", sessionId: "session-1", position: 0 }),
      makeCapture({ id: "cap-2", sessionId: "session-2", position: 1 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Merge only works within one Session.");
  });

  test("blocks selections across video imports", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", importId: "import-1", position: 0 }),
      makeCapture({ id: "cap-2", importId: "import-2", position: 1 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Choose captures from the same video.");
  });

  test("blocks captures without video cue metadata", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", importId: null, position: null }),
      makeCapture({ id: "cap-2", importId: null, position: null }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Choose captures from the same video.");
  });

  test("blocks non-adjacent cues", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", position: 0 }),
      makeCapture({ id: "cap-3", position: 2 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Merge needs adjacent captures without gaps.");
  });

  test("blocks mixed kinds", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", kind: "image", position: 0 }),
      makeCapture({ id: "cap-2", kind: "moment", position: 1 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Merge frames with frames, or moments with moments.");
  });

  test("blocks text captures", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", kind: "text", position: 0 }),
      makeCapture({ id: "cap-2", kind: "text", position: 1 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Text captures cannot be merged.");
  });

  test("blocks captures that already own a merge", () => {
    const { plan, reason } = planCaptureSelectionMerge([
      makeCapture({ id: "cap-1", position: 0, frameCount: 2 }),
      makeCapture({ id: "cap-2", position: 1 }),
    ]);

    expect(plan).toBeNull();
    expect(reason).toBe("Split a merged capture before merging it again.");
  });

  test("blocks more than twenty captures", () => {
    const captures = Array.from({ length: 21 }, (_, index) => makeCapture({ id: `cap-${index}`, position: index }));

    const { plan, reason } = planCaptureSelectionMerge(captures);

    expect(plan).toBeNull();
    expect(reason).toBe("Choose at most 20 captures per merge.");
  });
});
