/** Average adult reading speed, used for the printed "min read" cue. */
export const DEFAULT_READING_WORDS_PER_MINUTE = 220;

/** Speech is slower than silent reading, so listen durations keep their own pace. */
export const DEFAULT_SPEECH_WORDS_PER_MINUTE = 150;

/**
 * A small, honest estimate: words divided by the requested pace, never zero.
 * Empty text returns 0 so callers can omit the cue entirely instead of
 * printing a misleading "1 min read".
 */
export function estimateReadingMinutes(text: string, wordsPerMinute = DEFAULT_READING_WORDS_PER_MINUTE) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  return Math.max(1, Math.round(words / wordsPerMinute));
}
