import { afterEach, describe, expect, test, vi } from "vitest";
import { buildMkv, type FixtureBlock } from "@/test/mkv-fixture";
import {
  createWebCodecsMkvFrameSource,
  isFrameCaptureTimeoutError,
  isFrameUnavailableError,
  type WebCodecsRuntime,
} from "./webcodecs-frame-extractor";
import { DEFAULT_FRAME_CAPTURE_TIMEOUT_MS } from "./frame-utils";

const AVC_PRIVATE = new Uint8Array([1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04]);

type MarkerBlob = Blob & { marker: number };
type FakeFrame = { timestamp: number; closed: boolean; close: () => void };
type RecordedChunk = { type: string; timestamp: number; data: number[] };

function videoFile(blocks: FixtureBlock[]): File {
  const bytes = buildMkv({
    tracks: [{
      number: 1,
      type: 1,
      codecId: "V_MPEG4/ISO/AVC",
      width: 1_920,
      height: 1_080,
      codecPrivate: AVC_PRIVATE,
    }],
    blocks,
  });
  return new File([new Uint8Array(bytes)], "film.mkv", { type: "video/x-matroska" });
}

function createFakeRuntime(options: {
  supported?: boolean;
  failAt?: number;
  blank?: Iterable<number>;
  hangFlush?: boolean;
  hangFlushAtTimestamp?: number;
  hangSupport?: boolean;
} = {}) {
  const state = {
    chunks: [] as RecordedChunk[],
    configs: [] as VideoDecoderConfig[],
    resets: 0,
    closes: 0,
    decoders: 0,
    frames: [] as FakeFrame[],
    draws: [] as number[],
    encodes: 0,
    rasterizerSize: null as { width: number; height: number } | null,
    supportChecks: 0,
  };
  const blankTimestamps = new Set(options.blank ?? []);
  let lastDrawn = -1;

  class FakeDecoder {
    state: "unconfigured" | "configured" | "closed" = "unconfigured";
    decodeQueueSize = 0;
    private readonly init: VideoDecoderInit;
    private readonly timestamps = new Set<number>();

    constructor(init: VideoDecoderInit) {
      this.init = init;
      state.decoders += 1;
    }

    static isConfigSupported = vi.fn(() => {
      state.supportChecks += 1;
      if (options.hangSupport) return new Promise<VideoDecoderSupport>(() => undefined);
      return Promise.resolve({ supported: options.supported ?? true });
    });

    configure(config: VideoDecoderConfig): void {
      this.state = "configured";
      state.configs.push(config);
    }

    decode(chunk: EncodedVideoChunk): void {
      const typed = chunk as unknown as {
        type: "key" | "delta";
        timestamp: number;
        data: Uint8Array;
      };
      this.timestamps.add(typed.timestamp);
      state.chunks.push({
        type: typed.type,
        timestamp: typed.timestamp,
        data: Array.from(typed.data),
      });
      if (options.failAt === typed.timestamp) {
        this.init.error(new DOMException("Decode failed", "EncodingError"));
        return;
      }
      const frame: FakeFrame = {
        timestamp: typed.timestamp,
        closed: false,
        close() {
          frame.closed = true;
        },
      };
      state.frames.push(frame);
      this.init.output(frame as unknown as VideoFrame);
    }

    flush(): Promise<void> {
      if (
        options.hangFlush
        || (
          options.hangFlushAtTimestamp !== undefined
          && this.timestamps.has(options.hangFlushAtTimestamp)
        )
      ) {
        return new Promise<void>(() => undefined);
      }
      return Promise.resolve();
    }

    reset(): void {
      state.resets += 1;
      this.state = "unconfigured";
    }

    close(): void {
      state.closes += 1;
      this.state = "closed";
    }
  }

  class FakeChunk {
    readonly type: "key" | "delta";
    readonly timestamp: number;
    readonly data: Uint8Array;

    constructor(init: EncodedVideoChunkInit) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.data = Uint8Array.from(init.data as unknown as ArrayLike<number>);
    }
  }

  const runtime: WebCodecsRuntime = {
    VideoDecoder: FakeDecoder as unknown as NonNullable<WebCodecsRuntime["VideoDecoder"]>,
    EncodedVideoChunk: FakeChunk as unknown as NonNullable<WebCodecsRuntime["EncodedVideoChunk"]>,
    createRasterizer(width, height) {
      state.rasterizerSize = { width, height };
      return {
        draw(source) {
          lastDrawn = (source as unknown as FakeFrame).timestamp;
          state.draws.push(lastDrawn);
        },
        isBlank() {
          return blankTimestamps.has(lastDrawn);
        },
        async encode() {
          state.encodes += 1;
          return { marker: lastDrawn, size: 1, type: "image/webp" } as unknown as Blob;
        },
      };
    },
  };

  return { runtime, state };
}

