import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startSpeechRun, START_WATCHDOG_MS, REMOTE_START_WATCHDOG_MS, type SpeechAttempt } from "./speech-playback";

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

const localVoice: SpeechSynthesisVoice = { name: "Local US English", lang: "en-US", voiceURI: "Local US English", localService: true, default: true };
const remoteVoice: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: false };

function createSynth() {
  const synth = {
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    speaking: false,
    pending: false,
    paused: false,
  };
  return synth as typeof synth & SpeechSynthesis;
}

function enqueueUtterances(utterances: MockUtterance[], voice: SpeechSynthesisVoice | null = localVoice) {
  return (attempt: SpeechAttempt) => {
    const utterance = new MockUtterance("Read this.");
    utterance.voice = voice;
    utterances.push(utterance);
    attempt.play(utterance as unknown as SpeechSynthesisUtterance);
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("startSpeechRun", () => {
  test("speaks synchronously and clears its watchdog once playback starts", () => {
    const synth = createSynth();
    const utterances: MockUtterance[] = [];
    const onStart = vi.fn();
    const onStartTimeout = vi.fn();

    const run = startSpeechRun({
      synth,
      enqueue: attempt => {
        const utterance = new MockUtterance("Read this.");
        utterance.voice = localVoice;
        utterances.push(utterance);
        attempt.play(utterance as unknown as SpeechSynthesisUtterance, { onStart });
      },
      onStartTimeout,
    });

    expect(synth.cancel).not.toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("Read this.");

    utterances[0]!.onstart?.();
    expect(onStart).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(START_WATCHDOG_MS * 2);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(onStartTimeout).not.toHaveBeenCalled();

    run.dispose();
    utterances[0]!.onstart?.();
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  test("retries once when the first utterance never starts and ignores stale events", () => {
    const synth = createSynth();
    const utterances: MockUtterance[] = [];
    const onStart = vi.fn();
    const onStartTimeout = vi.fn();

    startSpeechRun({
      synth,
      enqueue: attempt => {
        const utterance = new MockUtterance("Read this.");
        utterance.voice = localVoice;
        utterances.push(utterance);
        attempt.play(utterance as unknown as SpeechSynthesisUtterance, { onStart });
      },
      onStartTimeout,
    });

    expect(synth.speak).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(START_WATCHDOG_MS - 1);
    expect(synth.speak).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(2);

    utterances[0]!.onstart?.();
    expect(onStart).not.toHaveBeenCalled();

    utterances[1]!.onstart?.();
    expect(onStart).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(START_WATCHDOG_MS * 2);
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(onStartTimeout).not.toHaveBeenCalled();
  });

  test("waits longer before retrying a network voice", () => {
    const synth = createSynth();
    const utterances: MockUtterance[] = [];

    startSpeechRun({
      synth,
      enqueue: enqueueUtterances(utterances, remoteVoice),
      onStartTimeout: vi.fn(),
    });

    vi.advanceTimersByTime(START_WATCHDOG_MS);
    expect(synth.speak).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(REMOTE_START_WATCHDOG_MS - START_WATCHDOG_MS - 1);
    expect(synth.speak).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(synth.speak).toHaveBeenCalledTimes(2);
  });

  test("reports a timeout only after both attempts fail to start", () => {
    const synth = createSynth();
    const utterances: MockUtterance[] = [];
    const onStart = vi.fn();
    const onStartTimeout = vi.fn();

    startSpeechRun({
      synth,
      enqueue: attempt => {
        const utterance = new MockUtterance("Read this.");
        utterance.voice = localVoice;
        utterances.push(utterance);
        attempt.play(utterance as unknown as SpeechSynthesisUtterance, { onStart });
      },
      onStartTimeout,
    });

    vi.advanceTimersByTime(START_WATCHDOG_MS);
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(onStartTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(START_WATCHDOG_MS);
    expect(onStartTimeout).toHaveBeenCalledTimes(1);
    expect(synth.cancel).toHaveBeenCalledTimes(2);

    utterances[1]!.onstart?.();
    expect(onStart).not.toHaveBeenCalled();
    vi.advanceTimersByTime(START_WATCHDOG_MS * 2);
    expect(synth.speak).toHaveBeenCalledTimes(2);
  });

  test("disposing a pending run cancels the retry and leaves the engine alone", () => {
    const synth = createSynth();
    const utterances: MockUtterance[] = [];
    const onStartTimeout = vi.fn();

    const run = startSpeechRun({
      synth,
      enqueue: enqueueUtterances(utterances),
      onStartTimeout,
    });

    run.dispose();
    vi.advanceTimersByTime(START_WATCHDOG_MS * 2);

    expect(synth.cancel).not.toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(onStartTimeout).not.toHaveBeenCalled();
  });

  test("cancels replaced audio synchronously and resumes a paused engine", () => {
    const synth = createSynth();
    synth.paused = true;
    const utterances: MockUtterance[] = [];

    startSpeechRun({
      synth,
      replace: true,
      enqueue: enqueueUtterances(utterances),
      onStartTimeout: vi.fn(),
    });

    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.resume).toHaveBeenCalled();
    expect(synth.cancel.mock.invocationCallOrder[0]!).toBeLessThan(synth.resume.mock.invocationCallOrder[0]!);
    expect(synth.resume.mock.invocationCallOrder[0]!).toBeLessThan(synth.speak.mock.invocationCallOrder[0]!);
  });
});
