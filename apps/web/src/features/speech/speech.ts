/** Voice names that read US English best, in order of preference. */
const PREFERRED_EN_US_VOICE_NAMES = [
  "Google US English",
  "Samantha",
  "Microsoft Aria",
  "Microsoft Zira",
  "Microsoft David",
  "Alex",
];

/** Where the pronunciation picker remembers the voice the reader chose. */
export const SPEECH_VOICE_STORAGE_KEY = "wordkeep-speech-voice";

/** Reading speeds offered while a text capture is read aloud. */
export const READ_ALOUD_RATES = [0.75, 1, 1.25, 1.5] as const;
export type ReadAloudRate = (typeof READ_ALOUD_RATES)[number];
export const DEFAULT_READ_ALOUD_RATE: ReadAloudRate = 1;

/** Where the read-aloud control remembers its speed. */
export const READ_ALOUD_RATE_STORAGE_KEY = "wordkeep-read-aloud-rate";

/** SpeechSynthesis is missing on a few embedded browsers; feature-detect before offering it. */
export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && Boolean(window.speechSynthesis);
}

/** Clears the paused flag after a cancel; cancel() alone leaves the engine paused. */
export function resumeSpeechIfPaused(synth: SpeechSynthesis): void {
  if (synth.paused) synth.resume?.();
}

/** Stops the current queue and leaves the engine ready for the next utterance. */
export function cancelSpeech(synth: SpeechSynthesis): void {
  synth.cancel?.();
  // Spec: cancel() does not clear the paused state. Resuming after the queue is
  // empty clears it so the next play isn't silently swallowed.
  resumeSpeechIfPaused(synth);
}

/** Reads the voice saved by the pronunciation picker; null means automatic selection. */
export function getStoredVoiceURI(): string | null {
  try {
    const stored = window.localStorage.getItem(SPEECH_VOICE_STORAGE_KEY);
    return stored?.trim() ? stored : null;
  } catch {
    // Blocked storage (private mode, embedded webviews) simply means automatic.
    return null;
  }
}

/** Remembers the picker's choice; null restores automatic selection. */
export function setStoredVoiceURI(voiceURI: string | null): void {
  try {
    if (voiceURI) window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, voiceURI);
    else window.localStorage.removeItem(SPEECH_VOICE_STORAGE_KEY);
  } catch {
    // The preference just won't survive a reload when storage is blocked.
  }
}

/** Reads the saved read-aloud speed, falling back to normal speed for unknown values. */
export function getStoredReadAloudRate(): ReadAloudRate {
  try {
    const stored = Number(window.localStorage.getItem(READ_ALOUD_RATE_STORAGE_KEY));
    return READ_ALOUD_RATES.find(rate => rate === stored) ?? DEFAULT_READ_ALOUD_RATE;
  } catch {
    return DEFAULT_READ_ALOUD_RATE;
  }
}

/** Remembers the read-aloud speed for the next passage. */
export function setStoredReadAloudRate(rate: ReadAloudRate): void {
  try {
    window.localStorage.setItem(READ_ALOUD_RATE_STORAGE_KEY, String(rate));
  } catch {
    // The preference just won't survive a reload when storage is blocked.
  }
}

function normalizeLang(lang: string): string {
  return lang.trim().toLowerCase().replace("_", "-");
}

function isEnglishVoice(voice: SpeechSynthesisVoice): boolean {
  const lang = normalizeLang(voice.lang);
  return lang === "en" || lang.startsWith("en-");
}

function preferredNameRank(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  const index = PREFERRED_EN_US_VOICE_NAMES.findIndex(preferred => name.includes(preferred.toLowerCase()));
  return index === -1 ? PREFERRED_EN_US_VOICE_NAMES.length : index;
}

function compareVoices(a: SpeechSynthesisVoice, b: SpeechSynthesisVoice): number {
  const rankDiff = preferredNameRank(a) - preferredNameRank(b);
  if (rankDiff !== 0) return rankDiff;
  if (a.localService !== b.localService) return a.localService ? -1 : 1;
  if (a.default !== b.default) return a.default ? -1 : 1;
  return a.name.localeCompare(b.name);
}

/** English voices the device offers, best-known first — the choices shown in the picker. */
export function listEnglishVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices].filter(isEnglishVoice).sort(compareVoices);
}

/**
 * Picks the voice for a pronunciation: the preference saved by the picker when
 * it is still installed, otherwise the best automatic choice. Automatic
 * prefers an en-US voice, ranking known names first, then local and default
 * voices. If none are available, use any English voice. Never select a
 * non-English voice, so a device set to Indonesian still reads English terms
 * in English.
 */
export function pickEnglishVoice(voices: SpeechSynthesisVoice[], preferredURI: string | null = null): SpeechSynthesisVoice | null {
  if (preferredURI) {
    const preferred = voices.find(voice => voice.voiceURI === preferredURI && isEnglishVoice(voice));
    if (preferred) return preferred;
  }
  const english = voices.filter(isEnglishVoice);
  if (english.length === 0) return null;
  const exactUS = english.filter(voice => normalizeLang(voice.lang) === "en-us");
  const pool = exactUS.length > 0 ? exactUS : english;
  return pool.toSorted(compareVoices)[0] ?? null;
}
