import type { SpeechChunk } from "./passage-speech";
import { mapChunkRange, splitSpeechWords, wordIndexFromBoundary, type SpeechRange, type SpeechWord } from "./speech-text";

/** Where the timing model remembers each voice + speed's measured pace. */
export const SPEECH_PACE_STORAGE_KEY = "wordkeep-speech-pace";

const FALLBACK_BASE_WORD_MS = 70;
const FALLBACK_CHAR_MS = 65;
const PACE_MIN = 0.25;
const PACE_MAX = 4;
const PACE_SAMPLE_WEIGHT = 0.6;
const MAX_STORED_PACES = 48;
/** Long utterances can fire several boundaries a second; persist at most this often. */
const PACE_PERSIST_INTERVAL_MS = 1_000;

type PaceStore = Record<string, number>;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function voiceStorageKey(voice: SpeechSynthesisVoice | null): string {
  if (!voice) return "default";
  return `${voice.voiceURI || voice.name}|${voice.lang}`;
}

export function speechPaceKey(voice: SpeechSynthesisVoice | null, rate: number): string {
  return `${voiceStorageKey(voice)}@${Number.isFinite(rate) ? rate : 1}`;
}

function readPaceStore(): PaceStore {
  try {
    const raw = window.localStorage.getItem(SPEECH_PACE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: PaceStore = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) store[key] = clamp(value, PACE_MIN, PACE_MAX);
    }
    return store;
  } catch {
    return {};
  }
}

