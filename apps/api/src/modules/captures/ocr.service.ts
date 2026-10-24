import sharp from "sharp";
import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureRepository } from "./capture.repository";

export const ocrLanguages = ["eng", "ind", "eng+ind"] as const;
export type OcrLanguage = (typeof ocrLanguages)[number];

/** A crop rectangle expressed as fractions of the stored image, each 0–1. */
export type OcrRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OcrExtraction = {
  text: string;
  /** Page segmentation mode that produced the returned text. */
  psm: number;
  /** Mean word confidence reported by Tesseract, 0–100. */
  confidence: number;
};

export type TesseractReading = {
  text: string;
  confidence: number;
};

export type TesseractRunner = (
  image: Uint8Array,
  options: { psm: number; lang: OcrLanguage; timeoutMs: number },
) => Promise<TesseractReading>;

type OcrDependencies = {
  repository: Pick<CaptureRepository, "findById">;
  storage: Pick<ObjectStorage, "get">;
};

type OcrServiceOptions = {
  maxConcurrent?: number;
  timeoutMs?: number;
  runner?: TesseractRunner;
};

const CROP_SCALE = 3;
const MAX_SCALED_WIDTH = 3_000;
const CROP_BORDER_PIXELS = 20;
// Subtitle glyphs are pure white, while bright scene elements behind them
// (shirts, windows) are usually off-white. A lower threshold pulls those
// elements into the mask and can swallow the glyph fill next to them.
const CROP_THRESHOLD = 235;
const CROP_PAD_X_RATIO = 0.005;
const CROP_PAD_Y_RATIO = 0.015;
const MIN_CROP_PAD = 4;
const MAX_CROP_PAD = 24;
const MIN_CROP_PIXELS = 6;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_CONCURRENT = 1;

type PixelCrop = { left: number; top: number; width: number; height: number };

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Maps a normalized crop rectangle onto concrete pixels, clamped to the image bounds. */
export function regionToPixelCrop(region: OcrRegion, width: number, height: number): PixelCrop {
  const left = clamp(Math.round(region.x * width), 0, width - 1);
  const top = clamp(Math.round(region.y * height), 0, height - 1);
  const right = clamp(Math.round((region.x + region.width) * width), left + 1, width);
  const bottom = clamp(Math.round((region.y + region.height) * height), top + 1, height);
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * Grows a tight crop by a few pixels so ascenders, descenders, and the black
 * outline around white subtitles survive. A selection that hugs the glyphs is
 * the most common reason a line reads as a fragment.
 */
export function padPixelCrop(crop: PixelCrop, width: number, height: number): PixelCrop {
  const padX = clamp(Math.round(width * CROP_PAD_X_RATIO), MIN_CROP_PAD, MAX_CROP_PAD);
  const padY = clamp(Math.round(height * CROP_PAD_Y_RATIO), MIN_CROP_PAD, MAX_CROP_PAD);
  const left = clamp(crop.left - padX, 0, width - 1);
  const top = clamp(crop.top - padY, 0, height - 1);
  const right = clamp(crop.left + crop.width + padX, left + 1, width);
  const bottom = clamp(crop.top + crop.height + padY, top + 1, height);
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * Preprocesses a subtitle crop for Tesseract: crop, grayscale, 3x upscale,
 * threshold bright text, invert to dark-on-light, then pad with a quiet zone.
 * This mirrors the pipeline that reads white film subtitles reliably.
 */
export async function preprocessOcrCrop(image: Uint8Array, crop: PixelCrop): Promise<Buffer> {
  const targetWidth = Math.max(1, Math.min(Math.round(crop.width * CROP_SCALE), MAX_SCALED_WIDTH));
  return sharp(image, { failOn: "warning", animated: false })
    .extract(crop)
    // Screenshots often carry an opaque alpha channel. Negating would invert
    // that channel to fully transparent, so drop it before the inversion.
    .removeAlpha()
    .grayscale()
    .resize({ width: targetWidth, kernel: "lanczos3" })
    .threshold(CROP_THRESHOLD)
    .negate()
    .extend({
      top: CROP_BORDER_PIXELS,
      bottom: CROP_BORDER_PIXELS,
      left: CROP_BORDER_PIXELS,
      right: CROP_BORDER_PIXELS,
      background: "#ffffff",
    })
    .png()
    .toBuffer();
}

function spawnFailure(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code === "ENOENT") {
    return new AppError(
      "OCR_UNAVAILABLE",
      "The OCR engine is not installed on this server. Install tesseract-ocr and tesseract-ocr-eng.",
      503,
    );
  }
  return new AppError("OCR_FAILED", "Text extraction failed.", 500);
}

function parseTesseractTsv(tsv: string): TesseractReading {
  const rows = tsv.split("\n").slice(1);
  const lines: string[] = [];
  let currentKey = "";
  let currentWords: string[] = [];
  let confidenceTotal = 0;
  let confidenceCount = 0;

  const flush = () => {
    if (currentWords.length > 0) lines.push(currentWords.join(" "));
    currentWords = [];
  };

  for (const row of rows) {
    const columns = row.split("\t");
    if (columns.length < 12 || Number(columns[0]) !== 5) continue;
    const text = (columns[11] ?? "").trim();
    if (!text) continue;
    const key = `${columns[1]}/${columns[2]}/${columns[3]}/${columns[4]}`;
    if (key !== currentKey) {
      flush();
      currentKey = key;
    }
    currentWords.push(text);
    const confidence = Number(columns[10]);
    if (Number.isFinite(confidence) && confidence >= 0) {
      confidenceTotal += confidence;
      confidenceCount += 1;
    }
  }
  flush();

  return {
    text: lines.join("\n").trim(),
    confidence: confidenceCount > 0 ? confidenceTotal / confidenceCount : 0,
  };
}

export async function runTesseract(
  image: Uint8Array,
  options: { psm: number; lang: OcrLanguage; timeoutMs: number },
): Promise<TesseractReading> {
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn(
      // The tsv config returns per-word confidences alongside the words, so the
      // caller can compare segmentation modes instead of guessing.
      ["tesseract", "stdin", "stdout", "-l", options.lang, "--psm", String(options.psm), "tsv"],
      {
        stdin: image,
        stdout: "pipe",
        stderr: "pipe",
        // One OCR process must not fan out across every core of a small VPS.
        env: { ...process.env, OMP_THREAD_LIMIT: "1" },
      },
    );
  } catch (error) {
    throw spawnFailure(error);
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, options.timeoutMs);

  try {
    const [tsv, stderr] = await Promise.all([
      new Response(child.stdout as ReadableStream<Uint8Array>).text(),
      new Response(child.stderr as ReadableStream<Uint8Array>).text(),
    ]);
    const exitCode = await child.exited;
    if (timedOut) {
      throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
    }
    if (exitCode !== 0) {
      const reason = stderr.trim().split("\n")[0];
      throw new AppError("OCR_FAILED", reason ? `Text extraction failed: ${reason}` : "Text extraction failed.", 500);
    }
    return parseTesseractTsv(tsv);
  } catch (error) {
    if (timedOut) {
      throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
    }
    throw spawnFailure(error);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\f/g, "").trim();
}

