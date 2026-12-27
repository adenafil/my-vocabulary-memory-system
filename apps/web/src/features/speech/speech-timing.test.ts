import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { plainSpeechChunk } from "./passage-speech";
import { SPEECH_PACE_STORAGE_KEY, createSpeechTracker, estimateWordDurationMs, getSpeechPace, speechPaceKey } from "./speech-timing";
import type { SpeechRange } from "./speech-text";

const voice: SpeechSynthesisVoice = {
  name: "Google US English",
  lang: "en-US",
  voiceURI: "Google US English",
  localService: false,
  default: true,
};
const otherVoice: SpeechSynthesisVoice = {
  name: "Daniel",
  lang: "en-GB",
  voiceURI: "Daniel",
  localService: true,
  default: false,
};

function collectRanges() {
  const ranges: Array<SpeechRange | null> = [];
  return {
    ranges,
    last: () => ranges.at(-1) ?? null,
    onRange: (range: SpeechRange | null) => {
      ranges.push(range);
    },
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("speech timing tracker", () => {
  test("follows the estimated timeline when boundaries never arrive", () => {
    vi.useFakeTimers();
    const text = "One two three.";
    const { last, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk(text), { voice, rate: 1, onRange });

    tracker.start();
    expect(last()).toEqual({ start: 0, end: 3 });

    const first = estimateWordDurationMs("One", 1, 1);
    const second = estimateWordDurationMs("two", 1, 1);
    vi.advanceTimersByTime(first - 1);
    expect(last()).toEqual({ start: 0, end: 3 });
    vi.advanceTimersByTime(1);
    expect(last()).toEqual({ start: 4, end: 7 });
    vi.advanceTimersByTime(second - 1);
    expect(last()).toEqual({ start: 4, end: 7 });
    vi.advanceTimersByTime(1);
    expect(last()).toEqual({ start: 8, end: 14 });

    tracker.stop();
  });

  test("schedules against absolute word times so a late timer does not drift", () => {
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    type FakeTimer = { id: number; at: number; run: () => void };
    const timers: FakeTimer[] = [];
    let nextId = 1;
    vi.spyOn(window, "setTimeout").mockImplementation(((handler: TimerHandler, delay?: number) => {
      if (typeof handler !== "function") throw new Error("Expected a function timer");
      const id = nextId++;
      timers.push({ id, at: now + Math.max(0, delay ?? 0), run: handler as () => void });
      return id;
    }) as typeof window.setTimeout);
    vi.spyOn(window, "clearTimeout").mockImplementation(((id?: number) => {
      const index = timers.findIndex(timer => timer.id === id);
      if (index !== -1) timers.splice(index, 1);
    }) as typeof window.clearTimeout);

    const { last, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk("One two three four"), { voice, rate: 1, onRange });
    tracker.start();

    const firstDuration = estimateWordDurationMs("One", 1, 1);
    const secondDuration = estimateWordDurationMs("two", 1, 1);
    const firstTimer = timers.shift()!;
    expect(firstTimer.at).toBe(1_000 + firstDuration);

    // The browser delivers this timer 150ms late. The next word must still be
    // scheduled against the original timeline, not 150ms after the late wakeup.
    now = firstTimer.at + 150;
    firstTimer.run();
    expect(last()).toEqual({ start: 4, end: 7 });
    expect(timers[0]?.at).toBe(1_000 + firstDuration + secondDuration);

    tracker.stop();
  });

  test("treats boundary events as primary and keeps the watchdog running after a sparse boundary", () => {
    vi.useFakeTimers();
    const text = "One two three four";
    const { last, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk(text), { voice, rate: 1, onRange });

    tracker.start();
    tracker.boundary(text.indexOf("three"));
    expect(last()).toEqual({ start: 8, end: 13 });

    // No more boundary events arrive, yet the fallback still reaches the last word.
    vi.advanceTimersByTime(10_000);
    expect(last()).toEqual({ start: 14, end: 18 });

    tracker.stop();
  });

  test("recalibrates from a fast voice's boundary timing and persists it per voice and rate", () => {
    vi.useFakeTimers();
    const { last, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk("One two three four"), { voice, rate: 1, onRange });
    tracker.start();

    // The first word is announced after 80ms instead of the predicted 265ms.
    vi.advanceTimersByTime(80);
    tracker.boundary(4);
    expect(last()).toEqual({ start: 4, end: 7 });

    const learned = getSpeechPace(voice, 1);
    expect(learned).toBeLessThan(1);
    expect(learned).toBeGreaterThan(0.4);
    expect(getSpeechPace(otherVoice, 1)).toBe(1);
    expect(getSpeechPace(voice, 1.25)).toBe(1);

    const stored = JSON.parse(window.localStorage.getItem(SPEECH_PACE_STORAGE_KEY) ?? "{}") as Record<string, number>;
    expect(stored[speechPaceKey(voice, 1)]).toBeCloseTo(learned, 4);

    tracker.stop();
  });

  test("starts later playback aligned to the learned pace", () => {
    vi.useFakeTimers();
    const text = "One two three four five six";
    const fast = createSpeechTracker(plainSpeechChunk(text), { voice, rate: 1, onRange: () => {} });
    fast.start();
    let predicted = 0;
    for (const word of text.split(" ")) predicted += estimateWordDurationMs(word, 1, 1);
    vi.advanceTimersByTime(Math.round(predicted * 0.5));
    fast.end();

    const learned = getSpeechPace(voice, 1);
    expect(learned).toBeLessThan(1);

    const { last, onRange } = collectRanges();
    const next = createSpeechTracker(plainSpeechChunk("One two three four"), { voice, rate: 1, onRange });
    next.start();
    const firstFastWord = estimateWordDurationMs("One", 1, learned);
    vi.advanceTimersByTime(firstFastWord - 1);
    expect(last()).toEqual({ start: 0, end: 3 });
    vi.advanceTimersByTime(1);
    expect(last()).toEqual({ start: 4, end: 7 });

    next.stop();
  });

  test("pauses and resumes without advancing or counting paused time", () => {
    vi.useFakeTimers();
    const { last, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk("One two three."), { voice, rate: 1, onRange });
    tracker.start();
    const firstDuration = estimateWordDurationMs("One", 1, 1);
    vi.advanceTimersByTime(100);

    tracker.pause();
    vi.advanceTimersByTime(5_000);
    expect(last()).toEqual({ start: 0, end: 3 });

    tracker.resume();
    vi.advanceTimersByTime(firstDuration - 100 - 1);
    expect(last()).toEqual({ start: 0, end: 3 });
    vi.advanceTimersByTime(1);
    expect(last()).toEqual({ start: 4, end: 7 });

    tracker.stop();
  });

  test("ignores unreadable or out-of-range saved paces and clears timers on stop", () => {
    window.localStorage.setItem(SPEECH_PACE_STORAGE_KEY, "not json");
    expect(getSpeechPace(voice, 1)).toBe(1);

    window.localStorage.setItem(SPEECH_PACE_STORAGE_KEY, JSON.stringify({ [speechPaceKey(voice, 1)]: 0.01, [speechPaceKey(otherVoice, 1)]: 9 }));
    expect(getSpeechPace(voice, 1)).toBe(0.25);
    expect(getSpeechPace(otherVoice, 1)).toBe(4);

    vi.useFakeTimers();
    const { ranges, onRange } = collectRanges();
    const tracker = createSpeechTracker(plainSpeechChunk("One two three."), { voice, rate: 1, onRange });
    tracker.start();
    tracker.stop();
    const before = ranges.length;
    vi.advanceTimersByTime(10_000);
    expect(ranges).toHaveLength(before);
  });

  test("does not learn a pace when playback was cancelled", () => {
    vi.useFakeTimers();
    const tracker = createSpeechTracker(plainSpeechChunk("One two three four"), { voice, rate: 1, onRange: () => {} });
    tracker.start();
    vi.advanceTimersByTime(100);
    tracker.stop();
    tracker.end();
    expect(getSpeechPace(voice, 1)).toBe(1);
  });
});
