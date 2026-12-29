import { describe, expect, test, vi } from "vitest";
import { buildMkv, type FixtureTrack } from "@/test/mkv-fixture";

vi.mock("@ffmpeg/ffmpeg", () => ({
  FFmpeg: class {
    constructor() {
      throw new Error("ffmpeg.wasm must not load while extracting Matroska subtitles.");
    }
  },
  FFFSType: { WORKERFS: "WORKERFS" },
}));
vi.mock("@ffmpeg/ffmpeg/worker?worker&url", () => ({ default: "mock-worker-url" }));

import {
  buildSubtitleZip,
  extractAllSubtitles,
  subtitleFileName,
  subtitleZipName,
  type ExtractAllSubtitlesProgress,
} from "./extract-all-subtitles";

const englishTrack: FixtureTrack = {
  number: 3,
  type: 17,
  codecId: "S_TEXT/UTF8",
  language: "eng",
  name: "English",
  default: true,
};

const arabicTrack: FixtureTrack = {
  number: 4,
  type: 17,
  codecId: "S_TEXT/UTF8",
  language: "ara",
  name: "Arabic",
};

const pgsTrack: FixtureTrack = {
  number: 5,
  type: 17,
  codecId: "S_HDMV/PGS",
  language: "jpn",
  name: "Signs",
};

function filmFile(): File {
  const bytes = buildMkv({
    tracks: [
      { number: 1, type: 1, codecId: "V_MPEG4/ISO/AVC" },
      { number: 2, type: 2, codecId: "A_AAC" },
      englishTrack,
      arabicTrack,
      pgsTrack,
    ],
    blocks: [
      { trackNumber: 3, timeMs: 1_000, payload: "Hello", durationMs: 2_000 },
      { trackNumber: 3, timeMs: 3_000, payload: "World", durationMs: 2_000 },
      { trackNumber: 4, timeMs: 2_000, payload: "Marhaba", durationMs: 2_000 },
      { trackNumber: 5, timeMs: 2_000, payload: new Uint8Array(32) },
    ],
  });
  return new File([new Uint8Array(bytes)], "Klara and the Sun.mkv", { type: "video/x-matroska" });
}

describe("extract all subtitles", () => {
  test("extracts every text track and skips image subtitles", async () => {
    const progress: ExtractAllSubtitlesProgress[] = [];
    const film = filmFile();

    const result = await extractAllSubtitles(film, (event) => progress.push(event));

    expect(result.files.map((file) => file.filename)).toEqual([
      "Klara and the Sun.track2.eng.srt",
      "Klara and the Sun.track3.ara.srt",
    ]);
    expect(result.files.map((file) => file.summary.cueCount)).toEqual([2, 1]);
    expect(result.files[0]?.summary.firstStartMs).toBe(1_000);
    expect(result.files[0]?.summary.lastStartMs).toBe(3_000);
    expect(result.files[0]?.text).toContain("Hello");
    expect(result.files[1]?.text).toContain("Marhaba");
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]?.track.codec).toBe("hdmv_pgs_subtitle");
    expect(result.skipped[0]?.message).toMatch(/image-based/i);
    expect(progress.some((event) => event.phase === "listing")).toBe(true);
    const extractionEvents = progress.filter((event) => event.phase === "extracting");
    expect(extractionEvents.some((event) => (
      event.track.language === "eng"
      && event.completed === 0
      && event.total === 2
      && event.progress.phase === "extracting"
      && event.progress.cueCount === 2
    ))).toBe(true);
    expect(extractionEvents.at(-1)?.progress).toMatchObject({ phase: "extracting", cueCount: 1 });
  });

  test("keeps going when one text track fails to extract", async () => {
    const compressedTrack: FixtureTrack = {
      number: 4,
      type: 17,
      codecId: "S_TEXT/UTF8",
      language: "ind",
      compression: "zlib",
    };
    const bytes = buildMkv({
      tracks: [englishTrack, compressedTrack],
      blocks: [
        { trackNumber: 3, timeMs: 1_000, payload: "Hello", durationMs: 2_000 },
        { trackNumber: 4, timeMs: 1_000, payload: "Not deflated", durationMs: 2_000 },
      ],
    });
    const film = new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });

    const result = await extractAllSubtitles(film);

    expect(result.files.map((file) => file.filename)).toEqual(["film.track0.eng.srt"]);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]?.track.language).toBe("ind");
  });

  test("builds a zip with all extracted files", () => {
    const zip = buildSubtitleZip([{
      track: {
        index: 2,
        codec: "subrip",
        language: "eng",
        title: "English",
        textBased: true,
        forced: false,
        default: true,
      },
      filename: "film.track2.eng.srt",
      text: "1\n00:00:01,000 --> 00:00:02,000\nHello\n",
      summary: { cueCount: 1, firstStartMs: 1_000, lastStartMs: 1_000 },
    }]);

    const text = new TextDecoder().decode(zip);
    expect(text).toContain("film.track2.eng.srt");
    expect(text).toContain("Hello");
  });

  test("sanitizes film names and language codes", () => {
    const track = {
      index: 2,
      codec: "subrip",
      language: "pt-BR",
      title: null,
      textBased: true,
      forced: false,
      default: false,
    };
    expect(subtitleFileName("a/b:c?.mkv", track)).toBe("a_b_c_.track2.pt-br.srt");
    expect(subtitleFileName("film.mkv", { ...track, language: null })).toBe("film.track2.und.srt");
    expect(subtitleZipName("La Boum 1980.mkv")).toBe("La Boum 1980.subtitles.zip");
  });
});