function writePaceStore(store: PaceStore): void {
  try {
    const keys = Object.keys(store);
    // Keep the learned pace table small so local storage never grows forever.
    for (const stale of keys.slice(0, Math.max(0, keys.length - MAX_STORED_PACES))) delete store[stale];
    window.localStorage.setItem(SPEECH_PACE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Blocked storage means the pace is learned for this playback only.
  }
}

/** The learned duration multiplier for a voice at a reading speed. 1 is the model default. */
export function getSpeechPace(voice: SpeechSynthesisVoice | null, rate: number): number {
  const stored = readPaceStore()[speechPaceKey(voice, rate)];
  return stored === undefined ? 1 : clamp(stored, PACE_MIN, PACE_MAX);
}

/**
 * Recalibrates a pace from an observed segment duration. `predictedMs` was
 * computed with `current` already applied, so scaling the current pace by the
 * observed ratio estimates the voice's true pace; returning it lets engines
 * that speak faster than the nominal model converge after one or two samples.
 */
export function recalibrateSpeechPace(current: number, predictedMs: number, actualMs: number): number {
  if (!Number.isFinite(predictedMs) || !Number.isFinite(actualMs) || predictedMs < 80 || actualMs < 20) return current;
  const observedPace = clamp(current * (actualMs / predictedMs), PACE_MIN, PACE_MAX);
  return clamp(current + (observedPace - current) * PACE_SAMPLE_WEIGHT, PACE_MIN, PACE_MAX);
}

function persistSpeechPace(voice: SpeechSynthesisVoice | null, rate: number, pace: number): void {
  const store = readPaceStore();
  store[speechPaceKey(voice, rate)] = Math.round(pace * 10_000) / 10_000;
  writePaceStore(store);
}

/** Updates and persists the learned pace in one step. */
export function learnSpeechPace(
  voice: SpeechSynthesisVoice | null,
  rate: number,
  predictedMs: number,
  actualMs: number,
): number {
  const current = getSpeechPace(voice, rate);
  const next = recalibrateSpeechPace(current, predictedMs, actualMs);
  if (next !== current) persistSpeechPace(voice, rate, next);
  return next;
}

/** Estimated time to speak one word, honoring punctuation pauses and learned pace. */
export function estimateWordDurationMs(word: string, rate: number, pace = 1): number {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, "");
  const pause = /[.!?…]["'”’)\]]*$/.test(word) ? 220 : /[,;:—–]["'”’)\]]*$/.test(word) ? 100 : 0;
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const duration = ((FALLBACK_BASE_WORD_MS + Math.max(letters.length, 1) * FALLBACK_CHAR_MS + pause) / safeRate) * pace;
  return Math.max(35, duration);
}

type Timeline = {
  starts: number[];
  totalMs: number;
};

function buildTimeline(words: readonly SpeechWord[], rate: number, pace: number): Timeline {
  const starts: number[] = [];
  let cursor = 0;
  for (const word of words) {
    starts.push(cursor);
    cursor += estimateWordDurationMs(word.text, rate, pace);
  }
  return { starts, totalMs: cursor };
}

export type SpeechTrackerOptions = {
  voice: SpeechSynthesisVoice | null;
  rate: number;
  onRange: (range: SpeechRange | null) => void;
};

export type SpeechTracker = {
  /** Call from the utterance's `onstart` event. Highlights the first word and starts the watchdog. */
  start: () => void;
  /** Call from word boundary events. Boundaries stay primary and re-arm the watchdog. */
  boundary: (charIndex: number) => void;
  /** Call from `onend` to learn the utterance's actual pace and stop timers. */
  end: () => void;
  pause: () => void;
  resume: () => void;
  /** Clears timers without using the partial utterance as a pace sample (cancel/stop/error). */
  stop: () => void;
};

/**
 * Tracks one spoken chunk. Boundary events jump the highlight and refresh the
 * watchdog; between sparse boundaries, an elapsed-time timeline advances the
 * highlight. The timeline is anchored to `performance.now()` and scheduled
 * against absolute word start times, so timers never accumulate drift.
 */
export function createSpeechTracker(chunk: SpeechChunk, options: SpeechTrackerOptions): SpeechTracker {
  const words = splitSpeechWords(chunk.text);
  const rate = options.rate;
  const voice = options.voice;
  let pace = getSpeechPace(voice, rate);
  let persistedPace = pace;
  let lastPersistedAt = Number.NEGATIVE_INFINITY;
  let timeline = buildTimeline(words, rate, pace);

  let phase: "idle" | "running" | "paused" | "stopped" = "idle";
  let utteranceStartedAt = 0;
  let pausedTotalMs = 0;
  let pauseStartedAt: number | null = null;
  /** Wall-clock time corresponding to timeline offset 0. */
  let originTime = 0;
  let currentIndex = -1;
  let lastAnchorIndex = 0;
  let lastAnchorSpeechMs = 0;
  let timer: number | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const speechElapsed = (now: number) => Math.max(0, now - utteranceStartedAt - pausedTotalMs);

  const emit = (index: number) => {
    const word = words[index];
    if (!word) return;
    currentIndex = index;
    const range = mapChunkRange(chunk, word.start, word.end);
    if (range) options.onRange(range);
  };

  const savePace = (now: number, force = false) => {
    if (pace === persistedPace) return;
    if (!force && now - lastPersistedAt < PACE_PERSIST_INTERVAL_MS) return;
    persistSpeechPace(voice, rate, pace);
    persistedPace = pace;
    lastPersistedAt = now;
  };

  const scheduleNext = () => {
    clearTimer();
    if (phase !== "running") return;
    const nextIndex = currentIndex + 1;
    if (nextIndex >= words.length) return;
    const target = originTime + timeline.starts[nextIndex]!;
    const delay = target - performance.now();
    timer = window.setTimeout(tick, Math.max(1, delay));
  };

  const tick = () => {
    timer = null;
    if (phase !== "running") return;
    const now = performance.now();
    const elapsed = now - originTime;
    let target = currentIndex;
    while (target + 1 < words.length && timeline.starts[target + 1]! <= elapsed + 0.5) target += 1;
    if (target > currentIndex) emit(target);
    const nextIndex = currentIndex + 1;
    if (nextIndex >= words.length) return;
    const delay = originTime + timeline.starts[nextIndex]! - performance.now();
    timer = window.setTimeout(tick, Math.max(1, delay));
  };

  const start = () => {
    if (phase !== "idle" || words.length === 0) return;
    phase = "running";
    const now = performance.now();
    utteranceStartedAt = now;
    originTime = now;
    pausedTotalMs = 0;
    pauseStartedAt = null;
    lastAnchorIndex = 0;
    lastAnchorSpeechMs = 0;
    emit(0);
    scheduleNext();
  };

  const boundary = (charIndex: number) => {
    if (phase !== "running") return;
    const index = wordIndexFromBoundary(chunk.text, words, charIndex);
    if (index < 0) return;
    const now = performance.now();
    const actualSpeechMs = speechElapsed(now);
    if (index > lastAnchorIndex) {
      let predictedSegmentMs = 0;
      for (let cursor = lastAnchorIndex; cursor < index; cursor += 1) {
        const word = words[cursor];
        if (word) predictedSegmentMs += estimateWordDurationMs(word.text, rate, pace);
      }
      const actualSegmentMs = actualSpeechMs - lastAnchorSpeechMs;
      const nextPace = recalibrateSpeechPace(pace, predictedSegmentMs, actualSegmentMs);
      if (nextPace !== pace) {
        pace = nextPace;
        timeline = buildTimeline(words, rate, pace);
        savePace(now);
      }
      lastAnchorIndex = index;
      lastAnchorSpeechMs = actualSpeechMs;
    }
    // Re-anchor the timeline at the word the engine just reported, then keep
    // the watchdog running for the following words even if boundaries stop.
    originTime = now - timeline.starts[index]!;
    emit(index);
    scheduleNext();
  };

  const end = () => {
    if (phase === "stopped") return;
    clearTimer();
    if (phase === "running" || phase === "paused") {
      const now = performance.now();
      const actualElapsed = speechElapsed(now) - (pauseStartedAt !== null ? Math.max(0, now - pauseStartedAt) : 0);
      const predictedTotal = buildTimeline(words, rate, pace).totalMs;
      const nextPace = recalibrateSpeechPace(pace, predictedTotal, actualElapsed);
      if (nextPace !== pace) {
        pace = nextPace;
        timeline = buildTimeline(words, rate, pace);
      }
      savePace(now, true);
    }
    phase = "stopped";
  };

  const pause = () => {
    if (phase !== "running") return;
    clearTimer();
    phase = "paused";
    pauseStartedAt = performance.now();
  };

  const resume = () => {
    if (phase !== "paused" || pauseStartedAt === null) return;
    const now = performance.now();
    const pausedMs = Math.max(0, now - pauseStartedAt);
    pausedTotalMs += pausedMs;
    // Shift the timeline origin forward by the paused duration so the current
    // word continues where it stopped and the next word waits its remainder.
    originTime += pausedMs;
    pauseStartedAt = null;
    phase = "running";
    scheduleNext();
  };

  const stop = () => {
    clearTimer();
    phase = "stopped";
    // Keep a pace already measured from completed boundary segments, but never
    // treat the cut-off utterance as a full-duration sample.
    savePace(performance.now(), true);
  };

  return { start, boundary, end, pause, resume, stop };
}
