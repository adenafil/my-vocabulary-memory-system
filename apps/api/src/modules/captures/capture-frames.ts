import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureFrameRecord } from "./capture.repository";

export type PublicCaptureFrame = Pick<
  CaptureFrameRecord,
  | "id"
  | "isPrimary"
  | "sourceCaptureId"
  | "subtitleStartMs"
  | "subtitleEndMs"
  | "contextText"
  | "sourceUrl"
> & {
  imageUrl: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
};

/** The minimum a caller needs to locate the frame an encounter came from. */
export type ResolvableFrame = Pick<PublicCaptureFrame, "id" | "isPrimary" | "contextText">;

export function toPublicFrame(frame: CaptureFrameRecord): Omit<PublicCaptureFrame, "imageUrl"> {
  return {
    id: frame.id,
    isPrimary: frame.isPrimary,
    sourceCaptureId: frame.sourceCaptureId,
    subtitleStartMs: frame.subtitleStartMs,
    subtitleEndMs: frame.subtitleEndMs,
    contextText: frame.contextText,
    sourceUrl: frame.sourceUrl,
    mimeType: frame.mimeType,
    width: frame.width,
    height: frame.height,
  };
}

/**
 * Presigns each frame once. The primary frame reuses the Capture's own display
 * URL so a merged moment and its primary frame never disagree.
 */
export async function presignPublicFrames(input: {
  frames: CaptureFrameRecord[];
  primaryImageUrl: string | null;
  storage: Pick<ObjectStorage, "createTemporaryReadUrl">;
  temporaryUrlTtlSeconds: number;
}): Promise<PublicCaptureFrame[]> {
  return Promise.all(input.frames.map(async (frame) => ({
    ...toPublicFrame(frame),
    imageUrl: frame.isPrimary
      ? input.primaryImageUrl
      : frame.objectKey
        ? await input.storage.createTemporaryReadUrl(frame.objectKey, input.temporaryUrlTtlSeconds)
        : null,
  })));
}

export type FrameResolutionReason =
  | "stored"
  | "form"
  | "form_context"
  | "context"
  | "ambiguous"
  | "fallback"
  | "none";

export type EncounterFrameResolution = {
  frameId: string | null;
  reason: FrameResolutionReason;
  /** Form-matching frames when the match stayed ambiguous and fell back. */
  candidateFrameIds?: string[];
};

export type ResolveEncounterFrameInput = {
  frames: ResolvableFrame[];
  captureMediaId: string | null;
  forms?: Array<string | null | undefined>;
  /** Encounter context, most specific first (anchored paragraph, then capture). */
  contextTexts?: Array<string | null | undefined>;
};

/** Minimum context score before a context-only or tie-breaking guess is trusted. */
export const FRAME_CONTEXT_MIN_SCORE = 60;

const CONTEXT_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "did", "do",
  "does", "for", "from", "had", "has", "have", "he", "her", "his", "i", "if",
  "in", "is", "it", "its", "me", "my", "no", "not", "of", "on", "or", "our",
  "she", "so", "that", "the", "their", "them", "then", "there", "these", "they",
  "this", "to", "was", "we", "were", "what", "when", "where", "which", "who",
  "will", "with", "would", "you", "your",
]);

/**
 * Resolves the frame an encounter belongs to. Confident term/context evidence
 * wins so a stale stored frame (often the default primary from an older link)
 * can be corrected; the stored frame is kept when evidence is ambiguous or
 * weak. Legacy encounters match their form against each frame's context text;
 * when that leaves several candidates (or none), the encounter's own context
 * is compared to the frame context. Ties and weak evidence fall back to the
 * primary frame rather than guessing.
 */
export function resolveEncounterFrame(input: ResolveEncounterFrameInput): EncounterFrameResolution {
  const { frames } = input;
  if (frames.length === 0) return { frameId: null, reason: "none" };
  const stored = input.captureMediaId
    ? frames.find((frame) => frame.id === input.captureMediaId) ?? null
    : null;
  const resolved = (frameId: string, reason: "form" | "form_context" | "context"): EncounterFrameResolution =>
    stored?.id === frameId ? { frameId, reason: "stored" } : { frameId, reason };

  const contextTexts = uniqueContextTexts(input.contextTexts);
  let ambiguousMatches: ResolvableFrame[] | null = null;
  for (const form of input.forms ?? []) {
    const matches = findFramesByForm(frames, form);
    if (matches.length === 0) continue;
    if (matches.length === 1) {
      return resolved(matches[0]!.id, "form");
    }
    const byContext = chooseByContext(matches, contextTexts);
    if (byContext) return resolved(byContext.id, "form_context");
    ambiguousMatches ??= matches;
  }

  if (!ambiguousMatches) {
    for (const contextText of contextTexts) {
      const byContext = uniqueBestFrame(
        frames,
        (frame) => frame.contextText ? contextMatchScore(frame.contextText, contextText) : 0,
        FRAME_CONTEXT_MIN_SCORE,
      );
      if (byContext) return resolved(byContext.id, "context");
    }
  }

  if (stored) return { frameId: stored.id, reason: "stored" };
  if (ambiguousMatches) {
    return {
      frameId: fallbackFrameId(frames),
      reason: "ambiguous",
      candidateFrameIds: ambiguousMatches.map((frame) => frame.id),
    };
  }
  return { frameId: fallbackFrameId(frames), reason: "fallback" };
}

