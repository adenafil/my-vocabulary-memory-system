import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import sharp from "sharp";
import {
  isAutoFillEligible,
  isSoundCueOnly,
  normalizeOcrText,
  OcrBackfill,
} from "../../src/modules/captures/ocr-backfill";
import type { OcrExtraction, OcrLanguage, OcrRegion } from "../../src/modules/captures/ocr.service";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const repository = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
let imageBytes: Uint8Array;

beforeAll(async () => {
  imageBytes = await sharp({
    create: { width: 1280, height: 574, channels: 3, background: { r: 0, g: 0, b: 0 } },
  }).png().toBuffer();
});

beforeEach(() => {
  repository.captures.clear();
  storage.reset();
});

async function seedCapture(overrides: {
  contextText?: string | null;
  contextSource?: "manual" | "ocr" | null;
  ocrStatus?: "pending" | "skipped" | "failed" | "suggested" | "applied" | "empty";
} = {}): Promise<string> {
  const id = crypto.randomUUID();
  await repository.create({
    id,
    kind: "image",
    textContent: null,
    objectKey: `display-${id}.webp`,
    originalFilename: "screenshot.jpeg",
    mimeType: "image/webp",
    byteSize: imageBytes.byteLength,
    width: 1280,
    height: 574,
    contentHash: `hash-${id}`,
  });
  const current = repository.captures.get(id)!;
  repository.captures.set(id, { ...current, ...overrides });
  await storage.put(`display-${id}.webp`, imageBytes, { contentType: "image/png" });
  return id;
}

function stubOcr(readings: Partial<Record<"subtitle" | "subtitle-tall" | "wide" | "full", OcrExtraction | Error>>) {
  const calls: Array<{ region: OcrRegion; lang: OcrLanguage }> = [];
  return {
    calls,
    async extractFromImage(_image: Uint8Array, region: OcrRegion, lang: OcrLanguage): Promise<OcrExtraction> {
      calls.push({ region, lang });
      const name = region.y === 0
        ? "full"
        : region.y < 0.65
          ? "wide"
          : region.y < 0.75
            ? "subtitle-tall"
            : "subtitle";
      const reading = readings[name];
      if (reading instanceof Error) throw reading;
      return reading ?? { text: "", psm: 6, confidence: 0, weakWords: 0 };
    },
  };
}

function backfill(ocr: ReturnType<typeof stubOcr>): OcrBackfill {
  return new OcrBackfill({ repository, storage, ocr });
}

const confidentReading: OcrExtraction = {
  text: "I need a new plan.",
  psm: 6,
  confidence: 92,
  weakWords: 0,
};

describe("OCR text gates", () => {
  test("normalizes blank rows and surrounding whitespace", () => {
    expect(normalizeOcrText("\r\n  first line  \r\n\r\n second line \n")).toBe("first line\nsecond line");
  });

  test("recognizes sound cues without rejecting dialogue", () => {
    expect(isSoundCueOnly("[MUSIC PLAYING]")).toBe(true);
    expect(isSoundCueOnly("(laughs)")).toBe(true);
    expect(isSoundCueOnly("♪ ♪")).toBe(true);
    expect(isSoundCueOnly("MUSIC PLAYING")).toBe(true);
    expect(isSoundCueOnly("[MUSIC PLAYING]\nI need a new plan.")).toBe(false);
  });

  test("accepts a confident one-to-four-line reading with no weak words", () => {
    expect(isAutoFillEligible(confidentReading)).toBe(true);
    expect(isAutoFillEligible({ ...confidentReading, text: "line one\nline two\nline three\nline four" })).toBe(true);
  });

  test("rejects low confidence, weak words, long text, and too many lines", () => {
    expect(isAutoFillEligible({ ...confidentReading, confidence: 59 })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, weakWords: 1 })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, noiseWords: 1 })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, text: "Q" })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, text: "I" })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, text: "x".repeat(301) })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, text: "one\ntwo\nthree\nfour\nfive" })).toBe(false);
    expect(isAutoFillEligible({ ...confidentReading, text: "[MUSIC PLAYING]" })).toBe(false);
  });
});