function marker(blob: Blob): number {
  return (blob as MarkerBlob).marker;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createWebCodecsMkvFrameSource", () => {
  test("decodes each planned GOP once and serves every cue inside it", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: new Uint8Array([1, 2, 3]), keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: new Uint8Array([4]), referenceBlock: true },
      { trackNumber: 1, timeMs: 2_000, payload: new Uint8Array([5]), referenceBlock: true },
      { trackNumber: 1, timeMs: 5_000, payload: new Uint8Array([6, 7]), keyframe: true },
      { trackNumber: 1, timeMs: 6_000, payload: new Uint8Array([8]), referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime();

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {
      plannedCaptures: [
        { sampleTimeMs: 1_000, endMs: 2_000 },
        { sampleTimeMs: 2_000, endMs: 3_000 },
        { sampleTimeMs: 6_000, endMs: 7_000 },
      ],
    }, runtime);

    expect(source).not.toBeNull();
    expect(state.rasterizerSize).toEqual({ width: 1_280, height: 720 });
    expect(state.configs).toHaveLength(0);

    const first = await source!.capture(1_000, 2_000);
    expect(marker(first)).toBe(1_000_000);
    expect(state.configs).toHaveLength(1);
    expect(state.configs[0]).toMatchObject({
      codec: "avc1.64001F",
      codedWidth: 1_920,
      codedHeight: 1_080,
    });
    expect(Array.from(state.configs[0]!.description as Uint8Array)).toEqual(Array.from(AVC_PRIVATE));
    expect(state.chunks).toEqual([
      { type: "key", timestamp: 0, data: [1, 2, 3] },
      { type: "delta", timestamp: 1_000_000, data: [4] },
      { type: "delta", timestamp: 2_000_000, data: [5] },
    ]);
    expect(state.encodes).toBe(2);
    expect(state.frames.every((frame) => frame.closed)).toBe(true);

    const second = await source!.capture(2_000, 3_000);
    expect(marker(second)).toBe(2_000_000);
    expect(state.chunks).toHaveLength(3);
    expect(state.encodes).toBe(2);

    const third = await source!.capture(6_000, 7_000);
    expect(marker(third)).toBe(6_000_000);
    expect(state.chunks).toHaveLength(5);
    expect(state.configs).toHaveLength(2);
    expect(state.resets).toBe(1);
    expect(state.encodes).toBe(3);
    expect(state.frames.every((frame) => frame.closed)).toBe(true);

    source!.close();
    source!.close();
    expect(state.closes).toBe(1);
    await expect(source!.capture(1_000, 2_000)).rejects.toThrow(/closed/i);
  });

  test("plans and decodes unplanned cues on demand", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "one", referenceBlock: true },
      { trackNumber: 1, timeMs: 2_000, payload: "two", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime();

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);

    expect(marker(await source!.capture(1_000, 2_000))).toBe(1_000_000);
    expect(state.chunks).toHaveLength(2);
    expect(state.encodes).toBe(1);

    expect(marker(await source!.capture(2_000, 3_000))).toBe(2_000_000);
    expect(state.chunks).toHaveLength(5);
    expect(state.encodes).toBe(2);

    expect(marker(await source!.capture(2_000, 3_000))).toBe(2_000_000);
    expect(state.chunks).toHaveLength(5);
    expect(state.encodes).toBe(2);
  });

  test("retries a blank sample inside the same GOP using the 150 ms window", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "blank", referenceBlock: true },
      { trackNumber: 1, timeMs: 1_100, payload: "retry", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime({ blank: [1_000_000] });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);
    const blob = await source!.capture(1_000, 2_000);

    expect(marker(blob)).toBe(1_100_000);
    expect(state.chunks).toHaveLength(3);
    expect(state.draws).toEqual([1_000_000, 1_100_000]);
    expect(state.encodes).toBe(1);
  });

  test("leaves persistent blank frames missing so the caller can fall back", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "blank", referenceBlock: true },
      { trackNumber: 1, timeMs: 1_100, payload: "also blank", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime({ blank: [1_000_000, 1_100_000] });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);

    await expect(source!.capture(1_000, 2_000)).rejects.toSatisfy(isFrameUnavailableError);
    expect(state.chunks).toHaveLength(3);
    expect(state.draws).toEqual([1_000_000, 1_100_000]);
    expect(state.encodes).toBe(0);

    await expect(source!.capture(1_000, 2_000)).rejects.toSatisfy(isFrameUnavailableError);
    expect(state.chunks).toHaveLength(3);
    expect(state.draws).toEqual([1_000_000, 1_100_000]);
  });

  test("falls back when the retry sample belongs to the next GOP", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "blank", referenceBlock: true },
      { trackNumber: 1, timeMs: 1_100, payload: "next key", keyframe: true },
    ]);
    const { runtime, state } = createFakeRuntime({ blank: [1_000_000] });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);

    await expect(source!.capture(1_000, 2_000)).rejects.toSatisfy(isFrameUnavailableError);
    expect(state.chunks).toHaveLength(2);
    expect(state.encodes).toBe(0);
  });

  test("encodes a blank frame when there is no room for a retry", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "blank", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime({ blank: [1_000_000] });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);

    const blob = await source!.capture(1_000, 1_000);
    expect(marker(blob)).toBe(1_000_000);
    expect(state.encodes).toBe(1);
  });

  test("propagates decoder errors as runtime failures", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "bad", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime({ failAt: 1_000_000 });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {}, runtime);

    await expect(source!.capture(1_000, 2_000)).rejects.toThrow("Decode failed");
    expect(state.frames.every((frame) => frame.closed)).toBe(true);
  });

  test("times out one stalled GOP, blocks that GOP, and decodes later GOPs on a fresh decoder", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
      { trackNumber: 1, timeMs: 1_000, payload: "stalled delta", referenceBlock: true },
      { trackNumber: 1, timeMs: 5_000, payload: "next key", keyframe: true },
      { trackNumber: 1, timeMs: 6_000, payload: "next delta", referenceBlock: true },
    ]);
    const { runtime, state } = createFakeRuntime({ hangFlushAtTimestamp: 1_000_000 });

    const source = await createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {
      captureTimeoutMs: 20,
    }, runtime);

    await expect(source!.capture(1_000, 2_000)).rejects.toSatisfy(isFrameCaptureTimeoutError);
    expect(state.decoders).toBe(1);
    expect(state.closes).toBe(1);
    expect(state.frames.every((frame) => frame.closed)).toBe(true);
    expect(state.chunks).toHaveLength(2);

    // Another cue in the stalled GOP goes straight to <video> instead of
    // paying another timeout or feeding the broken GOP again.
    await expect(source!.capture(1_100, 2_000)).rejects.toSatisfy(isFrameUnavailableError);
    expect(state.chunks).toHaveLength(2);
    expect(state.decoders).toBe(1);

    // A different GOP starts a fresh decoder and still uses WebCodecs.
    const blob = await source!.capture(6_000, 7_000);
    expect(marker(blob)).toBe(6_000_000);
    expect(state.decoders).toBe(2);
    expect(state.configs).toHaveLength(2);
    expect(state.chunks).toHaveLength(4);
    expect(state.closes).toBe(1);
    expect(state.frames.every((frame) => frame.closed)).toBe(true);

    source!.close();
    source!.close();
    expect(state.closes).toBe(2);
    await expect(source!.capture(6_000, 7_000)).rejects.toThrow(/closed/i);
  });

  test("returns null when codec support or setup exceeds the timeout", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
    ]);
    const hanging = createFakeRuntime({ hangSupport: true });

    await expect(createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {
      setupTimeoutMs: 20,
    }, hanging.runtime)).resolves.toBeNull();
    expect(hanging.state.supportChecks).toBe(1);
    expect(hanging.state.chunks).toHaveLength(0);
  });

  test("keeps the setup timeout separate from the shorter capture timeout", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
    ]);
    const hanging = createFakeRuntime({ hangSupport: true });
    const startedAt = Date.now();

    await expect(createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }, {
      captureTimeoutMs: 20,
      setupTimeoutMs: 80,
    }, hanging.runtime)).resolves.toBeNull();
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(50);
  });

  test("defaults to an 8 second WebCodecs capture timeout", () => {
    expect(DEFAULT_FRAME_CAPTURE_TIMEOUT_MS).toBe(8_000);
  });

  test("returns null when WebCodecs or the configuration is unsupported", async () => {
    const file = videoFile([
      { trackNumber: 1, timeMs: 0, payload: "key", keyframe: true },
    ]);

    vi.stubGlobal("VideoDecoder", undefined);
    vi.stubGlobal("EncodedVideoChunk", undefined);
    await expect(createWebCodecsMkvFrameSource(file, { width: 1_920, height: 1_080 }))
      .resolves.toBeNull();

    const unsupported = createFakeRuntime({ supported: false });
    await expect(createWebCodecsMkvFrameSource(
      file,
      { width: 1_920, height: 1_080 },
      {},
      unsupported.runtime,
    )).resolves.toBeNull();
    expect(unsupported.state.supportChecks).toBe(1);
    expect(unsupported.state.chunks).toHaveLength(0);

    const unsupportedCodec = createFakeRuntime();
    const nonMatroska = new File([new Uint8Array([1, 2, 3, 4])], "film.mp4");
    await expect(createWebCodecsMkvFrameSource(
      nonMatroska,
      { width: 1_920, height: 1_080 },
      {},
      unsupportedCodec.runtime,
    )).resolves.toBeNull();
  });
});