export class OcrService {
  private running = 0;
  private readonly maxConcurrent: number;
  private readonly timeoutMs: number;
  private readonly runner: TesseractRunner;

  constructor(
    private readonly dependencies: OcrDependencies,
    options: OcrServiceOptions = {},
  ) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.runner = options.runner ?? runTesseract;
  }

  async extract(captureId: string, region: OcrRegion, lang: OcrLanguage): Promise<OcrExtraction> {
    const capture = await this.dependencies.repository.findById(captureId);
    if (!capture) throw new AppError("CAPTURE_NOT_FOUND", "Capture was not found.", 404);
    if (capture.kind !== "image" || !capture.objectKey) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Text extraction is only available for image captures.", 404);
    }

    let stored: Awaited<ReturnType<OcrDependencies["storage"]["get"]>>;
    try {
      stored = await this.dependencies.storage.get(capture.objectKey);
    } catch {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }
    if (stored.bytes.byteLength === 0) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }

    return this.withSlot(async () => {
      const metadata = await sharp(stored.bytes, { failOn: "warning", animated: false })
        .metadata()
        .catch(() => null);
      if (!metadata?.width || !metadata.height) {
        throw new AppError("INVALID_IMAGE", "The screenshot could not be read.", 400);
      }

      const crop = regionToPixelCrop(region, metadata.width, metadata.height);
      if (crop.width < MIN_CROP_PIXELS || crop.height < MIN_CROP_PIXELS) {
        throw new AppError("OCR_REGION_TOO_SMALL", "The crop is too small to read. Select a larger area.", 400);
      }

      const paddedCrop = padPixelCrop(crop, metadata.width, metadata.height);
      let image: Buffer;
      try {
        image = await preprocessOcrCrop(stored.bytes, paddedCrop);
      } catch {
        throw new AppError("INVALID_IMAGE", "The screenshot could not be processed.", 400);
      }

      const deadline = Date.now() + this.timeoutMs;
      const read = async (psm: number) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
        }
        const reading = await this.runner(image, { psm, lang, timeoutMs: remaining });
        return { ...reading, text: normalizeText(reading.text), psm };
      };
      const finish = (reading: { text: string; psm: number; confidence: number }): OcrExtraction => ({
        text: reading.text,
        psm: reading.psm,
        confidence: Math.round(Math.min(100, Math.max(0, reading.confidence))),
      });

      // A two-line subtitle is a block: psm 6 keeps the line break and reads
      // both rows. psm 7 assumes a single line and locks onto the tail of the
      // lower row, so only ask for it when the block holds one line (or none).
      const block = await read(6);
      const blockLines = block.text.length > 0 ? block.text.split("\n").length : 0;
      if (blockLines >= 2) return finish(block);

      const singleLine = await read(7);
      const comparable = singleLine.text.length >= block.text.length * 0.6;
      if (!block.text) {
        return singleLine.text.length > 0 ? finish(singleLine) : { text: "", psm: 6, confidence: 0 };
      }
      if (comparable && singleLine.confidence >= block.confidence) return finish(singleLine);
      return finish(block);
    });
  }

  private async withSlot<T>(operation: () => Promise<T>): Promise<T> {
    if (this.running >= this.maxConcurrent) {
      throw new AppError("OCR_BUSY", "Text extraction is busy. Try again in a moment.", 503);
    }
    this.running += 1;
    try {
      return await operation();
    } finally {
      this.running -= 1;
    }
  }
}
