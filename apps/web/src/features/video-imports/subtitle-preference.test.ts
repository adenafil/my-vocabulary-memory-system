import { describe, expect, test } from "vitest";
import type { VideoSubtitleTrack } from "@/types/api";
import { isEnglishTrack, isForcedLike, isSparseSubtitle, pickSubtitleTrack, trackLabel, trackPreferenceScore } from "./subtitle-preference";

function track(overrides: Partial<VideoSubtitleTrack> = {}): VideoSubtitleTrack {
  return {
    index: 2,
    codec: "subrip",
    language: "eng",
    title: null,
    textBased: true,
    forced: false,
    default: false,
    ...overrides,
  };
}

describe("subtitle preference", () => {
  test("recognises English language tags", () => {
    for (const language of ["en", "eng", "English", "en-US", "en_GB"]) {
      expect(isEnglishTrack({ language })).toBe(true);
    }
    expect(isEnglishTrack({ language: "ind" })).toBe(false);
    expect(isEnglishTrack({ language: null })).toBe(false);
  });

  test("detects forced tracks by flag or title", () => {
    expect(isForcedLike(track({ forced: true }))).toBe(true);
    expect(isForcedLike(track({ title: "Signs & Songs" }))).toBe(true);
    expect(isForcedLike(track({ title: "Full English" }))).toBe(false);
  });

  test("scores English and default tracks higher", () => {
    expect(trackPreferenceScore(track({ language: "eng", default: false }))).toBe(4);
    expect(trackPreferenceScore(track({ language: "ind", default: true }))).toBe(2);
    expect(trackPreferenceScore(track({ language: "ind", default: false }))).toBe(0);
  });

  test("picks the preferred full track and skips forced or image tracks", () => {
    const tracks = [
      track({ index: 2, language: "ind", default: true }),
      track({ index: 3, language: "eng", forced: true }),
      track({ index: 4, language: "eng" }),
      track({ index: 5, codec: "hdmv_pgs_subtitle", language: "eng", textBased: false }),
    ];

    expect(pickSubtitleTrack(tracks)?.index).toBe(4);
    expect(pickSubtitleTrack(tracks, 2)?.index).toBe(2);
    expect(pickSubtitleTrack(tracks, 99)).toBeNull();
  });

  test("returns null when there is no full text track", () => {
    expect(pickSubtitleTrack([
      track({ index: 2, forced: true }),
      track({ index: 3, textBased: false, codec: "hdmv_pgs_subtitle" }),
    ])).toBeNull();
  });

  test("labels a track with its language, codec, and flags", () => {
    expect(trackLabel(track({ title: "English SDH", default: true }))).toBe(
      "#2 · eng · subrip · English SDH · default",
    );
    expect(trackLabel(track({ forced: true }))).toBe("#2 · eng · subrip · forced/partial");
  });
});

describe("isSparseSubtitle", () => {
  const summary = { cueCount: 300, firstStartMs: 10_000, lastStartMs: 6_500_000 };

  test("flags empty and very small subtitle files", () => {
    expect(isSparseSubtitle({ cueCount: 0, firstStartMs: null, lastStartMs: null }, 6_000_000)).toBe(true);
    expect(isSparseSubtitle({ cueCount: 9, firstStartMs: 0, lastStartMs: 60_000 }, 6_000_000)).toBe(true);
  });

  test("exempts short clips", () => {
    expect(isSparseSubtitle({ cueCount: 4, firstStartMs: 0, lastStartMs: 60_000 }, 10 * 60_000)).toBe(false);
  });

  test("accepts a normal feature-length subtitle", () => {
    expect(isSparseSubtitle(summary, 6_800_000)).toBe(false);
  });

  test("flags a track that starts late or stops early", () => {
    expect(isSparseSubtitle({ ...summary, firstStartMs: 6 * 60_000 }, 6_800_000)).toBe(true);
    expect(isSparseSubtitle({ ...summary, lastStartMs: 30 * 60_000 }, 6_800_000)).toBe(true);
  });

  test("flags a feature with fewer cues than minutes", () => {
    expect(isSparseSubtitle({ ...summary, cueCount: 60 }, 6_800_000)).toBe(true);
  });
});
