import { describe, expect, test } from "bun:test";
import {
  contextMatchScore,
  findFramesByForm,
  presignPublicFrames,
  resolveEncounterFrame,
  resolveEncounterFrameId,
  type PublicCaptureFrame,
  type ResolvableFrame,
} from "../../src/modules/captures/capture-frames";
import type { CaptureFrameRecord } from "../../src/modules/captures/capture.repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

function resolvable(id: string, overrides: Partial<ResolvableFrame> = {}): ResolvableFrame {
  return { id, isPrimary: false, contextText: null, ...overrides };
}

function record(id: string, overrides: Partial<CaptureFrameRecord> = {}): CaptureFrameRecord {
  return {
    id,
    isPrimary: false,
    sourceCaptureId: `source-${id}`,
    objectKey: `frames/${id}.webp`,
    originalFilename: `${id}.webp`,
    mimeType: "image/webp",
    byteSize: 10,
    width: 640,
    height: 360,
    mediaVersion: 1,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    sourceUrl: null,
    ...overrides,
  };
}

function publicFrame(id: string, overrides: Partial<PublicCaptureFrame> = {}): PublicCaptureFrame {
  return {
    id,
    isPrimary: false,
    sourceCaptureId: `source-${id}`,
    imageUrl: `https://cdn.test/${id}.webp`,
    mimeType: "image/webp",
    width: 640,
    height: 360,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    sourceUrl: null,
    ...overrides,
  };
}

describe("findFramesByForm", () => {
  test("matches a form as a whole word, case-insensitively", () => {
    const frames = [
      resolvable("one", { contextText: "I RAN INTO an old friend." }),
      resolvable("two", { contextText: "The running joke continued." }),
      resolvable("three", { contextText: "She ran into the door." }),
    ];
    expect(findFramesByForm(frames, "ran into").map((frame) => frame.id)).toEqual(["one", "three"]);
  });

  test("ignores forms shorter than two characters and missing text", () => {
    const frames = [resolvable("one", { contextText: "a cat" }), resolvable("two")];
    expect(findFramesByForm(frames, "a")).toEqual([]);
    expect(findFramesByForm(frames, "   ")).toEqual([]);
    expect(findFramesByForm(frames, "cat")).toEqual([frames[0]!]);
  });
});

describe("resolveEncounterFrameId", () => {
  const frames = [
    publicFrame("primary", { isPrimary: true, contextText: "The target line." }),
    publicFrame("second", { contextText: "I ran into an old friend." }),
    publicFrame("third", { contextText: "She ran into the door." }),
  ];

  test("keeps the stored frame when several frames match the form without context", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: "third",
      forms: ["ran into"],
    })).toEqual({ frameId: "third", reason: "stored" });
  });

  test("corrects a stale stored primary frame when the form appears in another frame", () => {
    const staleFrames = [
      publicFrame("slide-1", {
        isPrimary: true,
        contextText: "You're acting like a jilted lover, Charlie. You are.",
      }),
      publicFrame("slide-2", {
        contextText: "I remember that, when you were briefing against me.",
      }),
    ];
    expect(resolveEncounterFrame({
      frames: staleFrames,
      captureMediaId: "slide-1",
      forms: ["briefing against", "brief against"],
      contextTexts: ["You're acting like a jilted lover, Charlie. You are. I remember that, when you were briefing against me."],
    })).toEqual({ frameId: "slide-2", reason: "form" });
  });

  test("uses a unique form match for legacy encounters without a stored frame", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["missing", "old friend"],
    })).toEqual({ frameId: "second", reason: "form" });
  });

  test("uses encounter context to break a tie between frames sharing a form", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["ran into"],
      contextTexts: ["I ran into an old friend yesterday."],
    })).toEqual({ frameId: "second", reason: "form_context" });
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["ran into"],
      contextTexts: ["She ran into the door."],
    })).toEqual({ frameId: "third", reason: "form_context" });
  });

  test("falls back to the primary frame when a shared form stays ambiguous", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["ran into"],
    })).toEqual({
      frameId: "primary",
      reason: "ambiguous",
      candidateFrameIds: ["second", "third"],
    });
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["ran into"],
      contextTexts: ["This context mentions neither frame."],
    })).toEqual({
      frameId: "primary",
      reason: "ambiguous",
      candidateFrameIds: ["second", "third"],
    });
  });

  test("uses a unique strong context match when no form appears in any frame", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["missing"],
      contextTexts: ["I ran into an old friend yesterday."],
    })).toEqual({ frameId: "second", reason: "context" });
  });

  test("does not guess when context matches several frames equally", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["missing"],
      contextTexts: ["The target line. I ran into an old friend."],
    })).toEqual({ frameId: "primary", reason: "fallback" });
  });

  test("falls back to the primary frame when context overlap is weak", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: null,
      forms: ["missing"],
      contextTexts: ["I ran into something else."],
    })).toEqual({ frameId: "primary", reason: "fallback" });
  });

  test("ignores a stored frame that no longer belongs to the capture", () => {
    expect(resolveEncounterFrame({
      frames,
      captureMediaId: "deleted-frame",
      forms: ["ran into"],
      contextTexts: ["She ran into the door."],
    })).toEqual({ frameId: "third", reason: "form_context" });
  });

  test("falls back to the primary frame, then the first frame", () => {
    expect(resolveEncounterFrameId({ frames, captureMediaId: null })).toBe("primary");
    const noPrimary = frames.map((frame) => ({ ...frame, isPrimary: false }));
    expect(resolveEncounterFrameId({ frames: noPrimary, captureMediaId: null })).toBe("primary");
    expect(resolveEncounterFrame({ frames: [], captureMediaId: null })).toEqual({ frameId: null, reason: "none" });
  });
});

describe("contextMatchScore", () => {
  test("ranks exact text above containment and containment above partial overlap", () => {
    const exact = contextMatchScore("I ran into an old friend.", "I ran into an old friend.");
    const contained = contextMatchScore("I ran into an old friend.", "Yesterday I ran into an old friend downtown.");
    const partial = contextMatchScore("I ran into an old friend.", "She ran into the door.");
    expect(exact).toBeGreaterThan(contained);
    expect(contained).toBeGreaterThan(partial);
    expect(partial).toBeGreaterThan(0);
    expect(contextMatchScore("The target line.", "I ran into an old friend.")).toBe(0);
  });
});

describe("presignPublicFrames", () => {
  test("reuses the display URL for the primary frame and presigns the rest once", async () => {
    const storage = new FakeObjectStorage();
    await storage.put("frames/second.webp", new Uint8Array([1]), { contentType: "image/webp" });
    const urls: string[] = [];
    const original = storage.createTemporaryReadUrl.bind(storage);
    storage.createTemporaryReadUrl = async (objectKey, ttlSeconds) => {
      urls.push(objectKey);
      return original(objectKey, ttlSeconds);
    };

    const frames = await presignPublicFrames({
      frames: [
        record("primary", { isPrimary: true, objectKey: "captures/target/display.webp" }),
        record("second"),
        record("empty", { objectKey: null }),
      ],
      primaryImageUrl: "https://cdn.test/target/display.webp",
      storage,
      temporaryUrlTtlSeconds: 60,
    });

    expect(frames.map((frame) => frame.imageUrl)).toEqual([
      "https://cdn.test/target/display.webp",
      "https://storage.test/frames%2Fsecond.webp?ttl=60",
      null,
    ]);
    expect(urls).toEqual(["frames/second.webp"]);
  });
});
