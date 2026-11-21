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

/**
 * Finds the frame an encounter should open on. A stored frame wins; legacy
 * encounters fall back to matching the encountered form against each frame's
 * subtitle text, then to the primary frame.
 */
export function resolveEncounterFrameId(input: {
  frames: ResolvableFrame[];
  captureMediaId: string | null;
  forms?: Array<string | null | undefined>;
}): string | null {
  if (input.frames.length === 0) return null;
  if (input.captureMediaId && input.frames.some((frame) => frame.id === input.captureMediaId)) {
    return input.captureMediaId;
  }
  for (const form of input.forms ?? []) {
    const [match] = findFramesByForm(input.frames, form);
    if (match) return match.id;
  }
  return input.frames.find((frame) => frame.isPrimary)?.id ?? input.frames[0]?.id ?? null;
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
