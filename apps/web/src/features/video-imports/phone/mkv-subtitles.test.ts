import { describe, expect, test, vi } from "vitest";
import type { RandomAccessReader } from "./random-access-reader";
import {
  extractMkvSubtitleSrt,
  extractMkvSubtitleTracksSrt,
  listMkvSubtitleTracks,
  listMkvSubtitleTracksFromReader,
} from "./mkv-subtitles";
import { buildMkv, type FixtureBlock, type FixtureTrack } from "@/test/mkv-fixture";

class CountingReader implements RandomAccessReader {
  bytesRead = 0;
  reads = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get size(): number {
    return this.bytes.byteLength;
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(this.bytes.byteLength, offset + length);
    const slice = this.bytes.slice(offset, end);
    this.bytesRead += slice.byteLength;
    this.reads += 1;
    return slice;
  }
}

const textTrack: FixtureTrack = {
  number: 3,
  type: 17,
  codecId: "S_TEXT/UTF8",
  language: "eng",
  name: "English",
  default: true,
  forced: false,
};

const arabicTrack: FixtureTrack = {
  number: 4,
  type: 17,
  codecId: "S_TEXT/UTF8",
  language: "ara",
  name: "Arabic",
};

function mkvFile(bytes: Uint8Array, name = "film.mkv"): File {
  return new File([new Uint8Array(bytes)], name, { type: "video/x-matroska" });
}

function chunkedBlob(bytes: Uint8Array, chunkSize: number): Blob {
  function make(part: Uint8Array): Blob {
    return {
      size: part.byteLength,
      slice(start = 0, end = part.byteLength) {
        return make(part.slice(start, end));
      },
      async arrayBuffer() {
        return part.slice().buffer;
      },
      stream() {
        return new ReadableStream<Uint8Array>({
          start(controller) {
            for (let offset = 0; offset < part.byteLength; offset += chunkSize) {
              controller.enqueue(part.slice(offset, offset + chunkSize));
            }
            controller.close();
          },
        });
      },
    } as unknown as Blob;
  }
  return make(bytes);
}

function subtitleBlocks(): FixtureBlock[] {
  return [
    { trackNumber: 3, timeMs: 1_000, payload: "Hello" },
    { trackNumber: 3, timeMs: 3_000, payload: "World", durationMs: 2_000 },
    { trackNumber: 3, timeMs: 10_500, payload: "Later" },
  ];
}

async function extraction(bytes: Uint8Array, trackIndex = 0) {
  const results = await extractMkvSubtitleTracksSrt(mkvFile(bytes), [trackIndex]);
  return results.get(trackIndex);
}