/** Frame id only, for response mapping. */
export function resolveEncounterFrameId(input: ResolveEncounterFrameInput): string | null {
  return resolveEncounterFrame(input).frameId;
}

function fallbackFrameId(frames: ResolvableFrame[]): string | null {
  return frames.find((frame) => frame.isPrimary)?.id ?? frames[0]?.id ?? null;
}

function chooseByContext<T extends ResolvableFrame>(
  frames: T[],
  contextTexts: string[],
): T | null {
  for (const contextText of contextTexts) {
    const resolved = uniqueBestFrame(
      frames,
      (frame) => frame.contextText ? contextMatchScore(frame.contextText, contextText) : 0,
      FRAME_CONTEXT_MIN_SCORE,
    );
    if (resolved) return resolved;
  }
  return null;
}

function uniqueBestFrame<T extends ResolvableFrame>(
  frames: T[],
  scoreOf: (frame: T) => number,
  minimumScore: number,
): T | null {
  let best: T | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  let tied = false;
  for (const frame of frames) {
    const score = scoreOf(frame);
    if (score > bestScore) {
      best = frame;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }
  if (!best || tied || bestScore < minimumScore) return null;
  return best;
}

function uniqueContextTexts(values: Array<string | null | undefined> | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase("en-US");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

const CONTEXT_WORD_PATTERN = /[\p{L}\p{N}]+/gu;

function tokenizeContext(value: string): string[] {
  return value.toLocaleLowerCase("en-US").match(CONTEXT_WORD_PATTERN) ?? [];
}

function meaningfulContextTokens(tokens: string[]): string[] {
  const filtered = tokens.filter((token) => token.length >= 2 && !CONTEXT_STOP_WORDS.has(token));
  return filtered.length > 0 ? filtered : tokens;
}

function containsTokenSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    let matches = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}

/**
 * Deterministic similarity between a frame's context and the encounter's
 * context. Exact text scores 1000, whole-phrase containment scores 500, and
 * token overlap scores 0–100 by Jaccard similarity. Callers only accept a
 * unique best above the threshold, so unrelated shared words stay ambiguous.
 */
export function contextMatchScore(frameContextText: string, encounterContextText: string): number {
  if (!frameContextText.trim() || !encounterContextText.trim()) return 0;
  const frameAll = tokenizeContext(frameContextText);
  const contextAll = tokenizeContext(encounterContextText);
  if (frameAll.length === 0 || contextAll.length === 0) return 0;
  if (frameAll.join(" ") === contextAll.join(" ")) return 1000;

  const frameTokens = meaningfulContextTokens(frameAll);
  const contextTokens = meaningfulContextTokens(contextAll);
  if (containsTokenSequence(contextTokens, frameTokens) || containsTokenSequence(frameTokens, contextTokens)) {
    return 500;
  }

  const frameUnique = new Set(frameTokens);
  const contextUnique = new Set(contextTokens);
  let shared = 0;
  for (const token of frameUnique) {
    if (contextUnique.has(token)) shared += 1;
  }
  if (shared === 0) return 0;
  const union = frameUnique.size + contextUnique.size - shared;
  return Math.round((shared / union) * 100);
}

/** Every frame whose subtitle text contains the given form as a whole word. */
export function findFramesByForm<T extends ResolvableFrame>(frames: T[], form: string | null | undefined): T[] {
  const needle = form?.trim();
  if (!needle || needle.length < 2) return [];
  return frames.filter((frame) => frame.contextText !== null && containsWholeTerm(frame.contextText, needle));
}

function containsWholeTerm(haystack: string, needle: string): boolean {
  const text = haystack.toLocaleLowerCase("en-US");
  const term = needle.toLocaleLowerCase("en-US");
  let index = text.indexOf(term);
  while (index >= 0) {
    if (!isWordCharacter(text[index - 1]) && !isWordCharacter(text[index + term.length])) return true;
    index = text.indexOf(term, index + 1);
  }
  return false;
}

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

function isWordCharacter(value: string | undefined): boolean {
  return value !== undefined && WORD_CHARACTER.test(value);
}
