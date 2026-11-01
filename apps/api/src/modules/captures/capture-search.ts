export const CAPTURE_SEARCH_MAX_LENGTH = 200;
export const CAPTURE_SEARCH_MIN_LENGTH = 2;

// Searches often paste punctuation from the source sentence. Strip it around
// each word while keeping apostrophes and hyphens that can live inside a word.
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Splits a capture text search into words and drops punctuation around each word. */
export function captureSearchTokens(query: string | undefined): string[] {
  if (!query) return [];
  return query
    .trim()
    .split(/\s+/u)
    .map((token) => token.replace(EDGE_PUNCTUATION, ""))
    .filter((token) => token.length > 0);
}

/**
 * Canonical search text. Cursors store this form so a copied phrase with or
 * without its commas and question marks can continue the same result set.
 */
export function normalizeCaptureSearch(query: string | undefined): string | undefined {
  const tokens = captureSearchTokens(query);
  return tokens.length > 0 ? tokens.join(" ") : undefined;
}
