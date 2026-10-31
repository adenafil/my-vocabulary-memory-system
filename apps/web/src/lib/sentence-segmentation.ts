const abbreviatingTitle = "(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|e\\.g|i\\.e|U\\.S|a\\.m|p\\.m|[A-Z])";
const abbreviationFragment = new RegExp(`^(?:${abbreviatingTitle}\\.(?:\\s+(?:and|&)\\s+${abbreviatingTitle}\\.)?)$`);

/** Some engines still cut a leading "Dr." or an initial into its own segment. */
function mergeAbbreviationFragments(parts: string[]): string[] {
  const merged: string[] = [];
  for (const part of parts) {
    const previous = merged[merged.length - 1];
    if (previous && abbreviationFragment.test(previous)) {
      merged[merged.length - 1] = `${previous} ${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged;
}

/**
 * Segments a block of prose into sentences.
 *
 * `Intl.Segmenter` understands abbreviations, decimals, and quoted dialogue
 * better than a punctuation regex. The fallback keeps older runtimes working.
 */
export function splitSentences(block: string): string[] {
  const trimmed = block.trim();
  if (!trimmed) return [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
    const parts = [...segmenter.segment(trimmed)]
      .map((part) => part.segment.trim())
      .filter(Boolean);
    return mergeAbbreviationFragments(parts);
  }
  return mergeAbbreviationFragments(
    trimmed
      .match(/[^.!?…。！？]+[.!?…。！？]*/g)
      ?.map((part) => part.trim())
      .filter(Boolean) ?? [trimmed],
  );
}
