import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureRepository, OcrCandidate, OcrResultStatus } from "./capture.repository";
import type { OcrExtraction, OcrLanguage, OcrRegion, OcrService } from "./ocr.service";

export const DEFAULT_MIN_CONFIDENCE = 60;
export const DEFAULT_MAX_WEAK_WORDS = 0;
export const DEFAULT_MAX_CHARACTERS = 300;
export const DEFAULT_MAX_LINES = 4;

/**
 * The stored display image is the recognition source. These bands start with
 * the bottom subtitle area most video players use and widen only when that
 * reading is empty or too weak to trust. The full image is the last resort
 * because it also contains player chrome and scene text.
 */
export const OCR_BACKFILL_REGIONS = [
  // Start with the same bottom band the manual reader offers by default. The
  // taller bands below reach subtitles some players place higher, but they
  // also admit bright scene elements that read as junk (`Q`, `iC d`).
  { name: "subtitle", region: { x: 0.04, y: 0.79, width: 0.92, height: 0.19 } },
  { name: "subtitle-tall", region: { x: 0.04, y: 0.70, width: 0.92, height: 0.28 } },
  { name: "wide", region: { x: 0.02, y: 0.57, width: 0.96, height: 0.42 } },
  { name: "full", region: { x: 0, y: 0, width: 1, height: 1 } },
] as const satisfies ReadonlyArray<{ name: string; region: OcrRegion }>;

export type OcrBackfillRegionName = (typeof OCR_BACKFILL_REGIONS)[number]["name"];

export type OcrBackfillDecision = "applied" | "suggested" | "empty" | "failed" | "skipped";

export type OcrAcceptanceOptions = {
  minConfidence?: number;
  maxWeakWords?: number;
  maxCharacters?: number;
  maxLines?: number;
};

export type OcrBackfillEvent = {
  captureId: string;
  decision: OcrBackfillDecision;
  text: string | null;
  confidence: number | null;
  weakWords: number | null;
  noiseWords: number | null;
  region: OcrBackfillRegionName | null;
  error?: string;
  index: number;
  total: number;
};

export type OcrBackfillReport = {
  analyzed: number;
  applied: number;
  suggested: number;
  empty: number;
  failed: number;
  skipped: number;
  stoppedByRuntime: boolean;
};

export type OcrBackfillOptions = {
  limit: number;
  apply: boolean;
  lang: OcrLanguage;
  minConfidence?: number;
  maxWeakWords?: number;
  /** Stop before starting another capture once this much time has passed. 0 means no limit. */
  maxRuntimeMs?: number;
  retryFailed?: boolean;
  /** Reprocess captures that already hold a suggestion; Context is never overwritten. */
  retrySuggested?: boolean;
  captureId?: string;
  now?: () => number;
  onProgress?: (event: OcrBackfillEvent) => void;
};

type OcrBackfillDependencies = {
  repository: Pick<CaptureRepository, "listOcrCandidates" | "recordOcrResult">;
  storage: Pick<ObjectStorage, "get">;
  ocr: Pick<OcrService, "extractFromImage">;
};

type RegionReading = {
  text: string;
  confidence: number;
  weakWords: number;
  noiseWords: number;
  region: OcrBackfillRegionName;
  autoFill: boolean;
};

/**
 * Trims the blank edges of each OCR row and drops empty rows. Tesseract often
 * reports an empty leading row for a box that only contains one subtitle line.
 */
export function normalizeOcrText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n")
    .trim();
}

const SOUND_CUE_WORDS = new Set([
  "applause",
  "continues",
  "crosstalk",
  "fades",
  "footstep",
  "footsteps",
  "gasps",
  "gasping",
  "inaudible",
  "laughing",
  "laughs",
  "laughter",
  "music",
  "musics",
  "out",
  "playing",
  "rain",
  "screaming",
  "screams",
  "sighing",
  "sighs",
  "silence",
  "stops",
  "thunder",
  "up",
]);

/**
 * True when nothing but a sound description remains after removing bracketed
 * cues and music notes, e.g. `[MUSIC PLAYING]`, `(laughs)`, or `♪ ♪`.
 */
