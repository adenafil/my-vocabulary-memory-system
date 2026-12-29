import type { Capture } from "@/types/api";

export const MAX_VOCABULARY_ITEMS = 20;
export const MAX_VOCABULARY_ITEM_LENGTH = 80;
export const MAX_VOCABULARY_SUGGESTIONS = 8;

/**
 * Function words and dialogue fillers make poor vocabulary picks: they are
 * frequent in every passage and say nothing about what is worth learning.
 */
const STOP_WORDS = new Set(`a about above after again against all am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how i i'd i'll i'm i've if in into is isn't it it's its itself just let's me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when where which while who whom why will with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves ah eh hey hi hmm oh okay ok ooh uh um yeah yep nope`.split(/\s+/));

const WORD_PATTERN = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;
const LIST_MARKER_PATTERN = /^(?:[-*•]|\d+[.)])\s+/;
const HORIZONTAL_SPACE_PATTERN = /^[ \t]+$/;
const PHRASE_MAX_WORDS = 4;
// A phrase may end in a particle ("keep up", "shell out") even though the
// particle is a stop word on its own.
const PHRASE_PARTICLES = new Set("up out off on in down over back away through around about along apart aside together forward with to for".split(" "));

type VocabularyCandidate = {
  item: string;
  count: number;
  first: number;
  phrase: boolean;
};

type VocabularySourceIndex = {
  words: VocabularyCandidate[];
  phrases: VocabularyCandidate[];
};

type SourceToken = {
  key: string;
  start: number;
  end: number;
};

export type VocabularySuggestionOptions = {
  limit?: number;
  /** Selected items are left out of the suggestion list, case-insensitively. */
  exclude?: readonly string[];
};

function normalizeVocabularyItem(value: string): string {
  return value.trim().replace(LIST_MARKER_PATTERN, "").replace(/\s+/g, " ").trim().slice(0, MAX_VOCABULARY_ITEM_LENGTH);
}

function normalizeQuery(value: string): string {
  return value.replaceAll("’", "'").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Splits pasted or typed input into clean, de-duplicated vocabulary items. */
export function parseVocabularyItems(value: string): string[] {
  const items: string[] = [];
  const seen = new Set<string>();
  for (const part of value.split(/[\n,;]+/)) {
    const item = normalizeVocabularyItem(part);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
    if (items.length >= MAX_VOCABULARY_ITEMS) break;
  }
  return items;
}

/** Adds new items to an existing selection without duplicates or overflow. */
export function mergeVocabularyItems(current: readonly string[], incoming: readonly string[]): string[] {
  const merged = [...current];
  const seen = new Set(merged.map(item => item.toLowerCase()));
  for (const value of incoming) {
    const item = normalizeVocabularyItem(value);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= MAX_VOCABULARY_ITEMS) break;
  }
  return merged;
}

function buildVocabularySourceIndex(text: string | null | undefined): VocabularySourceIndex {
  if (!text) return { words: [], phrases: [] };
  const tokens: SourceToken[] = [];
  for (const match of text.matchAll(WORD_PATTERN)) {
    const raw = match[0];
    const start = match.index ?? 0;
    tokens.push({
      key: raw.replaceAll("’", "'").toLowerCase(),
      start,
      end: start + raw.length,
    });
  }

  const words = new Map<string, VocabularyCandidate>();
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (token.key.length < 3 || STOP_WORDS.has(token.key)) continue;
    const existing = words.get(token.key);
    if (existing) existing.count += 1;
    else words.set(token.key, { item: token.key, count: 1, first: index, phrase: false });
  }

  const phrases = new Map<string, VocabularyCandidate>();
  for (let start = 0; start < tokens.length; start++) {
    const first = tokens[start]!;
    if (first.key.length < 2 || STOP_WORDS.has(first.key)) continue;
    let phraseKey = first.key;
    let wordCount = 1;
    let hasSubstantiveWord = first.key.length >= 3;
    for (let end = start + 1; end < tokens.length && wordCount < PHRASE_MAX_WORDS; end++) {
      const previous = tokens[end - 1]!;
      const token = tokens[end]!;
      // Phrases stay within one line and never cross punctuation.
      if (!HORIZONTAL_SPACE_PATTERN.test(text.slice(previous.end, token.start))) break;
      wordCount += 1;
      phraseKey = `${phraseKey} ${token.key}`;
      if (token.key.length >= 3 && !STOP_WORDS.has(token.key)) hasSubstantiveWord = true;
      const canEnd = !STOP_WORDS.has(token.key) || PHRASE_PARTICLES.has(token.key);
      if (!hasSubstantiveWord || !canEnd) continue;
      const existing = phrases.get(phraseKey);
      if (existing) existing.count += 1;
      else phrases.set(phraseKey, { item: phraseKey, count: 1, first: start, phrase: true });
    }
  }

  const byFrequencyThenSourceOrder = (left: VocabularyCandidate, right: VocabularyCandidate) =>
    right.count - left.count || left.first - right.first || left.item.localeCompare(right.item);
  return {
    words: [...words.values()].sort(byFrequencyThenSourceOrder),
    phrases: [...phrases.values()].sort(byFrequencyThenSourceOrder),
  };
}

