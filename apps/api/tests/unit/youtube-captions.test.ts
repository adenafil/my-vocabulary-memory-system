import { describe, expect, test } from "bun:test";
import { MAX_SUBTITLE_CUES } from "../../src/modules/subtitle-imports/subtitle-parser";
import {
  cleanYouTubeCaptions,
  collectEnglishCaptionTracks,
  isEnglishCaptionLanguage,
  MAX_YOUTUBE_CUES,
  orderEnglishCaptionTracks,
  pickEnglishCaptionTrack,
  type YouTubeCaptionTrack,
} from "../../src/modules/video-imports/youtube-captions";

function timestamp(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const millis = milliseconds % 1_000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

function srt(cues: Array<{ startMs: number; endMs: number; text: string }>): string {
  return cues.map((cue, index) =>
    `${index + 1}\n${timestamp(cue.startMs)} --> ${timestamp(cue.endMs)}\n${cue.text}`
  ).join("\n\n") + "\n";
}

function track(
  language: string,
  origin: "manual" | "auto",
  name: string | null = null,
): YouTubeCaptionTrack {
  return { language, name, origin, formats: ["srt"] };
}

describe("isEnglishCaptionLanguage", () => {
  test("accepts English language keys and regional variants", () => {
    for (const language of ["en", "EN", "en-US", "en_us", "en-GB", "en-orig"]) {
      expect(isEnglishCaptionLanguage(language)).toBeTrue();
    }
  });

  test("rejects translations and other languages", () => {
    for (const language of ["", "english", "fr", "en-en-US", "id-en-US", "en-US-x", "eng"]) {
      expect(isEnglishCaptionLanguage(language)).toBeFalse();
    }
  });
});

describe("collectEnglishCaptionTracks", () => {
  test("keeps only English tracks, lists manual first, and deduplicates formats", () => {
    const tracks = collectEnglishCaptionTracks(
      {
        fr: [{ ext: "srt" }],
        "en-GB": [{ ext: "VTT" }, { ext: "vtt" }],
        en: [{ ext: "srt", name: "English" }, { ext: "vtt" }],
      },
      {
        en: [{ ext: "vtt", name: "English (auto-generated)" }],
        "en-en-US": [{ ext: "vtt" }],
        de: [{ ext: "srt" }],
      },
    );

    expect(tracks.map((item) => `${item.origin}:${item.language}`)).toEqual([
      "manual:en",
      "manual:en-GB",
      "auto:en",
    ]);
    expect(tracks[0]).toMatchObject({ name: "English", formats: ["srt", "vtt"] });
    expect(tracks[1]?.formats).toEqual(["vtt"]);
  });

  test("ignores empty or missing caption maps", () => {
    expect(collectEnglishCaptionTracks(null, undefined)).toEqual([]);
    expect(collectEnglishCaptionTracks({}, {})).toEqual([]);
    expect(collectEnglishCaptionTracks({ en: [] }, null)).toEqual([]);
  });
});

describe("pickEnglishCaptionTrack", () => {
  const manual = track("en", "manual", "English");
  const auto = track("en", "auto", "English (auto-generated)");
  const translated = track("en", "auto", "English (translated)");
  const original = track("en-orig", "auto", "English (original)");
  const tracks = [manual, auto];

  test("prefers creator captions unless another choice is explicit", () => {
    expect(pickEnglishCaptionTrack(tracks)).toBe(manual);
    expect(pickEnglishCaptionTrack(tracks, { origin: "auto" })).toBe(auto);
    expect(pickEnglishCaptionTrack(tracks, { language: "en" })).toBe(manual);
    expect(pickEnglishCaptionTrack(tracks, { language: "EN", origin: "auto" })).toBe(auto);
  });

  test("prefers the original auto track over translated English variants", () => {
    expect(pickEnglishCaptionTrack([translated, original], { origin: "auto" })).toBe(original);
    expect(pickEnglishCaptionTrack([translated, original])).toBe(original);
    // An explicit choice is still honoured, even when it is a translation.
    expect(pickEnglishCaptionTrack([translated, original], {
      origin: "auto",
      language: "en",
    })).toBe(translated);
  });

  test("falls back to auto captions when that is all a video has", () => {
    expect(pickEnglishCaptionTrack([auto])).toBe(auto);
  });

  test("returns null rather than silently switching origin or language", () => {
    expect(pickEnglishCaptionTrack(tracks, { language: "en-GB" })).toBeNull();
    expect(pickEnglishCaptionTrack(tracks, { language: "en-GB", origin: "manual" })).toBeNull();
    expect(pickEnglishCaptionTrack([manual], { origin: "auto" })).toBeNull();
    expect(pickEnglishCaptionTrack([])).toBeNull();
  });
});

describe("orderEnglishCaptionTracks", () => {
  const manual = track("en", "manual", "English");
  const translated = track("en", "auto", "English (translated)");
  const original = track("en-orig", "auto", "English (original)");

  test("tries the preferred track first, then the original auto track", () => {
    expect(orderEnglishCaptionTracks([translated, original], {
      origin: "auto",
      language: "en",
    }).map((item) => item.language)).toEqual(["en", "en-orig"]);
  });

  test("never switches origin while retrying", () => {
    expect(orderEnglishCaptionTracks([manual, translated, original], {
      origin: "auto",
      language: "en",
    }).map((item) => `${item.origin}:${item.language}`)).toEqual(["auto:en", "auto:en-orig"]);
  });

  test("returns no candidates when the requested track does not exist", () => {
    expect(orderEnglishCaptionTracks([manual], { origin: "auto" })).toEqual([]);
  });
});

describe("cleanYouTubeCaptions", () => {
  test("skips sound-only cues without dropping cues that contain words", () => {
    const cleaned = cleanYouTubeCaptions(srt([
      { startMs: 1_000, endMs: 2_000, text: "[Music]" },
      { startMs: 2_000, endMs: 3_000, text: "♪ ♪" },
      { startMs: 3_000, endMs: 4_000, text: "(laughs)" },
      { startMs: 4_000, endMs: 5_000, text: "-- --" },
      { startMs: 5_000, endMs: 6_000, text: "[Music] Hello" },
      { startMs: 6_000, endMs: 7_000, text: "Real line" },
    ]), "auto");

    expect(cleaned.soundCueCount).toBe(4);
    expect(cleaned.cues.map((cue) => cue.text)).toEqual(["[Music] Hello", "Real line"]);
    expect(cleaned.cues.map((cue) => cue.position)).toEqual([0, 1]);
  });

  test("removes exact and rolling repeats only for auto captions", () => {
    const content = srt([
      { startMs: 1_000, endMs: 2_000, text: "I went to the store" },
      { startMs: 2_000, endMs: 3_000, text: "to the store yesterday" },
      { startMs: 3_000, endMs: 4_000, text: "yesterday" },
      { startMs: 4_000, endMs: 5_000, text: "I saw him" },
      { startMs: 5_000, endMs: 6_000, text: "him again" },
      { startMs: 6_000, endMs: 7_000, text: "going to the park" },
      { startMs: 7_000, endMs: 8_000, text: "the park tomorrow" },
    ]);

    const auto = cleanYouTubeCaptions(content, "auto");
    expect(auto.cues.map((cue) => cue.text)).toEqual([
      "I went to the store",
      "yesterday",
      "I saw him",
      "him again",
      "going to the park",
      "tomorrow",
    ]);
    expect(auto.duplicateCueCount).toBe(3);

    const manual = cleanYouTubeCaptions(content, "manual");
    expect(manual.cues.map((cue) => cue.text)).toEqual([
      "I went to the store",
      "to the store yesterday",
      "yesterday",
      "I saw him",
      "him again",
      "going to the park",
      "the park tomorrow",
    ]);
    expect(manual.duplicateCueCount).toBe(0);
  });

  test("keeps a single shared word as ordinary language", () => {
    const cleaned = cleanYouTubeCaptions(srt([
      { startMs: 1_000, endMs: 2_000, text: "Pass me the salt" },
      { startMs: 2_000, endMs: 3_000, text: "the pepper too" },
    ]), "auto");

    expect(cleaned.cues.map((cue) => cue.text)).toEqual(["Pass me the salt", "the pepper too"]);
    expect(cleaned.duplicateCueCount).toBe(0);
  });

  test("normalizes markup and drops zero-length or empty cues", () => {
    const cleaned = cleanYouTubeCaptions(srt([
      { startMs: 1_000, endMs: 2_000, text: "<i>Hello</i> &amp; welcome" },
      { startMs: 3_000, endMs: 3_000, text: "No duration" },
      { startMs: 4_000, endMs: 5_000, text: "   " },
      { startMs: 5_000, endMs: 6_000, text: "Second" },
    ]), "manual");

    expect(cleaned.cues).toEqual([
      { position: 0, startMs: 1_000, endMs: 2_000, text: "Hello & welcome" },
      { position: 1, startMs: 5_000, endMs: 6_000, text: "Second" },
    ]);
  });

  test("accepts more cues than an uploaded SRT for long podcasts", () => {
    expect(MAX_YOUTUBE_CUES).toBeGreaterThan(MAX_SUBTITLE_CUES);

    const content = srt(Array.from({ length: MAX_SUBTITLE_CUES + 1 }, (_, index) => ({
      startMs: index * 1_000,
      endMs: index * 1_000 + 900,
      text: `Cue ${index + 1}`,
    })));
    const cleaned = cleanYouTubeCaptions(content, "manual");

    expect(cleaned.cues).toHaveLength(MAX_SUBTITLE_CUES + 1);
  });
});