describe("mkv-subtitles", () => {
  test("lists subtitle tracks with ffmpeg-compatible stream indices", async () => {
    const bytes = buildMkv({
      tracks: [
        { number: 1, type: 1, codecId: "V_MPEG4/ISO/AVC" },
        { number: 2, type: 2, codecId: "A_AAC" },
        textTrack,
        {
          number: 4,
          type: 17,
          codecId: "S_HDMV/PGS",
          language: "jpn",
          name: "Signs",
          default: false,
          forced: true,
        },
      ],
      blocks: subtitleBlocks(),
    });

    const tracks = await listMkvSubtitleTracksFromReader(new CountingReader(bytes));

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
      {
        index: 3,
        codec: "hdmv_pgs_subtitle",
        language: "jpn",
        title: "Signs",
        textBased: false,
        forced: true,
        default: false,
      },
    ]);
  });

  test("reads SimpleBlock and BlockGroup cues into SRT", async () => {
    const bytes = buildMkv({
      tracks: [textTrack],
      blocks: subtitleBlocks(),
      durationMs: 120_000,
    });

    const result = await extraction(bytes);

    expect(result).toEqual({
      kind: "srt",
      text: [
        "1",
        "00:00:01,000 --> 00:00:03,000",
        "Hello",
        "",
        "2",
        "00:00:03,000 --> 00:00:05,000",
        "World",
        "",
        "3",
        "00:00:10,500 --> 00:00:13,500",
        "Later",
        "",
      ].join("\n"),
    });
  });

  test("reads cues across unknown-size streaming clusters", async () => {
    const bytes = buildMkv({
      tracks: [textTrack],
      unknownClusterSize: true,
      blocks: [
        { trackNumber: 3, timeMs: 1_000, payload: "First cluster" },
        { trackNumber: 3, timeMs: 7_000, payload: "Second cluster" },
      ],
    });

    const result = await extraction(bytes);

    expect(result).toMatchObject({ kind: "srt" });
    if (result?.kind !== "srt") return;
    expect(result.text).toContain("First cluster");
    expect(result.text).toContain("Second cluster");
  });

  test("handles blocks that straddle tiny streaming chunks", async () => {
    const bytes = buildMkv({
      tracks: [textTrack, arabicTrack],
      blocks: [
        ...subtitleBlocks(),
        { trackNumber: 4, timeMs: 2_000, payload: "Marhaba", durationMs: 2_000 },
      ],
    });
    const progress: Array<ReadonlyMap<number, number>> = [];

    const results = await extractMkvSubtitleTracksSrt(chunkedBlob(bytes, 2), [0, 1], (event) => {
      if (event.phase === "extracting" && event.ratio === 1) {
        progress.push(event.cueCounts);
      }
    });

    const english = results.get(0);
    const arabic = results.get(1);
    expect(english?.kind).toBe("srt");
    expect(arabic?.kind).toBe("srt");
    if (english?.kind === "srt") expect(english.text).toContain("Later");
    if (arabic?.kind === "srt") expect(arabic.text).toContain("Marhaba");
    expect(progress.at(-1)?.get(0)).toBe(3);
    expect(progress.at(-1)?.get(1)).toBe(1);
  });

  test("extracts every requested track in one sequential pass", async () => {
    const padding: FixtureBlock[] = [];
    for (let index = 0; index < 40; index += 1) {
      padding.push({
        trackNumber: 1,
        timeMs: index * 250,
        payload: new Uint8Array(64 * 1024),
      });
    }
    const bytes = buildMkv({
      tracks: [
        { number: 1, type: 1, codecId: "V_MPEG4/ISO/AVC" },
        { number: 2, type: 2, codecId: "A_AAC" },
        textTrack,
        arabicTrack,
      ],
      blocks: [
        ...padding,
        ...subtitleBlocks(),
        { trackNumber: 4, timeMs: 2_000, payload: "Marhaba", durationMs: 2_000 },
      ],
    });
    expect(bytes.byteLength).toBeGreaterThan(2_500_000);
    const file = mkvFile(bytes);
    await listMkvSubtitleTracks(file);

    const sliceSpy = vi.spyOn(file, "slice");
    const results = await extractMkvSubtitleTracksSrt(file, [2, 3]);

    const english = results.get(2);
    const arabic = results.get(3);
    expect(english?.kind).toBe("srt");
    expect(arabic?.kind).toBe("srt");
    if (english?.kind === "srt") expect(english.text).toContain("Hello");
    if (arabic?.kind === "srt") expect(arabic.text).toContain("Marhaba");
    // One stream start plus a handful of 1 MiB chunks, not one read per block.
    expect(sliceSpy.mock.calls.length).toBeGreaterThan(0);
    expect(sliceSpy.mock.calls.length).toBeLessThan(6);
  });

  test("splits Xiph-laced subtitle frames", async () => {
    const bytes = buildMkv({
      tracks: [textTrack],
      blocks: [
        { trackNumber: 3, timeMs: 1_000, payload: "", frames: ["One", "Two"] },
      ],
    });

    const progress: Array<{ ratio: number | null; cueCount: number }> = [];
    const result = await extractMkvSubtitleSrt(mkvFile(bytes), 0, (next) => {
      if (next.phase === "extracting") progress.push({ ratio: next.ratio, cueCount: next.cueCount });
    });

    expect(result?.kind).toBe("srt");
    if (result?.kind !== "srt") return;
    expect(result.filename).toBe("film.srt");
    expect(result.text).toContain("One");
    expect(result.text).toContain("Two");
    expect(result.text.match(/-->/g)).toHaveLength(2);
    expect(progress[0]?.cueCount).toBe(0);
    expect(progress.at(-1)?.cueCount).toBe(2);
  });

  test("splits EBML-laced subtitle frames", async () => {
    const bytes = buildMkv({
      tracks: [textTrack],
      blocks: [
        {
          trackNumber: 3,
          timeMs: 1_000,
          payload: "",
          frames: ["One", "Two"],
          lacing: "ebml",
        },
      ],
    });

    const result = await extractMkvSubtitleSrt(mkvFile(bytes), 0);

    expect(result?.kind).toBe("srt");
    if (result?.kind !== "srt") return;
    expect(result.text).toContain("One");
    expect(result.text).toContain("Two");
    expect(result.text.match(/-->/g)).toHaveLength(2);
  });

  test("strips ASS styling and line breaks", async () => {
    const bytes = buildMkv({
      tracks: [
        {
          number: 1,
          type: 17,
          codecId: "S_TEXT/ASS",
          language: "eng",
          name: "Full",
        },
      ],
      blocks: [
        {
          trackNumber: 1,
          timeMs: 1_000,
          payload: "0,0,Default,,0,0,0,,{\\i1}Hello\\Nworld{\\i0}",
          durationMs: 2_000,
        },
      ],
    });

    const result = await extractMkvSubtitleSrt(mkvFile(bytes), 0);

    expect(result?.kind).toBe("srt");
    if (result?.kind !== "srt") return;
    expect(result.text).toContain("Hello\nworld");
    expect(result.text).not.toContain("{\\i1}");
    expect(result.text).not.toContain("\\N");
  });

  test("returns image tracks without opening the stream", async () => {
    const bytes = buildMkv({
      tracks: [
        {
          number: 1,
          type: 17,
          codecId: "S_HDMV/PGS",
          language: "eng",
          name: "PGS",
        },
      ],
      blocks: [
        { trackNumber: 1, timeMs: 1_000, payload: new Uint8Array(32 * 1024) },
      ],
    });
    const file = mkvFile(bytes);
    await listMkvSubtitleTracks(file);
    const sliceSpy = vi.spyOn(file, "slice");

    const results = await extractMkvSubtitleTracksSrt(file, [0]);

    expect(results.get(0)).toEqual({ kind: "image" });
    expect(sliceSpy).not.toHaveBeenCalled();
  });

  test("marks text codecs it cannot convert as unsupported", async () => {
    const bytes = buildMkv({
      tracks: [
        {
          number: 1,
          type: 17,
          codecId: "S_HDMV/TEXTST",
          language: "eng",
          name: "TextST",
        },
      ],
      blocks: [{ trackNumber: 1, timeMs: 1_000, payload: "ignored" }],
    });

    const result = await extraction(bytes);

    expect(result).toEqual({ kind: "unsupported" });
  });

  test("keeps extracting other tracks when one compressed track fails", async () => {
    const bytes = buildMkv({
      tracks: [
        textTrack,
        {
          number: 4,
          type: 17,
          codecId: "S_TEXT/UTF8",
          language: "ind",
          compression: "zlib",
        },
      ],
      blocks: [
        { trackNumber: 3, timeMs: 1_000, payload: "Hello" },
        { trackNumber: 4, timeMs: 1_000, payload: "Not deflated" },
      ],
    });

    const results = await extractMkvSubtitleTracksSrt(mkvFile(bytes), [0, 1]);

    expect(results.get(0)?.kind).toBe("srt");
    expect(results.get(1)?.kind).toBe("failed");
  });

  test("returns an empty list when the file has no subtitle track", async () => {
    const bytes = buildMkv({
      tracks: [
        { number: 1, type: 1, codecId: "V_MPEG4/ISO/AVC" },
        { number: 2, type: 2, codecId: "A_AAC" },
      ],
      blocks: [{ trackNumber: 1, timeMs: 0, payload: new Uint8Array(1_024) }],
    });

    const tracks = await listMkvSubtitleTracksFromReader(new CountingReader(bytes));

    expect(tracks).toEqual([]);
  });

  test("returns null when the file has no Matroska segment", async () => {
    const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x80]);
    const tracks = await listMkvSubtitleTracksFromReader(new CountingReader(bytes));

    expect(tracks).toBeNull();
  });
});