export function isSoundCueOnly(text: string): boolean {
  const withoutBracketedCues = text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[♪♫♬]/g, " ");
  if (!/\p{L}/u.test(withoutBracketedCues)) return true;
  const words = withoutBracketedCues
    .toLowerCase()
    .replace(/[^a-z\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return words.length > 0 && words.every((word) => SOUND_CUE_WORDS.has(word));
}

export function isMeaningfulOcrText(text: string): boolean {
  return /\p{L}/u.test(text) && !isSoundCueOnly(text);
}

/**
 * Gate for writing OCR text into Context. A reading that fails this stays in
 * `ocr_text` as a suggestion, so a weak frame never silently becomes the
 * sentence the archive treats as real.
 */
export function isAutoFillEligible(reading: OcrExtraction, options: OcrAcceptanceOptions = {}): boolean {
  const text = normalizeOcrText(reading.text);
  if (!text) return false;
  const lines = text.split("\n").length;
  if (lines > (options.maxLines ?? DEFAULT_MAX_LINES)) return false;
  if (text.length > (options.maxCharacters ?? DEFAULT_MAX_CHARACTERS)) return false;
  if (!isMeaningfulOcrText(text)) return false;
  if (reading.confidence < (options.minConfidence ?? DEFAULT_MIN_CONFIDENCE)) return false;
  if (reading.weakWords > (options.maxWeakWords ?? DEFAULT_MAX_WEAK_WORDS)) return false;
  // Cleanup may have dropped a short token that was a real word. Keep that
  // reading as a suggestion instead of silently autofilling a sentence with a
  // hole in it.
  if ((reading.noiseWords ?? 0) > 0) return false;
  return true;
}

export class OcrBackfill {
  constructor(private readonly dependencies: OcrBackfillDependencies) {}

  async run(options: OcrBackfillOptions): Promise<OcrBackfillReport> {
    const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
    const maxWeakWords = options.maxWeakWords ?? DEFAULT_MAX_WEAK_WORDS;
    const maxRuntimeMs = options.maxRuntimeMs ?? 0;
    const now = options.now ?? Date.now;
    const startedAt = now();
    const candidates = await this.dependencies.repository.listOcrCandidates({
      limit: options.limit,
      ...(options.retryFailed ? { retryFailed: true } : {}),
      ...(options.retrySuggested ? { retrySuggested: true } : {}),
      ...(options.captureId ? { captureId: options.captureId } : {}),
    });
    const report: OcrBackfillReport = {
      analyzed: 0,
      applied: 0,
      suggested: 0,
      empty: 0,
      failed: 0,
      skipped: 0,
      stoppedByRuntime: false,
    };

    for (let index = 0; index < candidates.length; index += 1) {
      if (maxRuntimeMs > 0 && now() - startedAt >= maxRuntimeMs) {
        report.stoppedByRuntime = true;
        break;
      }
      const candidate = candidates[index]!;
      const event = await this.processCandidate(candidate, {
        lang: options.lang,
        minConfidence,
        maxWeakWords,
        index: index + 1,
        total: candidates.length,
      });
      if (options.apply) {
        try {
          const recorded = await this.record(candidate, event, options.retrySuggested === true);
          if (!recorded) event.decision = "skipped";
        } catch (error) {
          event.decision = "failed";
          event.error = error instanceof Error ? error.message : String(error);
        }
      }
      report.analyzed += 1;
      report[event.decision] += 1;
      options.onProgress?.(event);
    }

    return report;
  }

  private async processCandidate(
    candidate: OcrCandidate,
    input: { lang: OcrLanguage; minConfidence: number; maxWeakWords: number; index: number; total: number },
  ): Promise<OcrBackfillEvent> {
    try {
      const reading = await this.read(candidate, input.lang, {
        minConfidence: input.minConfidence,
        maxWeakWords: input.maxWeakWords,
      });
      if (!reading) {
        return {
          captureId: candidate.id,
          decision: "empty",
          text: null,
          confidence: null,
          weakWords: null,
          noiseWords: null,
          region: null,
          index: input.index,
          total: input.total,
        };
      }
      return {
        captureId: candidate.id,
        decision: reading.autoFill ? "applied" : "suggested",
        text: reading.text,
        confidence: reading.confidence,
        weakWords: reading.weakWords,
        noiseWords: reading.noiseWords,
        region: reading.region,
        index: input.index,
        total: input.total,
      };
    } catch (error) {
      return {
        captureId: candidate.id,
        decision: "failed",
        text: null,
        confidence: null,
        weakWords: null,
        noiseWords: null,
        region: null,
        error: error instanceof Error ? error.message : String(error),
        index: input.index,
        total: input.total,
      };
    }
  }

  private async read(
    candidate: OcrCandidate,
    lang: OcrLanguage,
    acceptance: OcrAcceptanceOptions,
  ): Promise<RegionReading | null> {
    const stored = await this.dependencies.storage.get(candidate.objectKey);
    if (stored.bytes.byteLength === 0) {
      throw new Error("The display image object is empty.");
    }

    let fallback: RegionReading | null = null;
    for (const { name, region } of OCR_BACKFILL_REGIONS) {
      let extraction: OcrExtraction;
      try {
        extraction = await this.dependencies.ocr.extractFromImage(stored.bytes, region, lang);
      } catch (error) {
        // Keep a lower-confidence reading from an earlier band instead of
        // turning the whole capture into a failure when a wider pass times out.
        if (fallback) break;
        throw error;
      }
      const text = normalizeOcrText(extraction.text);
      if (!text || !isMeaningfulOcrText(text)) continue;
      const reading: RegionReading = {
        text,
        confidence: extraction.confidence,
        weakWords: extraction.weakWords,
        noiseWords: extraction.noiseWords ?? 0,
        region: name,
        autoFill: isAutoFillEligible({ ...extraction, text }, acceptance),
      };
      if (reading.autoFill) return reading;
      // Keep the first meaningful band when several are merely suggestions.
      // The narrow subtitle band is the most likely to be the actual line.
      if (!fallback) fallback = reading;
    }
    return fallback;
  }

  private async record(candidate: OcrCandidate, event: OcrBackfillEvent, allowSuggested: boolean): Promise<boolean> {
    const status: OcrResultStatus = event.decision === "applied"
      ? "applied"
      : event.decision === "suggested"
        ? "suggested"
        : event.decision === "empty"
          ? "empty"
          : "failed";
    const recorded = await this.dependencies.repository.recordOcrResult(candidate.id, {
      status,
      text: event.text,
      confidence: event.confidence,
      weakWords: event.weakWords,
      attemptedAt: new Date(),
      applyToContext: event.decision === "applied",
      allowSuggested,
    });
    if (!recorded) return false;
    // The database decides whether Context was still empty; reflect the actual
    // result so the cron log cannot claim a fill the owner pre-empted.
    if (recorded.ocrStatus === "applied") event.decision = "applied";
    else if (recorded.ocrStatus === "suggested") event.decision = "suggested";
    else if (recorded.ocrStatus === "empty") event.decision = "empty";
    else if (recorded.ocrStatus === "failed") event.decision = "failed";
    return true;
  }
}
