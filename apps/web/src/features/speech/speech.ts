/** Voice names that read US English best, in order of preference. */
const PREFERRED_EN_US_VOICE_NAMES = [
  "Google US English",
  "Samantha",
  "Microsoft Aria",
  "Microsoft Zira",
  "Microsoft David",
  "Alex",
];

/** SpeechSynthesis is missing on a few embedded browsers; feature-detect before offering it. */
export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && Boolean(window.speechSynthesis);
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

/**
 * Picks the best voice for a US English pronunciation without a picker:
 * prefer an en-US voice, ranking known names first, then local and default
 * voices. If none are available, use any English voice. Never select a
 * non-English voice, so a device set to Indonesian still reads English terms
 * in English.
 */
export function pickEnglishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const english = voices.filter(isEnglishVoice);
  if (english.length === 0) return null;
  const exactUS = english.filter(voice => normalizeLang(voice.lang) === "en-us");
  const pool = exactUS.length > 0 ? exactUS : english;
  return [...pool].sort(compareVoices)[0] ?? null;
}
