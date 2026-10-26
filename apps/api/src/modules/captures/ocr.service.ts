import { existsSync } from "node:fs";
import path from "node:path";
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
  /** Segmentation mode that produced the returned text. */
  psm: number;
  /** Mean word confidence reported by Tesseract, 0–100. */
  confidence: number;
  /** Words in the returned reading that scored under `weakWordConfidence`. */
  weakWords: number;
  /**
   * Letter-bearing fragments dropped as noise. They are not in `text`, but
   * their presence means the cleanup may have removed a real short word, so
   * background auto-fill must stay conservative. Omitted when zero.
   */
  noiseWords?: number;
};

/**
 * Mean confidence hides isolated misreads: an LSTM confident about the words
 * around a mangled one still posts a high mean, so the interface needs the
 * count of individually untrustworthy words to warn about them.
 *
 * The ceilings come from observed readings: real misreads (a bracketed "[J"
 * for "...I", a "crossnairs") score in the 40s while correctly read words of
 * the same frame score 85+. 70 separates them with room for JPEG noise.
 */
export const weakWordConfidence = 70;

/**
 * Tesseract turns bright specular highlights and letterbox edges into
 * one- and two-letter tokens (`Q`, `iC`, `d`, `L)`). A token that scores under
 * the weak threshold is safe to drop only when it cannot plausibly be a word;
 * these short words are common enough that a weak reading of one may still be
 * the real word, so they stay in the text and raise the weak-word count.
 */
const commonShortWords = new Set([
  "a", "ah", "am", "an", "as", "at", "ax", "be", "by", "do", "dr", "eh", "er",
  "ex", "go", "he", "hi", "hm", "id", "if", "in", "is", "it", "ma", "me", "mm",
  "mr", "ms", "my", "no", "of", "oh", "ok", "on", "or", "ox", "pa", "pc", "sh",
  "so", "st", "to", "tv", "uh", "um", "up", "us", "we", "ya", "ye", "yo",
]);

/**
 * A weak token is noise when it has no letters, or when it is only one or two
 * letters and is not a common short word. Longer weak tokens are kept: they
 * are the real misreads (`nave`, `crossnairs`) the weak-word warning exists
 * for.
 */
export function isOcrNoiseWord(text: string, confidence: number): boolean {
  if (confidence >= weakWordConfidence) return false;
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return true;
  if (letters.length > 2) return false;
  return !commonShortWords.has(letters.join("").toLowerCase());
}

/**
 * Removes the leading dialogue markers subtitle files put before each speaker,
 * including a duplicated marker left by a noisy pass (`- - Our boy`). A dash
 * attached to a word (`-word`, `-1`) is left alone.
 */
export function stripDialogueMarkers(line: string): string {
  return line.replace(/^(?:\s*[-–—]\s+)+/, "").trim();
}

/**
 * Subtitle fonts draw a capital I as a bare stem, which Tesseract often reads
 * as `|` or `[` with high confidence (`| was`, `[t's`, `[ don't`). Repair the
 * shapes that map unambiguously to I, but leave bracketed sound cues such as
 * `[MUSIC PLAYING]` and `[laughs]` untouched.
 */
