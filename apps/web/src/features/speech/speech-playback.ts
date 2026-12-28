import { cancelSpeech, resumeSpeechIfPaused } from "./speech";

/** Error codes the browser reports for our own cancel() calls — not real failures. */
const SILENT_ERROR_CODES = new Set(["canceled", "cancelled", "interrupted"]);

/** A local voice should start quickly; a network voice needs longer to fetch audio. */
export const START_WATCHDOG_MS = 1_500;
export const REMOTE_START_WATCHDOG_MS = 4_000;

export function isSilentSpeechError(error: string): boolean {
  return SILENT_ERROR_CODES.has(error);
}

export type SpeechAttemptHandlers = {
  onStart?: () => void;
  onEnd?: () => void;
  onBoundary?: (event: SpeechSynthesisEvent) => void;
  onError?: (event: SpeechSynthesisErrorEvent) => void;
};

/** One attempt at a run. Every retry gets fresh utterances and its own attempt object. */
export type SpeechAttempt = {
  play(utterance: SpeechSynthesisUtterance, handlers?: SpeechAttemptHandlers): void;
};

export type SpeechRun = {
  /** Ignore all further events from this run and clear its watchdog; does not touch the engine. */
  dispose(): void;
};

export type StartSpeechRunOptions = {
  synth: SpeechSynthesis;
  /** Builds and queues the run's utterances synchronously. May be called again for one retry. */
  enqueue: (attempt: SpeechAttempt) => void;
  /** Called when neither the first attempt nor its retry ever started. */
  onStartTimeout: () => void;
  /**
   * True when this run replaces audio this control does not see in the
   * engine's flags yet (for example a queued utterance another control just
   * handed over). Cancels that queue inside the same tap.
   */
  replace?: boolean;
};

/**
 * Starts a speech run synchronously inside the caller's gesture, then watches
 * for the engine silently dropping the first utterance. Some mobile engines
 * drop a speak() issued right after cancel(); one automatic retry recovers
 * without making the reader tap twice. Stale events from earlier attempts and
 * from a replaced run are ignored.
 */
export function startSpeechRun({ synth, enqueue, onStartTimeout, replace = false }: StartSpeechRunOptions): SpeechRun {
  let disposed = false;
  let attemptNumber = 0;
  let attemptActive = false;
  let watchdog: number | null = null;
  let firstVoiceIsRemote = false;
  let firstUtteranceSeen = false;

  const clearWatchdog = () => {
    if (watchdog === null) return;
    window.clearTimeout(watchdog);
    watchdog = null;
  };

  const startAttempt = (isRetry: boolean) => {
    if (disposed) return;
    attemptNumber += 1;
    const currentAttempt = attemptNumber;
    const wasActive = Boolean(synth.speaking || synth.pending);
    // Cancel and rebuild in the same tap so the first attempt stays inside the
    // user gesture. A dropped replacement is caught by the watchdog below.
    if (isRetry || replace || wasActive) cancelSpeech(synth);
    resumeSpeechIfPaused(synth);
    attemptActive = true;
    let startedInAttempt = false;

    const attempt: SpeechAttempt = {
      play(utterance, handlers) {
        if (disposed || !attemptActive || currentAttempt !== attemptNumber) return;
        if (!firstUtteranceSeen) {
          firstUtteranceSeen = true;
          firstVoiceIsRemote = Boolean(utterance.voice && !utterance.voice.localService);
        }
        utterance.onstart = () => {
          if (disposed || !attemptActive || currentAttempt !== attemptNumber) return;
          if (!startedInAttempt) {
            startedInAttempt = true;
            clearWatchdog();
          }
          handlers?.onStart?.();
        };
        utterance.onend = () => {
          if (disposed || !attemptActive || currentAttempt !== attemptNumber) return;
          clearWatchdog();
          handlers?.onEnd?.();
        };
        utterance.onboundary = event => {
          if (disposed || !attemptActive || currentAttempt !== attemptNumber) return;
          handlers?.onBoundary?.(event);
        };
        utterance.onerror = event => {
          if (disposed || !attemptActive || currentAttempt !== attemptNumber) return;
          clearWatchdog();
          attemptActive = false;
          handlers?.onError?.(event);
        };
        synth.speak(utterance);
      },
    };

    enqueue(attempt);
    if (disposed || !attemptActive || startedInAttempt) return;

    const delay = firstVoiceIsRemote ? REMOTE_START_WATCHDOG_MS : START_WATCHDOG_MS;
    watchdog = window.setTimeout(() => {
      watchdog = null;
      if (disposed || !attemptActive) return;
      if (attemptNumber < 2) {
        attemptActive = false;
        startAttempt(true);
        return;
      }
      disposed = true;
      attemptActive = false;
      cancelSpeech(synth);
      onStartTimeout();
    }, delay);
  };

  startAttempt(false);

  return {
    dispose() {
      disposed = true;
      attemptActive = false;
      clearWatchdog();
    },
  };
}
