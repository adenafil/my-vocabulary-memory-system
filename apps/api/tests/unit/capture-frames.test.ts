import { describe, expect, test } from "bun:test";
import {
  findFramesByForm,
  presignPublicFrames,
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
    publicFrame("third", { contextText: "Another encounter with run into." }),
  ];

  test("prefers the stored frame even when another frame also matches the form", () => {
    expect(resolveEncounterFrameId({
      frames,
      captureMediaId: "third",
      forms: ["run into"],
    })).toBe("third");
  });

  test("falls back to a form match for legacy encounters without a stored frame", () => {
    expect(resolveEncounterFrameId({
      frames,
      captureMediaId: null,
      forms: ["missing", "ran into"],
    })).toBe("second");
  });

  test("ignores a stored frame that no longer belongs to the capture", () => {
    expect(resolveEncounterFrameId({
      frames,
      captureMediaId: "deleted-frame",
      forms: ["ran into"],
    })).toBe("second");
  });

  test("falls back to the primary frame, then the first frame", () => {
    expect(resolveEncounterFrameId({ frames, captureMediaId: null })).toBe("primary");
    const noPrimary = frames.map((frame) => ({ ...frame, isPrimary: false }));
    expect(resolveEncounterFrameId({ frames: noPrimary, captureMediaId: null })).toBe("primary");
    expect(resolveEncounterFrameId({ frames: [], captureMediaId: null })).toBeNull();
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
