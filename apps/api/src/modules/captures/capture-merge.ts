/** Maximum source frames a single merge can fold into its target. */
export const MAX_MERGE_SOURCE_CAPTURES = 19;

/** Maximum frames in one merged capture, including the target frame. */
export const MAX_MERGE_FRAMES = MAX_MERGE_SOURCE_CAPTURES + 1;

/** Nearby cues per side needed to build any merge the API accepts. */
export const MAX_SUBTITLE_CONTEXT_LIMIT = MAX_MERGE_SOURCE_CAPTURES;

/** Default number of nearby cues per side used by Context stitching. */
export const DEFAULT_SUBTITLE_CONTEXT_LIMIT = 3;

export type MergeContextFrame = {
  position: number;
  cueText: string;
  contextText: string | null;
};

function normalized(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function words(value: string): string[] {
  return normalized(value).split(" ").filter(Boolean);
}

function wordKey(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function sameWord(left: string, right: string): boolean {
  const leftKey = wordKey(left);
  return leftKey === wordKey(right) && leftKey.length > 0;
}

function startsWithCapital(word: string): boolean {
  return /^[^\p{L}]*\p{Lu}/u.test(word);
}

function containsWords(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0) return true;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    if (needle.every((word, offset) => sameWord(haystack[start + offset]!, word))) return true;
  }
  return false;
}

/** Largest suffix of `left` that is also a prefix of `right`. */
function overlapWords(left: string[], right: string[]): number {
  const maximum = Math.min(left.length, right.length);
  for (let size = maximum; size > 0; size -= 1) {
    let matches = true;
    for (let index = 0; index < size; index += 1) {
      if (!sameWord(left[left.length - size + index]!, right[index]!)) {
        matches = false;
        break;
      }
    }
    if (matches) return size;
  }
  return 0;
}

/**
 * Fold subtitle contexts into one reading-order passage. Rolling captions
 * repeat their tail at the start of the next cue, so the overlap is dropped
 * instead of duplicated. Contexts that already appear in full are ignored.
 */
export function mergeFrameContexts(frames: readonly MergeContextFrame[]): string {
  const ordered = [...frames].sort((left, right) => left.position - right.position);
  let merged = "";
  for (const frame of ordered) {
    const candidate = normalized(frame.contextText?.trim() ? frame.contextText : frame.cueText);
    if (!candidate) continue;
    if (!merged) {
      merged = candidate;
      continue;
    }
    const existingWords = words(merged);
    const candidateWords = candidate.split(" ");
    if (containsWords(existingWords, candidateWords)) continue;
    const overlap = overlapWords(existingWords, candidateWords);
    const minimumOverlap = startsWithCapital(candidateWords[0] ?? "") ? 2 : 1;
    const addition = candidateWords.slice(overlap >= minimumOverlap ? overlap : 0).join(" ");
    if (addition) merged = `${merged} ${addition}`;
  }
  return merged;
}

export function formatMergeTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

export function formatMergeRange(startMs: number, endMs: number): string {
  return `${formatMergeTime(startMs)}–${formatMergeTime(endMs)}`;
}

export type SourceNote = {
  startMs: number;
  endMs: number;
  text: string | null;
};

function alreadyIncludes(existing: string, value: string): boolean {
  const needle = normalized(value);
  return needle.length > 0 && normalized(existing).includes(needle);
}

/**
 * Append source-frame notes under a timestamp label. The target's own note is
 * left untouched; only content that came from another frame is labelled.
 */
export function appendSourceNotes(
  existing: string | null,
  sources: readonly SourceNote[],
): string | null {
  let result = existing?.trim() ? existing.trim() : "";
  for (const source of sources) {
    const text = source.text?.trim();
    if (!text || alreadyIncludes(result, text)) continue;
    const labeled = `[${formatMergeRange(source.startMs, source.endMs)}] ${text}`;
    result = result ? `${result}\n\n${labeled}` : labeled;
  }
  return result || null;
}
