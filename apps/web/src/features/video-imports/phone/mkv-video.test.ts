import { describe, expect, test } from "vitest";
import { buildMkv, type FixtureBlock, type FixtureTrack } from "@/test/mkv-fixture";
import {
  readMkvVideoIndex,
  webCodecsConfigForVideoTrack,
  type MkvVideoTrackInfo,
} from "./mkv-video";

const AVC_PRIVATE = new Uint8Array([1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04]);

function mkvFile(bytes: Uint8Array): File {
  return new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });
}

function readBlob(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

function videoTrack(overrides: Partial<MkvVideoTrackInfo> = {}): MkvVideoTrackInfo {
  return {
    trackNumber: 1,
    codecId: "V_MPEG4/ISO/AVC",
    codecPrivate: AVC_PRIVATE,
    width: 1_920,
    height: 1_080,
    timecodeScaleFactor: 1,
    ...overrides,
  };
}

describe("readMkvVideoIndex", () => {
  test("indexes video blocks with offsets, timestamps, and keyframe flags", async () => {
    const blocks: FixtureBlock[] = [
      { trackNumber: 2, timeMs: 0, payload: "audio" },
      { trackNumber: 1, timeMs: 0, payload: new Uint8Array([1, 2, 3, 4]), keyframe: true },
      { trackNumber: 1, timeMs: 40, payload: new Uint8Array([5, 6, 7]), referenceBlock: true },
      {
        trackNumber: 1,
        timeMs: 80,
        payload: new Uint8Array([8, 9]),
        durationMs: 40,
      },
      { trackNumber: 1, timeMs: 5_000, payload: new Uint8Array([10]), keyframe: true },
    ];
    const bytes = buildMkv({
      tracks: [
        {
          number: 1,
          type: 1,
          codecId: "V_MPEG4/ISO/AVC",
          width: 1_920,
          height: 1_080,
          codecPrivate: AVC_PRIVATE,
        },
        { number: 2, type: 2, codecId: "A_AAC" },
      ],
      blocks,
    });
    const file = mkvFile(bytes);

    const index = await readMkvVideoIndex(file);

    expect(index.track).toMatchObject({
      trackNumber: 1,
      codecId: "V_MPEG4/ISO/AVC",
      width: 1_920,
      height: 1_080,
      timecodeScaleFactor: 1,
    });
    expect(Array.from(index.track.codecPrivate ?? [])).toEqual(Array.from(AVC_PRIVATE));
    expect(index.samples.map((sample) => sample.timestampUs)).toEqual([
      0,
      40_000,
      80_000,
      5_000_000,
    ]);
    expect(index.samples.map((sample) => sample.keyframe)).toEqual([true, false, true, true]);

    const payloads = await Promise.all(
      index.samples.map(async (sample) => readBlob(file.slice(sample.offset, sample.offset + sample.size))),
    );
    expect(payloads.map((payload) => Array.from(payload))).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7],
      [8, 9],
      [10],
    ]);
  });

  test("scans unknown-size streaming clusters and honors timestamp scales", async () => {
    const bytes = buildMkv({
      timestampScaleNs: 500_000,
      unknownClusterSize: true,
      tracks: [
        {
          number: 1,
          type: 1,
          codecId: "V_MPEG4/ISO/AVC",
          width: 640,
          height: 360,
          codecPrivate: AVC_PRIVATE,
          timecodeScale: 2,
        },
      ],
      blocks: [
        { trackNumber: 1, timeMs: 1_000, payload: "first", keyframe: true },
        { trackNumber: 1, timeMs: 7_000, payload: "second", referenceBlock: true },
      ],
    });

    const index = await readMkvVideoIndex(mkvFile(bytes));

    expect(index.timestampScaleNs).toBe(500_000);
    expect(index.track.timecodeScaleFactor).toBe(2);
    expect(index.samples.map((sample) => sample.timestampUs)).toEqual([2_000_000, 14_000_000]);
    expect(index.samples.map((sample) => sample.keyframe)).toEqual([true, false]);
  });

  test("caches the parsed index per File", async () => {
    const bytes = buildMkv({
      tracks: [{
        number: 1,
        type: 1,
        codecId: "V_VP9",
        width: 640,
        height: 360,
      }],
      blocks: [{ trackNumber: 1, timeMs: 0, payload: "frame", keyframe: true }],
    });
    const file = mkvFile(bytes);

    const first = await readMkvVideoIndex(file);
    const second = await readMkvVideoIndex(file);

    expect(second).toBe(first);
  });

  test("rejects non-Matroska files and files without a video track", async () => {
    await expect(readMkvVideoIndex(new File([new Uint8Array([0, 0, 0, 0])], "film.mp4")))
      .rejects.toThrow(/EBML|Matroska/i);

    const audioOnly = buildMkv({
      tracks: [{ number: 2, type: 2, codecId: "A_AAC" }],
      blocks: [{ trackNumber: 2, timeMs: 0, payload: "audio" }],
    });
    await expect(readMkvVideoIndex(mkvFile(audioOnly))).rejects.toThrow(/no video track/i);
  });

  test("rejects laced video blocks", async () => {
    const bytes = buildMkv({
      tracks: [{ number: 1, type: 1, codecId: "V_VP8", width: 640, height: 360 }],
      blocks: [{ trackNumber: 1, timeMs: 0, payload: "", frames: ["one", "two"], keyframe: true }],
    });

    await expect(readMkvVideoIndex(mkvFile(bytes))).rejects.toThrow(/Laced video blocks/i);
  });

  test("ignores non-video blocks while scanning clusters", async () => {
    const blocks: FixtureBlock[] = [
      { trackNumber: 2, timeMs: 0, payload: "audio zero" },
      { trackNumber: 1, timeMs: 100, payload: new Uint8Array([1]), referenceBlock: true },
      { trackNumber: 2, timeMs: 100, payload: "audio" },
    ];
    const bytes = buildMkv({
      tracks: [
        { number: 1, type: 1, codecId: "V_VP8", width: 640, height: 360 },
        { number: 2, type: 2, codecId: "A_AAC" },
      ],
      // Put a keyframe before the cluster fixtures so the sample table has a
      // valid GOP start while the non-video blocks still get skipped.
      blocks: [{ trackNumber: 1, timeMs: 0, payload: "key", keyframe: true }, ...blocks],
    });

    const index = await readMkvVideoIndex(mkvFile(bytes));
    expect(index.samples).toHaveLength(2);
    expect(index.samples[1]).toMatchObject({ timestampUs: 100_000, keyframe: false });
  });
});

