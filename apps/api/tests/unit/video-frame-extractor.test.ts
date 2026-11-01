import { describe, expect, test } from "bun:test";
import {
  isForcedSubtitleTrack,
  pickSubtitleTrack,
  type VideoProbe,
  type VideoSubtitleTrack,
} from "../../src/modules/video-imports/video-frame-extractor";

function track(overrides: Partial<VideoSubtitleTrack> & { index: number }): VideoSubtitleTrack {
  return {
    codec: "subrip",
    language: "eng",
    title: null,
    textBased: true,
    forced: false,
    default: false,
    ...overrides,
  };
}

function probe(...subtitleTracks: VideoSubtitleTrack[]): VideoProbe {
  return {
    durationMs: 6_000_000,
    width: 1_920,
    height: 1_080,
    videoCodec: "h264",
    pixFmt: "yuv420p",
    colorTransfer: null,
    colorPrimaries: null,
    isHdr: false,
    hasAudio: true,
    subtitleTracks,
  };
}

describe("pickSubtitleTrack", () => {
  test("skips a forced English track in favour of a full English track", () => {
    const selected = pickSubtitleTrack(probe(
      track({ index: 2, title: "English (Forced)", forced: true, default: true }),
      track({ index: 3, title: "English", default: false }),
    ));

    expect(selected?.index).toBe(3);
  });

  test("prefers English over another language, then the default track", () => {
    const englishDefault = pickSubtitleTrack(probe(
      track({ index: 2, language: "ind", default: true }),
      track({ index: 3, language: "eng", default: false }),
    ));
    expect(englishDefault?.index).toBe(3);

    const defaultEnglish = pickSubtitleTrack(probe(
      track({ index: 2, language: "eng", default: false }),
      track({ index: 3, language: "eng", default: true }),
    ));
    expect(defaultEnglish?.index).toBe(3);
  });

  test("falls back to the first full text track when English is absent", () => {
    const selected = pickSubtitleTrack(probe(
      track({ index: 2, language: "ind", default: false }),
      track({ index: 3, language: "fra", default: false }),
    ));
    expect(selected?.index).toBe(2);
  });

  test("returns null when every text track is forced or partial", () => {
    expect(pickSubtitleTrack(probe(
      track({ index: 2, title: "English (Forced)", forced: true }),
      track({ index: 3, title: "Signs and Songs" }),
    ))).toBeNull();
  });

  test("honours an explicit index even for a forced track", () => {
    const selected = pickSubtitleTrack(probe(
      track({ index: 2, title: "English (Forced)", forced: true }),
      track({ index: 3, title: "English" }),
    ), 2);

    expect(selected?.index).toBe(2);
  });

  test("ignores image-based tracks", () => {
    const selected = pickSubtitleTrack(probe(
      track({ index: 2, codec: "hdmv_pgs_subtitle", textBased: false }),
      track({ index: 3, language: "ind" }),
    ));
    expect(selected?.index).toBe(3);
  });
});

describe("isForcedSubtitleTrack", () => {
  test("treats a forced disposition or a forced-like title as partial", () => {
    expect(isForcedSubtitleTrack(track({ index: 2, forced: true }))).toBeTrue();
    expect(isForcedSubtitleTrack(track({ index: 3, title: "Signs / Songs" }))).toBeTrue();
    expect(isForcedSubtitleTrack(track({ index: 4, title: "English SDH" }))).toBeFalse();
  });
});