/**
 * Suggests single words from the capture's source text for an empty query.
 * Typed queries also look for contiguous source phrases through
 * suggestVocabularyMatches.
 */
export function suggestVocabularyItems(text: string | null | undefined, limit = 18): string[] {
  if (limit <= 0) return [];
  return buildVocabularySourceIndex(text).words.slice(0, limit).map(candidate => candidate.item);
}

/**
 * Suggests words and contiguous phrases from the complete source text. An
 * empty query returns the most frequent source words; otherwise prefix
 * matches come first, followed by other source matches ordered by frequency
 * and source order.
 */
export function suggestVocabularyMatches(
  text: string | null | undefined,
  query: string,
  { limit = MAX_VOCABULARY_SUGGESTIONS, exclude = [] }: VocabularySuggestionOptions = {},
): string[] {
  if (limit <= 0) return [];
  const excluded = new Set(exclude.map(item => normalizeVocabularyItem(item).toLowerCase()).filter(Boolean));
  const index = buildVocabularySourceIndex(text);
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) {
    return index.words
      .filter(candidate => !excluded.has(candidate.item))
      .slice(0, limit)
      .map(candidate => candidate.item);
  }
  return [...index.words, ...index.phrases]
    .filter(candidate => !excluded.has(candidate.item) && candidate.item.includes(normalizedQuery))
    .sort((left, right) => {
      const leftPrefix = left.item.startsWith(normalizedQuery) ? 0 : 1;
      const rightPrefix = right.item.startsWith(normalizedQuery) ? 0 : 1;
      return leftPrefix - rightPrefix
        || right.count - left.count
        || left.first - right.first
        || left.item.length - right.item.length
        || left.item.localeCompare(right.item);
    })
    .slice(0, limit)
    .map(candidate => candidate.item);
}

export type VocabularyHighlightSegment = {
  text: string;
  /** The selected item matched by this segment, or null for plain source text. */
  item: string | null;
};

type VocabularyHighlightMatch = {
  start: number;
  end: number;
  item: string;
};

const WORD_CHARACTER_PATTERN = /[\p{L}\p{N}]/u;

function isWordCharacter(value: string | undefined): boolean {
  return value !== undefined && value !== "" && WORD_CHARACTER_PATTERN.test(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findVocabularyItemMatches(text: string, item: string): VocabularyHighlightMatch[] {
  const startsWithWord = isWordCharacter(item[0]);
  const endsWithWord = isWordCharacter(item.at(-1));
  const tokens = item.split(/\s+/).map(token => escapeRegExp(token).replace(/['’]/g, "['’]"));
  const pattern = new RegExp(tokens.join("\\s+"), "giu");
  const matches: VocabularyHighlightMatch[] = [];
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (startsWithWord && isWordCharacter(text[start - 1])) continue;
    if (endsWithWord && isWordCharacter(text[end])) continue;
    matches.push({ start, end, item });
  }
  return matches;
}

/**
 * Marks every whole-word occurrence of the selected vocabulary items in the
 * source text. Matching is case-insensitive, treats straight and curly
 * apostrophes the same, lets phrases span whitespace, and resolves overlaps in
 * favor of the earlier, longer selection.
 */
export function splitVocabularyHighlights(
  text: string | null | undefined,
  items: readonly string[],
): VocabularyHighlightSegment[] {
  if (!text) return [];
  const matches: VocabularyHighlightMatch[] = [];
  const seen = new Set<string>();
  for (const value of items) {
    const item = normalizeVocabularyItem(value);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    matches.push(...findVocabularyItemMatches(text, item));
  }
  matches.sort((left, right) => left.start - right.start || right.end - left.end);
  const resolved: VocabularyHighlightMatch[] = [];
  for (const match of matches) {
    const previous = resolved.at(-1);
    if (previous && match.start < previous.end) continue;
    resolved.push(match);
  }
  if (resolved.length === 0) return [{ text, item: null }];
  const segments: VocabularyHighlightSegment[] = [];
  let cursor = 0;
  for (const match of resolved) {
    if (match.start > cursor) segments.push({ text: text.slice(cursor, match.start), item: null });
    segments.push({ text: text.slice(match.start, match.end), item: match.item });
    cursor = match.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), item: null });
  return segments;
}

type VocabularyCaptureSource = {
  kind: Capture["kind"];
  textContent: string | null;
  contextText: string | null;
  pdfPageText?: string | null;
};

/** The English passage a capture is built around, when one is saved. */
export function captureSourceText(capture: VocabularyCaptureSource): string | null {
  const savedContext = capture.contextText?.trim() ? capture.contextText : null;
  const text = capture.kind === "text"
    ? capture.textContent
    : savedContext ?? (capture.kind === "image" ? capture.pdfPageText ?? null : null);
  const trimmed = text?.trim();
  return trimmed ? trimmed : null;
}