describe("webCodecsConfigForVideoTrack", () => {
  test("maps AVC avcC configuration to an avc1 codec string", () => {
    expect(webCodecsConfigForVideoTrack(videoTrack(), 1_280, 720)).toEqual({
      codec: "avc1.64001F",
      description: AVC_PRIVATE,
      codedWidth: 1_920,
      codedHeight: 1_080,
    });
    expect(webCodecsConfigForVideoTrack(videoTrack({ codecPrivate: null }), 1_280, 720)).toBeNull();
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecPrivate: new Uint8Array([0, 1, 2, 3]) }),
      1_280,
      720,
    )).toBeNull();
  });

  test("maps HEVC hvcC configuration to an hvc1 codec string", () => {
    const hvcC = new Uint8Array([1, 0x01, 0x60, 0x00, 0x00, 0x00, 0x90, 0, 0, 0, 0, 0, 93]);
    const config = webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_MPEGH/ISO/HEVC", codecPrivate: hvcC, width: 1_280, height: 720 }),
      1_280,
      720,
    );
    expect(config).toEqual({
      codec: "hvc1.1.6.L93.90",
      description: hvcC,
      codedWidth: 1_280,
      codedHeight: 720,
    });
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_MPEGH/ISO/HEVC", codecPrivate: new Uint8Array([1, 2]) }),
      1_280,
      720,
    )).toBeNull();
  });

  test("maps VP8 and VP9 tracks", () => {
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_VP8", codecPrivate: null, width: null, height: null }),
      1_280,
      720,
    )).toEqual({ codec: "vp8", codedWidth: 1_280, codedHeight: 720 });
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_VP9", codecPrivate: null }),
      1_280,
      720,
    )).toEqual({ codec: "vp09.00.10.08", codedWidth: 1_920, codedHeight: 1_080 });
  });

  test("maps AV1 av1C configuration including bit depth and tier", () => {
    const main8 = new Uint8Array([0x81, 4, 0x00, 0x00]);
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_AV1", codecPrivate: main8 }),
      1_280,
      720,
    )).toEqual({
      codec: "av01.0.04M.08",
      description: main8,
      codedWidth: 1_920,
      codedHeight: 1_080,
    });

    const high10 = new Uint8Array([0x81, 10, 0xc0, 0x00]);
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_AV1", codecPrivate: high10 }),
      1_280,
      720,
    )).toEqual({
      codec: "av01.0.10H.10",
      description: high10,
      codedWidth: 1_920,
      codedHeight: 1_080,
    });

    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_AV1", codecPrivate: new Uint8Array([0x00, 0, 0, 0]) }),
      1_280,
      720,
    )).toBeNull();
  });

  test("returns null for unsupported codecs and missing dimensions", () => {
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ codecId: "V_MPEG2", codecPrivate: null }),
      1_280,
      720,
    )).toBeNull();
    expect(webCodecsConfigForVideoTrack(
      videoTrack({ width: null, height: null }),
      0,
      0,
    )).toBeNull();
  });
});