describe("OcrBackfill", () => {
  test("skips PDF pages, which already carry their text layer", async () => {
    const id = crypto.randomUUID();
    await repository.create({
      id,
      kind: "image",
      textContent: null,
      objectKey: `display-${id}.webp`,
      originalFilename: "page-2.jpg",
      mimeType: "image/webp",
      byteSize: imageBytes.byteLength,
      width: 1280,
      height: 574,
      contentHash: `hash-${id}`,
      pdfPageNumber: 2,
      pdfPageCount: 5,
      pdfDocumentName: "Annual Report",
      pdfPageText: "Hello World",
      pdfTextSpans: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" }],
    });
    const ocr = stubOcr({ subtitle: confidentReading });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report.analyzed).toBe(0);
    expect(ocr.calls).toHaveLength(0);
    const recorded = await repository.recordOcrResult(id, {
      status: "suggested",
      text: "Hello World",
      confidence: 90,
      weakWords: 0,
      attemptedAt: new Date(),
      applyToContext: true,
    });
    expect(recorded).toBeNull();
  });

  test("applies a confident subtitle reading to an empty Context", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ subtitle: confidentReading });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report).toMatchObject({ analyzed: 1, applied: 1, suggested: 0, empty: 0, failed: 0 });
    expect(ocr.calls).toHaveLength(1);
    expect(ocr.calls[0]!.region).toEqual({ x: 0.04, y: 0.79, width: 0.92, height: 0.19 });
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBe("I need a new plan.");
    expect(capture.contextSource).toBe("ocr");
    expect(capture.ocrStatus).toBe("applied");
    expect(capture.ocrText).toBe("I need a new plan.");
    expect(capture.ocrConfidence).toBe(92);
    expect(capture.ocrWeakWords).toBe(0);
    expect(capture.ocrAttemptedAt).toBeInstanceOf(Date);
  });

  test("keeps a low-confidence reading as a suggestion and leaves Context empty", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ subtitle: { ...confidentReading, confidence: 55 } });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report).toMatchObject({ applied: 0, suggested: 1 });
    expect(ocr.calls).toHaveLength(1);
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBeNull();
    expect(capture.contextSource).toBeNull();
    expect(capture.ocrStatus).toBe("suggested");
    expect(capture.ocrText).toBe("I need a new plan.");
  });

  test("keeps a readable narrow band instead of shopping wider ones for a cleaner gate", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({
      subtitle: { ...confidentReading, noiseWords: 1 },
      wide: { ...confidentReading, text: "Q\nI need a new plan." },
    });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report).toMatchObject({ applied: 0, suggested: 1 });
    expect(ocr.calls).toHaveLength(1);
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBeNull();
    expect(capture.ocrStatus).toBe("suggested");
    expect(capture.ocrText).toBe("I need a new plan.");
  });

  test("skips a one-letter band as noise and looks wider", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({
      subtitle: { ...confidentReading, text: "Q" },
      wide: { ...confidentReading, text: "I need a new plan." },
    });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report.applied).toBe(1);
    expect(repository.captures.get(id)!.contextText).toBe("I need a new plan.");
  });

  test("keeps cleaned text as a suggestion when cleanup dropped letter noise", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ subtitle: { ...confidentReading, text: "I need a new plan.", noiseWords: 1 } });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report).toMatchObject({ applied: 0, suggested: 1 });
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBeNull();
    expect(capture.ocrStatus).toBe("suggested");
    expect(capture.ocrText).toBe("I need a new plan.");
  });

  test("re-reads suggestions only when retrySuggested is set", async () => {
    const id = await seedCapture({ ocrStatus: "suggested" });
    const ocr = stubOcr({ subtitle: { ...confidentReading, text: "Improved reading." } });

    const skipped = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });
    expect(skipped.analyzed).toBe(0);
    expect(ocr.calls).toHaveLength(0);

    const retried = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng", retrySuggested: true });
    expect(retried).toMatchObject({ analyzed: 1, applied: 1 });
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBe("Improved reading.");
    expect(capture.contextSource).toBe("ocr");
    expect(capture.ocrStatus).toBe("applied");
  });

  test("falls back to the wider band when the subtitle band is empty", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ wide: { ...confidentReading, text: "A wider subtitle band." } });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report.applied).toBe(1);
    expect(ocr.calls).toHaveLength(3);
    expect(repository.captures.get(id)!.contextText).toBe("A wider subtitle band.");
  });

  test("stores an empty result and does not retry it by default", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({});
    const first = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });
    const second = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(first).toMatchObject({ analyzed: 1, empty: 1 });
    expect(second.analyzed).toBe(0);
    expect(repository.captures.get(id)!.ocrStatus).toBe("empty");
    expect(ocr.calls).toHaveLength(4);
  });

  test("records a failed read and retries only when asked", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ subtitle: new Error("tesseract failed") });
    const first = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });
    const second = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });
    const retry = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng", retryFailed: true });

    expect(first.failed).toBe(1);
    expect(second.analyzed).toBe(0);
    expect(retry.analyzed).toBe(1);
    expect(repository.captures.get(id)!.ocrStatus).toBe("failed");
  });

  test("does not select captures that already have Context", async () => {
    const id = await seedCapture({ contextText: "Hand-written context", contextSource: "manual", ocrStatus: "skipped" });
    const ocr = stubOcr({ subtitle: confidentReading });
    const report = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(report.analyzed).toBe(0);
    expect(ocr.calls).toHaveLength(0);
    expect(repository.captures.get(id)!.contextText).toBe("Hand-written context");
  });

  test("does not overwrite Context filled after selection", async () => {
    const id = await seedCapture();
    const current = repository.captures.get(id)!;
    repository.captures.set(id, { ...current, contextText: "Typed after selection", contextSource: "manual" });

    const recorded = await repository.recordOcrResult(id, {
      status: "applied",
      text: "OCR reading",
      confidence: 90,
      weakWords: 0,
      attemptedAt: new Date(),
      applyToContext: true,
    });

    expect(recorded).toMatchObject({ ocrStatus: "suggested", contextApplied: false });
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBe("Typed after selection");
    expect(capture.contextSource).toBe("manual");
    expect(capture.ocrText).toBe("OCR reading");
  });

  test("is idempotent once a capture leaves pending", async () => {
    await seedCapture();
    const ocr = stubOcr({ subtitle: confidentReading });
    const first = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });
    const second = await backfill(ocr).run({ limit: 10, apply: true, lang: "eng" });

    expect(first.applied).toBe(1);
    expect(second.analyzed).toBe(0);
    expect(ocr.calls).toHaveLength(1);
  });

  test("dry run reads but writes nothing", async () => {
    const id = await seedCapture();
    const ocr = stubOcr({ subtitle: confidentReading });
    const report = await backfill(ocr).run({ limit: 10, apply: false, lang: "eng" });

    expect(report.applied).toBe(1);
    const capture = repository.captures.get(id)!;
    expect(capture.contextText).toBeNull();
    expect(capture.ocrStatus).toBe("pending");
    expect(capture.ocrText).toBeNull();
  });

  test("stops before starting another capture at the runtime limit", async () => {
    await seedCapture();
    await seedCapture();
    const ocr = stubOcr({ subtitle: confidentReading });
    let clock = 0;
    const report = await backfill(ocr).run({
      limit: 10,
      apply: true,
      lang: "eng",
      maxRuntimeMs: 500,
      now: () => {
        clock += 400;
        return clock;
      },
    });

    expect(report.analyzed).toBe(1);
    expect(report.stoppedByRuntime).toBe(true);
  });
});
