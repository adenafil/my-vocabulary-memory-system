import type { Capture } from "@/types/api";

export const MAX_VOCABULARY_ITEMS = 20;
export const MAX_VOCABULARY_ITEM_LENGTH = 80;

/**
 * Function words and dialogue fillers make poor vocabulary picks: they are
 * frequent in every passage and say nothing about what is worth learning.
 */
const STOP_WORDS = new Set(`a about above after again against all am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how i i'd i'll i'm i've if in into is isn't it it's its itself just let's me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when where which while who whom why will with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves ah eh hey hi hmm oh okay ok ooh uh um yeah yep nope`.split(/\s+/));

const WORD_PATTERN = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;
const LIST_MARKER_PATTERN = /^(?:[-*•]|\d+[.)])\s+/;

function normalizeVocabularyItem(value: string): string {
  return value.trim().replace(LIST_MARKER_PATTERN, "").replace(/\s+/g, " ").trim().slice(0, MAX_VOCABULARY_ITEM_LENGTH);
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

/**
 * Suggests single words from the capture's source text. Multi-word items
 * (phrasal verbs, idioms) cannot be found reliably without guessing, so the
 * dialog asks the user to type those instead.
 */
export function suggestVocabularyItems(text: string | null | undefined, limit = 18): string[] {
  if (!text) return [];
  const counts = new Map<string, { count: number; first: number }>();
  for (const match of text.matchAll(WORD_PATTERN)) {
    const word = match[0].replaceAll("’", "'");
    const key = word.toLowerCase();
    if (key.length < 3 || STOP_WORDS.has(key)) continue;
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { count: 1, first: counts.size });
  }
  return [...counts.entries()]
    .sort(([, left], [, right]) => right.count - left.count || left.first - right.first)
    .slice(0, limit)
    .map(([word]) => word);
}

/** The English passage a capture is built around, when one is saved. */
export function captureSourceText(capture: Pick<Capture, "kind" | "textContent" | "contextText">): string | null {
  const text = capture.kind === "text" ? capture.textContent : capture.contextText;
  const trimmed = text?.trim();
  return trimmed ? trimmed : null;
}
