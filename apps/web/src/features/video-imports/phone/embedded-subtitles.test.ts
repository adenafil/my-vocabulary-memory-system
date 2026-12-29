import { describe, expect, test, vi } from "vitest";
import { buildMkv } from "@/test/mkv-fixture";

const ffmpegConstructor = vi.hoisted(() => vi.fn());

vi.mock("@ffmpeg/ffmpeg", () => ({
  FFmpeg: class {
    constructor() {
      ffmpegConstructor();
      throw new Error("ffmpeg.wasm must not load for a Matroska file.");
    }
  },
  FFFSType: { WORKERFS: "WORKERFS" },
}));
vi.mock("@ffmpeg/ffmpeg/worker?worker&url", () => ({ default: "mock-worker-url" }));

import {
  EmbeddedSubtitleError,
  extractEmbeddedSrt,
  extractEmbeddedSrts,
  listEmbeddedTracks,
  type EmbeddedSrtBatchProgress,
  type SubtitleEngineProgress,
} from "./embedded-subtitles";

function matroskaFile(options: { subtitle?: boolean; cues?: boolean } = {}): File {
  const subtitle = options.subtitle ?? true;
  const cues = options.cues ?? true;
  const bytes = buildMkv({
    tracks: [
      { number: 1, type: 1, codecId: "V_MPEG4/ISO/AVC" },
      { number: 2, type: 2, codecId: "A_AAC" },
      ...(subtitle
        ? [{
            number: 3,
            type: 17 as const,
            codecId: "S_TEXT/UTF8",
            language: "eng",
            name: "English",
            default: true,
          }]
        : []),
    ],
    blocks: cues && subtitle
      ? [{ trackNumber: 3, timeMs: 1_000, payload: "Hello", durationMs: 2_000 }]
      : [{ trackNumber: 1, timeMs: 0, payload: new Uint8Array(4_096) }],
  });
  return new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });
}

describe("embedded subtitles on Matroska", () => {
  test("reads the track table directly without starting ffmpeg.wasm", async () => {
    const file = matroskaFile();

    const tracks = await listEmbeddedTracks(file);

    expect(tracks).toEqual([
      {
        index: 2,
        codec: "subrip",
        language: "eng",
        title: "English",
        textBased: true,
        forced: false,
        default: true,
      },
    ]);
    expect(ffmpegConstructor).not.toHaveBeenCalled();
  });

  test("extracts SRT directly and reuses the cached track table", async () => {
    const file = matroskaFile();
    await listEmbeddedTracks(file);

    const progress: SubtitleEngineProgress[] = [];
    const result = await extractEmbeddedSrt(file, 2, (next) => progress.push(next));

    expect(result.filename).toBe("film.srt");
    expect(result.text).toContain("00:00:01,000 --> 00:00:03,000");
    expect(result.text).toContain("Hello");
    expect(ffmpegConstructor).not.toHaveBeenCalled();
    expect(progress.filter((event) => event.phase === "extracting").at(-1)?.cueCount).toBe(1);
  });

  test("extracts several text tracks in one batch with shared progress", async () => {
    const bytes = buildMkv({
      tracks: [
        {
          number: 3,
          type: 17,
          codecId: "S_TEXT/UTF8",
          language: "eng",
          name: "English",
        },
        {
          number: 4,
          type: 17,
          codecId: "S_TEXT/UTF8",
          language: "ara",
          name: "Arabic",
        },
        { number: 5, type: 17, codecId: "S_HDMV/PGS", language: "jpn" },
      ],
      blocks: [
        { trackNumber: 3, timeMs: 1_000, payload: "Hello", durationMs: 2_000 },
        { trackNumber: 4, timeMs: 2_000, payload: "Marhaba", durationMs: 2_000 },
        { trackNumber: 5, timeMs: 2_000, payload: new Uint8Array(4_096) },
      ],
    });
    const file = new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });
    const progress: EmbeddedSrtBatchProgress[] = [];

    const outcomes = await extractEmbeddedSrts(file, [0, 1, 2], (next) => progress.push(next));

    const english = outcomes.get(0);
    const arabic = outcomes.get(1);
    expect(english).toMatchObject({ kind: "srt", filename: "film.srt" });
    expect(arabic).toMatchObject({ kind: "srt", filename: "film.srt" });
    expect(outcomes.get(2)).toEqual({ kind: "image" });
    if (english?.kind === "srt") expect(english.text).toContain("Hello");
    if (arabic?.kind === "srt") expect(arabic.text).toContain("Marhaba");
    expect(progress.at(-1)?.cueCounts.get(0)).toBe(1);
    expect(progress.at(-1)?.cueCounts.get(1)).toBe(1);
    expect(ffmpegConstructor).not.toHaveBeenCalled();
  });

  test("rejects image subtitles without downloading the engine", async () => {
    const bytes = buildMkv({
      tracks: [{ number: 1, type: 17, codecId: "S_HDMV/PGS", language: "eng" }],
      blocks: [{ trackNumber: 1, timeMs: 0, payload: new Uint8Array(4_096) }],
    });
    const file = new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });

    await expect(extractEmbeddedSrt(file, 0)).rejects.toMatchObject({
      code: "SUBTITLE_NOT_TEXT",
    } satisfies Partial<EmbeddedSubtitleError>);
    expect(ffmpegConstructor).not.toHaveBeenCalled();
  });

  test("reports an empty subtitle track without downloading the engine", async () => {
    const file = matroskaFile({ cues: false });

    await expect(extractEmbeddedSrt(file, 2)).rejects.toMatchObject({
      code: "SUBTITLE_EMPTY",
    } satisfies Partial<EmbeddedSubtitleError>);
    expect(ffmpegConstructor).not.toHaveBeenCalled();
  });
});
