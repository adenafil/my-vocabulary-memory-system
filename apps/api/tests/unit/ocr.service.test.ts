import { beforeEach, describe, expect, test } from "bun:test";
import sharp from "sharp";
import { AppError } from "../../src/http/errors";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import {
  OcrService,
  preprocessOcrCrop,
  regionToPixelCrop,
  type TesseractRunner,
} from "../../src/modules/captures/ocr.service";

const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const tesseractAvailable = Boolean(Bun.which("tesseract"));
let imageBytes: Uint8Array;

async function seedCapture(kind: "image" | "text" = "image", width = 200, height = 100): Promise<string> {
  const id = crypto.randomUUID();
  await captures.create({
    id,
    kind,
    textContent: kind === "text" ? "A saved passage" : null,
    objectKey: kind === "image" ? "display.webp" : null,
    thumbnailObjectKey: null,
    originalFilename: null,
    mimeType: kind === "image" ? "image/webp" : null,
    byteSize: kind === "image" ? imageBytes.byteLength : null,
    width: kind === "image" ? width : null,
    height: kind === "image" ? height : null,
    mediaVersion: 1,
    contentHash: `${kind}-${id}`,
  });
  return id;
}

function makeService(runner: TesseractRunner, options: { maxConcurrent?: number; timeoutMs?: number } = {}) {
  return new OcrService({ repository: captures, storage }, { runner, ...options });
}

beforeEach(async () => {
  captures.captures.clear();
  storage.reset();
  imageBytes = new Uint8Array(await sharp({
    create: { width: 200, height: 100, channels: 3, background: "#101010" },
  }).webp().toBuffer());
  storage.objects.set("display.webp", { bytes: imageBytes, metadata: { contentType: "image/webp" } });
});

describe("OCR region mapping", () => {
  test("maps normalized fractions onto pixel bounds", () => {
    expect(regionToPixelCrop({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 200, 100))
      .toEqual({ left: 50, top: 50, width: 100, height: 25 });
  });

  test("clamps a region that reaches the image edge", () => {
    expect(regionToPixelCrop({ x: 0.9, y: 0.9, width: 0.2, height: 0.2 }, 200, 100))
      .toEqual({ left: 180, top: 90, width: 20, height: 10 });
  });
});

describe("OCR preprocessing", () => {
  test("upscales three times and pads the crop with a quiet zone", async () => {
    const prepared = await preprocessOcrCrop(imageBytes, { left: 20, top: 10, width: 60, height: 20 });
    const metadata = await sharp(prepared).metadata();
    expect(metadata.width).toBe(60 * 3 + 40);
    expect(metadata.height).toBe(20 * 3 + 40);
    expect(metadata.format).toBe("png");
  });

  test("drops the alpha channel so negate cannot make the crop transparent", async () => {
    const transparent = new Uint8Array(await sharp({
      create: { width: 80, height: 40, channels: 4, background: { r: 16, g: 16, b: 16, alpha: 1 } },
    }).png().toBuffer());
    const prepared = await preprocessOcrCrop(transparent, { left: 0, top: 0, width: 80, height: 40 });
    const stats = await sharp(prepared).stats();
    expect(stats.channels).toHaveLength(3);
    expect(stats.channels[0]?.max).toBe(255);
  });
});

describe("OcrService", () => {
  test("keeps the more confident reading across psm 7 and psm 6", async () => {
    const seen: number[] = [];
    const runner: TesseractRunner = async (_image, { psm }) => {
      seen.push(psm);
      return psm === 7 ? { text: "OWel ANOQ Go.", confidence: 42 } : { text: "Towel and robe upstairs.\nGo.", confidence: 91 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result).toEqual({ text: "Towel and robe upstairs.\nGo.", psm: 6, confidence: 91 });
    expect(seen).toEqual([7, 6]);
  });

  test("prefers psm 7 for a confident single line", async () => {
    const runner: TesseractRunner = async (_image, { psm }) => (
      psm === 7 ? { text: "Isn't that swell?", confidence: 96 } : { text: "Isn t that swell", confidence: 70 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 96 });
  });

  test("returns an empty reading when both modes see nothing", async () => {
    const runner: TesseractRunner = async () => ({ text: "   ", confidence: 0 });
    const captureId = await seedCapture();
    expect(await makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.6, height: 0.1 }, "eng"))
      .toEqual({ text: "", psm: 6, confidence: 0 });
  });

  test("rejects text captures", async () => {
    const captureId = await seedCapture("text");
    const runner: TesseractRunner = async () => ({ text: "unused", confidence: 90 });
    const failure = makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.6, height: 0.1 }, "eng");
    await expect(failure).rejects.toMatchObject({ code: "CAPTURE_IMAGE_NOT_FOUND", status: 404 });
  });

  test("rejects a crop smaller than the readable minimum", async () => {
    const captureId = await seedCapture();
    const runner: TesseractRunner = async () => ({ text: "unused", confidence: 90 });
    const failure = makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.001, height: 0.02 }, "eng");
    await expect(failure).rejects.toBeInstanceOf(AppError);
    await expect(failure).rejects.toMatchObject({ code: "OCR_REGION_TOO_SMALL", status: 400 });
  });

  test("answers busy instead of queueing a second OCR process", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let notifyStarted = () => {};
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const runner: TesseractRunner = async () => {
      notifyStarted();
      await gate;
      return { text: "text", confidence: 90 };
    };
    const captureId = await seedCapture();
    const service = makeService(runner, { maxConcurrent: 1 });
    const region = { x: 0.2, y: 0.8, width: 0.6, height: 0.1 };
    const first = service.extract(captureId, region, "eng");
    await started;
    await expect(service.extract(captureId, region, "eng")).rejects.toMatchObject({ code: "OCR_BUSY", status: 503 });
    release();
    await first;
  });
});

describe.skipIf(!tesseractAvailable)("OCR pipeline with the real Tesseract binary", () => {
  test("reads a cropped one-line subtitle", async () => {
    const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#101010"/>
      <text x="640" y="670" font-family="DejaVu Sans" font-size="44" fill="#ffffff" text-anchor="middle">Isn't that swell?</text>
    </svg>`;
    const image = new Uint8Array(await sharp(Buffer.from(svg)).webp({ quality: 80 }).toBuffer());
    const captureId = await seedCapture("image", 1280, 720);
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/webp" } });

    const result = await new OcrService({ repository: captures, storage }).extract(
      captureId,
      { x: 0.2, y: 0.86, width: 0.6, height: 0.1 },
      "eng",
    );
    expect(result.text).toBe("Isn't that swell?");
    expect(result.psm).toBe(7);
    expect(result.confidence).toBeGreaterThan(50);
  });
});