export function repairMisreadCapitalI(words: string[]): string[] {
  const hasClosingBracket = words.some((word) => word.includes("]"));
  return words.flatMap((word, index) => {
    if (hasClosingBracket) return [word];
    if (word === "|") {
      const next = words[index + 1] ?? "";
      // A pipe followed by a lowercase continuation is the pronoun I
      // (`| was`, `when | was`). A trailing pipe is a crop or cursor artifact
      // (`the office. |`), so drop it instead of inventing a word.
      return /^['’]?[a-z]/u.test(next) ? ["I"] : [];
    }
    if (word === "[") {
      const next = words[index + 1] ?? "";
      return /^['’]?[a-z]/u.test(next) ? ["I"] : [word];
    }
    if (/^\[(?:['’][a-z]+|t['’][a-z]+)$/u.test(word)) return [`I${word.slice(1)}`];
    return [word];
  });
}


/**
 * Every crop is read twice with different thresholds and the better reading
 * wins, so neither pass has to be safe on both clean and compressed frames.
 */
export type OcrVariant = "strict" | "loose";

export type TesseractReading = {
  text: string;
  confidence: number;
  weakWords: number;
  /** Letter-bearing tokens removed as noise; omitted when zero. */
  noiseWords?: number;
};

export type TesseractRunner = (
  image: Uint8Array,
  options: { psm: number; lang: OcrLanguage; timeoutMs: number; variant: OcrVariant },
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

const CROP_SCALE = 4;
const MAX_SCALED_WIDTH = 4_080;
const CROP_BORDER_PIXELS = 20;
/*
 * Only pure-white pixels pass the strict threshold, which keeps bright scene
 * elements behind the subtitle out of the text mask but erodes the
 * antialiased glyph edges of compressed frames ("have" can lose a stroke and
 * read as "nave"). The loose threshold keeps half-worn strokes connected —
 * it reads eroded video frames correctly — although a luminous background
 * floods its mask and produces nothing at all. The extraction therefore runs
 * both and keeps the more trustworthy reading.
 */
export const STRICT_THRESHOLD = 235;
export const LOOSE_THRESHOLD = 210;
/*
 * Character coverage of the two readings. A candidate that kept under 90% of
 * the other's non-whitespace characters dropped words to its threshold, so
 * only readings that cover the same ground are allowed to compete on mean
 * word confidence.
 */
const VARIANT_TEXT_GUARD = 0.9;
/*
 * A variant that gains a junk token can edge out the cleaner reading by a
 * fraction of a confidence point (`Q`-prefixed readings did this by 0.52).
 * Each weak word costs two points so a few extra fragments cannot win on mean
 * confidence alone.
 */
const WEAK_WORD_PENALTY = 2;
const CROP_PAD_X_RATIO = 0.005;
const CROP_PAD_Y_RATIO = 0.015;
const MIN_CROP_PAD = 4;
const MAX_CROP_PAD = 24;
const MIN_CROP_PIXELS = 6;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_CONCURRENT = 1;

type PixelCrop = { left: number; top: number; width: number; height: number };

/** A reading extended with the variant (and mode) that produced it. */
export type OcrReading = TesseractReading & {
  psm: number;
  variant: OcrVariant;
};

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
 * Preprocesses a subtitle crop for Tesseract: crop, grayscale, 4x upscale,
 * binarize the given threshold, invert to dark-on-light, then pad with a
 * quiet zone. The default threshold is the historical 235, so the strict
 * pass keeps the conservative reading the pipeline used before it read both
 * variants.
 */
export async function preprocessOcrCrop(
  image: Uint8Array,
  crop: PixelCrop,
  threshold: number = STRICT_THRESHOLD,
): Promise<Buffer> {
  const targetWidth = Math.max(1, Math.min(Math.round(crop.width * CROP_SCALE), MAX_SCALED_WIDTH));
  return sharp(image, { failOn: "warning", animated: false })
    .extract(crop)
    // Screenshots often carry an opaque alpha channel. Negating would invert
    // that channel to fully transparent, so drop it before the inversion.
    .removeAlpha()
    .grayscale()
    .resize({ width: targetWidth, kernel: "lanczos3" })
    .threshold(threshold)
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

/**
 * Chooses between the strict and loose readings of the same block. A reading
 * whose text retreats under 90% of the other's characters lost words to its
 * threshold and never beats the fuller text, whatever the confidences say
 * (LSTM scores a missing word's neighbours as if nothing were wrong).
 * Readings that cover the same ground compete on mean word confidence, and
 * an exact tie keeps the conservative strict pass.
 */
export function chooseBlockReading(strict: OcrReading, loose: OcrReading): OcrReading {
  if (!strict.text) return loose;
  if (!loose.text) return strict;
  const strictLength = strict.text.replace(/\s+/g, "").length;
  const looseLength = loose.text.replace(/\s+/g, "").length;
  const longest = Math.max(strictLength, looseLength);
  const shortest = Math.min(strictLength, looseLength);
  if (shortest < longest * VARIANT_TEXT_GUARD) {
    return strictLength >= looseLength ? strict : loose;
  }
  const score = (reading: OcrReading) => reading.confidence - reading.weakWords * WEAK_WORD_PENALTY;
  return score(loose) > score(strict) ? loose : strict;
}

/*
 * The repo ships the best-quality English LSTM data next to the API. The
 * distro package installs tessdata_fast models instead — they trade accuracy
 * for speed, and on real video clips they mangle words the best models read
 * cleanly ("crossnairs" for "crosshairs"). English is the only language the
 * extraction is proven on, so only eng data is vendored; `ind` and `eng+ind`
 * runs keep using the distro data and do not get the prefix. The `configs`
 * folder is vendored alongside because a custom TESSDATA_PREFIX also becomes
 * the home of the `tsv` config file the runner requests.
 */
const VENDORED_TESSDATA_DIR = path.resolve(import.meta.dir, "../../../assets/tessdata");

/**
 * Environment for the Tesseract process of one run. When the vendored best
 * English data is present, English runs read from it; everything else falls
 * back to whatever the system data provides, matching the behaviour the
 * pipeline had before the best models were vendored.
 */
export function tessdataEnv(lang: OcrLanguage): Record<string, string | undefined> {
  if (lang !== "eng" || !existsSync(path.join(VENDORED_TESSDATA_DIR, "eng.traineddata"))) {
    return process.env;
  }
  return { ...process.env, TESSDATA_PREFIX: VENDORED_TESSDATA_DIR };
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

type TsvWord = {
  text: string;
  confidence: number;
  left: number;
};

export function parseTesseractTsv(tsv: string): TesseractReading {
  const rows = tsv.split("\n").slice(1);
  const lines = new Map<string, TsvWord[]>();
  for (const row of rows) {
    const columns = row.split("\t");
    if (columns.length < 12 || Number(columns[0]) !== 5) continue;
    const text = (columns[11] ?? "").trim();
    if (!text) continue;
    const key = `${columns[1]}/${columns[2]}/${columns[3]}/${columns[4]}`;
    const confidence = Number(columns[10]);
    const word: TsvWord = {
      text,
      confidence: Number.isFinite(confidence) ? confidence : -1,
      left: Number.isFinite(Number(columns[6])) ? Number(columns[6]) : 0,
    };
    const line = lines.get(key);
    if (line) line.push(word);
    else lines.set(key, [word]);
  }

  const textLines: string[] = [];
  let confidenceTotal = 0;
  let confidenceCount = 0;
  let weakWords = 0;
  let noiseWords = 0;

  for (const words of lines.values()) {
    // A line is read left-to-right, so sorting also keeps the text stable if
    // Tesseract emits word rows out of order.
    words.sort((first, second) => first.left - second.left);
    const kept: TsvWord[] = [];
    for (const word of words) {
      if (isOcrNoiseWord(word.text, word.confidence)) {
        if (/\p{L}/u.test(word.text)) noiseWords += 1;
        continue;
      }
      kept.push(word);
    }
    if (kept.length === 0) continue;

    const text = stripDialogueMarkers(repairMisreadCapitalI(kept.map((word) => word.text)).join(" "));
    if (!text) continue;
    textLines.push(text);

    for (const word of kept) {
      if (!Number.isFinite(word.confidence)) continue;
      if (word.confidence < weakWordConfidence) weakWords += 1;
      if (word.confidence >= 0) {
        confidenceTotal += word.confidence;
        confidenceCount += 1;
      }
    }
  }

  return {
    text: textLines.join("\n").trim(),
    confidence: confidenceCount > 0 ? confidenceTotal / confidenceCount : 0,
    weakWords,
    noiseWords,
  };
}

export async function runTesseract(
  image: Uint8Array,
  options: { psm: number; lang: OcrLanguage; timeoutMs: number; variant: OcrVariant },
): Promise<TesseractReading> {
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn(
      [
        "tesseract",
        "stdin",
        "stdout",
        "-l",
        options.lang,
        "--psm",
        String(options.psm),
        // OEM 1 pins the LSTM models the shipped trained data actually uses
        // instead of relying on the default that picks whatever is available,
        // and DPI 300 replaces the resolution Tesseract would guess for stdin
        // pixels (stdin carries no metadata).
        "--oem",
        "1",
        "--dpi",
        "300",
        // The tsv config returns per-word confidences alongside the words, so
        // the caller can compare segmentation modes instead of guessing.
        "tsv",
      ],
      {
        stdin: image,
        stdout: "pipe",
        stderr: "pipe",
        // One OCR process must not fan out across every core of a small VPS.
        env: { ...tessdataEnv(options.lang), OMP_THREAD_LIMIT: "1" },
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
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\f/g, "")
    .split("\n")
    .map((line) => stripDialogueMarkers(line))
    .filter((line) => line.length > 0)
    .join("\n")
    .trim();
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

    return this.extractFromImage(stored.bytes, region, lang);
  }

  /**
   * Reads a crop from image bytes the caller already loaded. The background
   * backfill uses this to download each display image once and try several
   * subtitle bands without repeating the storage round-trip.
   */
  async extractFromImage(image: Uint8Array, region: OcrRegion, lang: OcrLanguage): Promise<OcrExtraction> {
    if (image.byteLength === 0) {
      throw new AppError("CAPTURE_IMAGE_NOT_FOUND", "Image is not available for this capture.", 404);
    }

    return this.withSlot(async () => {
      const metadata = await sharp(image, { failOn: "warning", animated: false })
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
      let variantImages: Record<OcrVariant, Buffer>;
      try {
        const [strict, loose] = await Promise.all([
          preprocessOcrCrop(image, paddedCrop, STRICT_THRESHOLD),
          preprocessOcrCrop(image, paddedCrop, LOOSE_THRESHOLD),
        ]);
        variantImages = { strict, loose };
      } catch {
        throw new AppError("INVALID_IMAGE", "The screenshot could not be processed.", 400);
      }

      const deadline = Date.now() + this.timeoutMs;
      // The variant reads and any single-line follow-ups draw from one deadline,
      // so a slow early pass leaves less time for the passes that follow it.
      const read = async (variant: OcrVariant, psm: number): Promise<OcrReading> => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
        }
        const reading = await this.runner(variantImages[variant], { psm, lang, timeoutMs: remaining, variant });
        return { ...reading, text: normalizeText(reading.text), psm, variant };
      };
      const finish = (reading: OcrReading): OcrExtraction => {
        const extraction: OcrExtraction = {
          text: reading.text,
          psm: reading.psm,
          confidence: Math.round(Math.min(100, Math.max(0, reading.confidence))),
          weakWords: reading.weakWords,
        };
        const noiseWords = reading.noiseWords ?? 0;
        if (noiseWords > 0) extraction.noiseWords = noiseWords;
        return extraction;
      };
      // The loose pass and the single-line follow-up only refine a reading the
      // request already has. If one of them runs into the deadline, the text in
      // hand is still usable, so the timeout must not turn the request into a
      // 503. Only a run with nothing to fall back to may fail the request.
      const readOptional = async (variant: OcrVariant, psm: number): Promise<OcrReading | null> => {
        try {
          return await read(variant, psm);
        } catch (error) {
          if (error instanceof AppError && error.code === "OCR_TIMEOUT") return null;
          throw error;
        }
      };

      // A two-line subtitle is a block: psm 6 keeps the line break and reads
      // both rows. psm 7 assumes a single line and locks onto the tail of the
      // lower row, so only ask for it when the block holds one line (or none).
      const strictBlock = await read("strict", 6);
      const looseBlock = await readOptional("loose", 6);

      // A loose-only single line is the reading the loose threshold is most
      // likely to get wrong: a flooded bright background becomes a short junk
      // token that still passes the "reading exists" checks. psm 7 is the
      // historical fallback for an empty strict block, so compare it with the
      // loose reading before choosing. The pass is best-effort because a
      // usable loose reading already exists and a timeout must not discard it.
      if (!strictBlock.text && looseBlock?.text && !looseBlock.text.includes("\n")) {
        const strictSingleLine = await readOptional("strict", 7);
        if (strictSingleLine?.text && chooseBlockReading(strictSingleLine, looseBlock) === strictSingleLine) {
          return finish(strictSingleLine);
        }
      }

      if (!strictBlock.text && !looseBlock?.text) {
        // Neither mask read anything as a block: psm 7 is the last attempt.
        // Strict goes first so the historical empty-case reading is unchanged.
        // When it also finds nothing, the loose mask gets a best-effort turn
        // because the strict threshold can erase faint glyphs entirely.
        const singleLine = await read("strict", 7);
        if (singleLine.text) return finish(singleLine);
        const looseSingleLine = await readOptional("loose", 7);
        return looseSingleLine?.text ? finish(looseSingleLine) : { text: "", psm: 6, confidence: 0, weakWords: 0 };
      }

      const block = looseBlock ? chooseBlockReading(strictBlock, looseBlock) : strictBlock;
      if (block.text.split("\n").length >= 2) return finish(block);

      const singleLine = await readOptional(block.variant, 7);
      if (singleLine) {
        const comparable = singleLine.text.length >= block.text.length * 0.6;
        if (comparable && singleLine.confidence >= block.confidence) return finish(singleLine);
      }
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
