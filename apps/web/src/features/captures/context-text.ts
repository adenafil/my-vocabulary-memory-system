export type ContextMergeAction = "fill" | "append" | "unchanged";

export type ContextMergeResult = {
  value: string;
  action: ContextMergeAction;
};

export type StitchDirection = "previous" | "next";

export type StitchContextAction = "fill" | "prepend" | "append" | "unchanged";

export type StitchContextResult = {
  value: string;
  action: StitchContextAction;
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

/** True when the cue text already appears in the Context draft. */
export function contextContainsCue(current: string, cueText: string): boolean {
  const cue = words(cueText);
  if (cue.length === 0) return false;
  const existing = words(current);
  return existing.length > 0 && containsWords(existing, cue);
}

/**
 * Add one subtitle cue before or after the current Context draft. Overlapping
 * words from rolling captions are dropped, and a cue already present in the
 * draft is left untouched instead of being added twice.
 */
export function stitchCueContext(
  current: string,
  cueText: string,
  direction: StitchDirection,
): StitchContextResult {
  const cue = normalized(cueText);
  if (!cue) return { value: current, action: "unchanged" };

  const existing = current.trim();
  if (!existing) return { value: cue, action: "fill" };

  const existingWords = words(existing);
  const cueWords = cue.split(" ");
  if (containsWords(existingWords, cueWords)) return { value: current, action: "unchanged" };

  if (direction === "next") {
    const overlap = overlapWords(existingWords, cueWords);
    // A lone repeated word at the start of a capitalised cue is probably a new
    // sentence, not a rolling caption. Require a phrase before dropping it.
    const minimumOverlap = startsWithCapital(cueWords[0] ?? "") ? 2 : 1;
    const addition = cueWords.slice(overlap >= minimumOverlap ? overlap : 0).join(" ");
    if (!addition) return { value: current, action: "unchanged" };
    return { value: `${existing} ${addition}`, action: "append" };
  }

  const overlap = overlapWords(cueWords, existingWords);
  const minimumOverlap = startsWithCapital(existingWords[0] ?? "") ? 2 : 1;
  const addition = cueWords.slice(0, cueWords.length - (overlap >= minimumOverlap ? overlap : 0)).join(" ");
  if (!addition) return { value: current, action: "unchanged" };
  return { value: `${addition} ${existing}`, action: "prepend" };
}

/** A cue that does not end in sentence punctuation probably continues later. */
export function cueLooksUnfinished(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return !/[.!?…]["'”’)\]]*$/.test(trimmed);
}

/**
 * Merge an OCR extraction into the current Context draft without overwriting
 * anything the user already wrote. An empty Context is filled, an existing one
 * gets the extraction appended, and an exact repeat is left untouched.
 */
export function mergeOcrContext(current: string, extracted: string): ContextMergeResult {
  const next = extracted.trim();
  if (!next) return { value: current, action: "unchanged" };

  const existing = current.trim();
  if (!existing) return { value: next, action: "fill" };
  if (normalized(existing) === normalized(next)) return { value: current, action: "unchanged" };

  return { value: `${existing}\n${next}`, action: "append" };
}
