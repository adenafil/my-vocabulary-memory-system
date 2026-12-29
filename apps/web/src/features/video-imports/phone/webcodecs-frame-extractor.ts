import {
  DEFAULT_FRAME_CAPTURE_TIMEOUT_MS,
  fitWithin,
  FrameRasterizer,
  MAX_FRAME_EDGE,
  retryTimeMs,
  type FrameSource,
  type PlannedFrameCapture,
} from "./frame-utils";
import {
  readMkvVideoHeader,
  readMkvVideoSamples,
  webCodecsConfigForVideoTrack,
  type MkvVideoHeader,
  type MkvVideoSample,
} from "./mkv-video";

const DEFAULT_MKV_SETUP_TIMEOUT_MS = 15_000;
const MAX_READ_WINDOW_BYTES = 8 * 1024 * 1024;
const MAX_DECODE_QUEUE = 32;
const DECODE_QUEUE_WAIT_MS = 100;

type DecoderLike = {
  state: "unconfigured" | "configured" | "closed";
  decodeQueueSize?: number;
  configure(config: VideoDecoderConfig): void;
  decode(chunk: EncodedVideoChunk): void;
  flush(): Promise<void>;
  reset(): void;
  close(): void;
  addEventListener?(type: string, listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener?(type: string, listener: () => void): void;
};

type DecoderConstructor = {
  new (init: VideoDecoderInit): DecoderLike;
  isConfigSupported?: (config: VideoDecoderConfig) => Promise<VideoDecoderSupport>;
};

type ChunkConstructor = new (init: EncodedVideoChunkInit) => EncodedVideoChunk;

type RasterizerLike = {
  draw(source: FrameSource): void;
  isBlank(): boolean;
  encode(): Promise<Blob>;
};

export type WebCodecsFrameSourceOptions = {
  plannedCaptures?: readonly PlannedFrameCapture[];
  captureTimeoutMs?: number;
  setupTimeoutMs?: number;
};

export type WebCodecsFrameSource = {
  capture: (timeMs: number, endMs: number) => Promise<Blob>;
  close: () => void;
};

export type WebCodecsRuntime = {
  VideoDecoder?: DecoderConstructor;
  EncodedVideoChunk?: ChunkConstructor;
  createRasterizer?: (width: number, height: number) => RasterizerLike;
};

type PlannedRequest = {
  key: string;
  sampleTimeMs: number;
  endMs: number;
  gopStartIndex: number;
  targetSampleIndex: number;
  targetTimestampUs: number;
  retrySampleIndex: number | null;
  retryTimestampUs: number | null;
};

type DecodeGroup = {
  gopStartIndex: number;
  requests: PlannedRequest[];
};

type ActiveGroup = {
  gopStartIndex: number;
  results: Map<string, Blob>;
  attempted: Set<string>;
};

type DecodeContext = {
  neededTimestamps: Set<number>;
  frames: Map<number, VideoFrame[]>;
  error: unknown;
};

type DecodeOutcome = {
  results: Map<string, Blob>;
  attempted: Set<string>;
};

type TimestampEntry = {
  index: number;
  timestampUs: number;
};

export class FrameUnavailableError extends Error {
  constructor(message = "The requested video frame could not be decoded.") {
    super(message);
    this.name = "FrameUnavailableError";
  }
}

export function isFrameUnavailableError(error: unknown): boolean {
  return error instanceof Error && error.name === "FrameUnavailableError";
}

export class FrameCaptureTimeoutError extends Error {
  constructor(message = "The video decoder timed out while decoding a frame.") {
    super(message);
    this.name = "FrameCaptureTimeoutError";
  }
}

export function isFrameCaptureTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === "FrameCaptureTimeoutError";
}

/**
 * Creates a WebCodecs-backed frame source for Matroska files. Returns null
 * when the browser lacks WebCodecs, the container/codec is unsupported, or the
 * decoder refuses the configuration; callers then keep using <video> seeks.
 */
export async function createWebCodecsMkvFrameSource(
  file: Blob,
  video: { width: number; height: number },
  options: WebCodecsFrameSourceOptions = {},
  runtime: WebCodecsRuntime = {},
): Promise<WebCodecsFrameSource | null> {
  const DecoderClass = runtime.VideoDecoder
    ?? (typeof VideoDecoder !== "undefined" ? VideoDecoder as unknown as DecoderConstructor : undefined);
  const ChunkClass = runtime.EncodedVideoChunk
    ?? (typeof EncodedVideoChunk !== "undefined" ? EncodedVideoChunk as unknown as ChunkConstructor : undefined);
  if (!DecoderClass || !ChunkClass) return null;
  const DecoderImpl: DecoderConstructor = DecoderClass;
  const ChunkImpl: ChunkConstructor = ChunkClass;
  const captureTimeoutMs = options.captureTimeoutMs !== undefined && options.captureTimeoutMs > 0
    ? options.captureTimeoutMs
    : DEFAULT_FRAME_CAPTURE_TIMEOUT_MS;
  // Indexing a large MKV from local storage can legitimately take longer than
  // decoding one GOP, so setup keeps its own longer timeout.
  const setupTimeoutMs = options.setupTimeoutMs !== undefined && options.setupTimeoutMs > 0
    ? options.setupTimeoutMs
    : DEFAULT_MKV_SETUP_TIMEOUT_MS;

  // Check the codec before scanning the full cluster index: unsupported
  // codecs should fall back to <video> without reading the whole film. The
  // whole setup has one deadline so a slow scan cannot hold the import at 0%.
  let prepared: {
    header: MkvVideoHeader;
    decoderConfig: VideoDecoderConfig;
    samples: MkvVideoSample[];
  } | null = null;
  try {
    prepared = await withTimeout((async () => {
      let header: MkvVideoHeader;
      try {
        header = await readMkvVideoHeader(file);
      } catch {
        return null;
      }

      const config = webCodecsConfigForVideoTrack(header.track, video.width, video.height);
      if (!config) return null;

      const decoderConfig: VideoDecoderConfig = {
        codec: config.codec,
        codedWidth: config.codedWidth,
        codedHeight: config.codedHeight,
        ...(config.description ? { description: config.description } : {}),
      };

      if (typeof DecoderImpl.isConfigSupported === "function") {
        try {
          const support = await DecoderImpl.isConfigSupported(decoderConfig);
          if (!support.supported) return null;
        } catch {
          return null;
        }
      }

      let samples: MkvVideoSample[];
      try {
        samples = await readMkvVideoSamples(file, header);
      } catch {
        return null;
      }

      return { header, decoderConfig, samples };
    })(), setupTimeoutMs);
  } catch {
    return null;
  }
  if (!prepared) return null;
  const { header, decoderConfig, samples } = prepared;

  const timeline = buildTimeline(samples);
  if (!timeline) return null;

  const target = fitWithin(header.track.width ?? video.width, header.track.height ?? video.height, MAX_FRAME_EDGE);
  let rasterizer: RasterizerLike;
  try {
    rasterizer = runtime.createRasterizer?.(target.width, target.height)
      ?? new FrameRasterizer(target.width, target.height);
  } catch {
    return null;
  }

  let currentContext: DecodeContext | null = null;
  let sourceGeneration = 0;
  let decoder: DecoderLike | null = null;
  let closed = false;
  let activeGroup: ActiveGroup | null = null;
  const blockedGops = new Set<number>();

  function createDecoder(): DecoderLike {
    const generation = sourceGeneration;
    return new DecoderImpl({
      output: (frame: VideoFrame) => {
        if (
          closed
          || generation !== sourceGeneration
          || !currentContext
          || !currentContext.neededTimestamps.has(frame.timestamp)
        ) {
          frame.close();
          return;
        }
        const list = currentContext.frames.get(frame.timestamp);
        if (list) list.push(frame);
        else currentContext.frames.set(frame.timestamp, [frame]);
      },
      error: (error: DOMException) => {
        if (generation === sourceGeneration && currentContext) currentContext.error = error;
      },
    });
  }

  try {
    decoder = createDecoder();
  } catch {
    return null;
  }

  function disposeDecoder(): void {
    if (!decoder && !currentContext && !activeGroup) return;
    sourceGeneration += 1;
    if (currentContext) {
      closeContextFrames(currentContext);
      currentContext = null;
    }
    activeGroup = null;
    const previous = decoder;
    decoder = null;
    if (previous && previous.state !== "closed") {
      try {
        previous.close();
      } catch {
        // The decoder may already be torn down by the browser.
      }
    }
  }

  function closeSource(): void {
    if (closed) return;
    closed = true;
    disposeDecoder();
  }

  const plannedByKey = new Map<string, PlannedRequest>();
  const groups = new Map<number, DecodeGroup>();
  const plannedRequests = (options.plannedCaptures ?? [])
    .map((capture) => planRequest(samples, timeline, capture.sampleTimeMs, capture.endMs))
    .filter((request): request is PlannedRequest => request !== null);

  for (const request of plannedRequests) {
    if (plannedByKey.has(request.key)) continue;
    plannedByKey.set(request.key, request);
    const existing = groups.get(request.gopStartIndex);
    if (existing) existing.requests.push(request);
    else groups.set(request.gopStartIndex, { gopStartIndex: request.gopStartIndex, requests: [request] });
  }

  let captureTail: Promise<unknown> = Promise.resolve();

  function getDecoder(): DecoderLike {
    if (closed) throw new Error("The frame decoder is closed.");
    if (!decoder) decoder = createDecoder();
    return decoder;
  }

  async function decodeForRequest(request: PlannedRequest): Promise<Blob> {
    if (closed) throw new Error("The frame decoder is closed.");
    if (blockedGops.has(request.gopStartIndex)) {
      throw new FrameUnavailableError("This video GOP timed out; using the video element instead.");
    }
    if (activeGroup?.gopStartIndex === request.gopStartIndex) {
      const cached = activeGroup.results.get(request.key);
      if (cached) return cached;
      if (activeGroup.attempted.has(request.key)) throw new FrameUnavailableError();
    }

    const group = groups.get(request.gopStartIndex);
    const requests = group
      ? group.requests.includes(request) ? group.requests : [...group.requests, request]
      : [request];
    const activeDecoder = getDecoder();
    const generation = sourceGeneration;
    const outcome = await decodeGroup(
      file,
      activeDecoder,
      ChunkImpl,
      decoderConfig,
      samples,
      request.gopStartIndex,
      requests,
      rasterizer,
      (context) => {
        if (generation === sourceGeneration) currentContext = context;
      },
      (context) => {
        if (currentContext === context) currentContext = null;
      },
      () => closed || generation !== sourceGeneration,
    );
    if (closed || generation !== sourceGeneration) throw new FrameCaptureTimeoutError();
    activeGroup = {
      gopStartIndex: request.gopStartIndex,
      results: outcome.results,
      attempted: outcome.attempted,
    };
    const blob = outcome.results.get(request.key);
    if (!blob) throw new FrameUnavailableError();
    return blob;
  }

  function blockGopAndDispose(request: PlannedRequest): void {
    blockedGops.add(request.gopStartIndex);
    disposeDecoder();
  }

  function captureWithTimeout(request: PlannedRequest): Promise<Blob> {
    return withTimeout(
      decodeForRequest(request),
      captureTimeoutMs,
      () => blockGopAndDispose(request),
    ).catch((error: unknown) => {
      if (isFrameCaptureTimeoutError(error)) {
        // Discard only the stalled decoder and remember this GOP so it uses
        // <video>; other GOPs get a fresh decoder instead of losing WebCodecs.
        blockGopAndDispose(request);
      } else if (!isFrameUnavailableError(error)) {
        disposeDecoder();
      }
      throw error;
    });
  }

  const source: WebCodecsFrameSource = {
    capture(timeMs: number, endMs: number): Promise<Blob> {
      const run = captureTail.then(async () => {
        if (closed) throw new Error("The frame decoder is closed.");
        const planned = plannedByKey.get(captureKey(timeMs, endMs));
        const request = planned ?? planRequest(samples, timeline, timeMs, endMs);
        if (!request) throw new FrameUnavailableError("No video frame covers this cue.");
        if (blockedGops.has(request.gopStartIndex)) {
          throw new FrameUnavailableError("This video GOP timed out; using the video element instead.");
        }
        return captureWithTimeout(request);
      });
      captureTail = run.then(() => undefined, () => undefined);
      return run;
    },
    close: closeSource,
  };
  return source;
}

type Timeline = {
  display: TimestampEntry[];
  gopStartForIndex: Int32Array;
};

function buildTimeline(samples: readonly MkvVideoSample[]): Timeline | null {
  if (samples.length === 0) return null;
  const gopStartForIndex = new Int32Array(samples.length);
  let currentKeyframe = -1;
  for (let index = 0; index < samples.length; index += 1) {
    if (samples[index]!.keyframe) currentKeyframe = index;
    gopStartForIndex[index] = currentKeyframe;
  }
  if (gopStartForIndex[0]! < 0) return null;

  const display = samples
    .map((sample, index) => ({ index, timestampUs: sample.timestampUs }))
    .sort((left, right) => left.timestampUs - right.timestampUs || left.index - right.index);
  return { display, gopStartForIndex };
}

function planRequest(
  samples: readonly MkvVideoSample[],
  timeline: Timeline,
  sampleTimeMs: number,
  endMs: number,
): PlannedRequest | null {
  if (samples.length === 0) return null;
  const target = sampleAtOrBefore(timeline.display, sampleTimeMs * 1_000);
  if (!target) return null;
  const targetGop = timeline.gopStartForIndex[target.index];
  if (targetGop === undefined || targetGop < 0) return null;

  let retrySampleIndex: number | null = null;
  let retryTimestampUs: number | null = null;
  const retryAt = retryTimeMs(sampleTimeMs, endMs);
  if (retryAt !== null) {
    const retry = sampleAtOrBefore(timeline.display, retryAt * 1_000);
    if (
      retry
      && retry.timestampUs > target.timestampUs
      && retry.index < samples.length
      && timeline.gopStartForIndex[retry.index] === targetGop
    ) {
      retrySampleIndex = retry.index;
      retryTimestampUs = retry.timestampUs;
    }
  }

  return {
    key: captureKey(sampleTimeMs, endMs),
    sampleTimeMs,
    endMs,
    gopStartIndex: targetGop,
    targetSampleIndex: target.index,
    targetTimestampUs: target.timestampUs,
    retrySampleIndex,
    retryTimestampUs,
  };
}

function sampleAtOrBefore(display: readonly TimestampEntry[], targetUs: number): TimestampEntry | null {
  if (display.length === 0) return null;
  let low = 0;
  let high = display.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (display[middle]!.timestampUs <= targetUs) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (found >= 0) return display[found]!;
  return display[0]!;
}

function captureKey(timeMs: number, endMs: number): string {
  return `${timeMs}:${endMs}`;
}

async function decodeGroup(
  file: Blob,
  decoder: DecoderLike,
  ChunkClass: ChunkConstructor,
  config: VideoDecoderConfig,
  samples: readonly MkvVideoSample[],
  gopStartIndex: number,
  requests: readonly PlannedRequest[],
  rasterizer: RasterizerLike,
  setContext: (context: DecodeContext) => void,
  clearContext: (context: DecodeContext) => void,
  isClosed: () => boolean,
): Promise<DecodeOutcome> {
  const neededTimestamps = new Set<number>();
  let feedEnd = gopStartIndex;
  for (const request of requests) {
    neededTimestamps.add(request.targetTimestampUs);
    if (request.retryTimestampUs !== null && request.retryTimestampUs !== request.targetTimestampUs) {
      neededTimestamps.add(request.retryTimestampUs);
    }
    feedEnd = Math.max(feedEnd, request.targetSampleIndex);
    if (request.retrySampleIndex !== null) feedEnd = Math.max(feedEnd, request.retrySampleIndex);
  }

  const context: DecodeContext = { neededTimestamps, frames: new Map(), error: null };
  setContext(context);

  const lastSample = samples[feedEnd];
  if (!lastSample) {
    clearContext(context);
    throw new FrameUnavailableError();
  }

  const lastNeededOffset = lastSample.offset + lastSample.size;
  try {
    if (decoder.state === "closed") throw new Error("The video decoder is closed.");
    if (decoder.state !== "unconfigured") decoder.reset();
    decoder.configure(config);

    let windowStart = -1;
    let windowEnd = -1;
    let windowBytes: Uint8Array | null = null;

    for (let index = gopStartIndex; index <= feedEnd; index += 1) {
      if (isClosed()) throw new FrameCaptureTimeoutError();
      const sample = samples[index]!;
      if (
        !windowBytes
        || sample.offset < windowStart
        || sample.offset + sample.size > windowEnd
      ) {
        windowStart = sample.offset;
        windowEnd = Math.min(
          file.size,
          Math.max(
            sample.offset + sample.size,
            Math.min(lastNeededOffset, sample.offset + MAX_READ_WINDOW_BYTES),
          ),
        );
        const bytes = await file.slice(windowStart, windowEnd).arrayBuffer();
        if (isClosed()) throw new FrameCaptureTimeoutError();
        windowBytes = new Uint8Array(bytes);
      }

      const relative = sample.offset - windowStart;
      if (relative < 0 || relative + sample.size > windowBytes.byteLength) {
        throw new Error("The video sample is outside the read window.");
      }
      const payload = windowBytes.subarray(relative, relative + sample.size);
      const chunk = new ChunkClass({
        type: sample.keyframe ? "key" : "delta",
        timestamp: sample.timestampUs,
        data: payload,
      });
      decoder.decode(chunk);
      if ((decoder.decodeQueueSize ?? 0) > MAX_DECODE_QUEUE) {
        await waitForDecoderDequeue(decoder, context);
      }
      if (context.error) throw context.error;
    }

    if (isClosed()) throw new FrameCaptureTimeoutError();
    await decoder.flush();
    if (isClosed()) throw new FrameCaptureTimeoutError();
    if (context.error) throw context.error;
  } catch (error) {
    closeContextFrames(context);
    clearContext(context);
    throw error;
  }

  const results = new Map<string, Blob>();
  const attempted = new Set<string>();
  try {
    for (const request of requests) {
      attempted.add(request.key);
      const targetFrames = context.frames.get(request.targetTimestampUs);
      if (!targetFrames || targetFrames.length === 0) continue;

      rasterizer.draw(targetFrames[0]!);
      let blank = rasterizer.isBlank();
      if (blank && retryTimeMs(request.sampleTimeMs, request.endMs) !== null) {
        if (
          request.retryTimestampUs !== null
          && request.retryTimestampUs !== request.targetTimestampUs
        ) {
          const retryFrames = context.frames.get(request.retryTimestampUs);
          if (retryFrames && retryFrames.length > 0) {
            rasterizer.draw(retryFrames[0]!);
            blank = rasterizer.isBlank();
          }
        }
        // Leave the result missing so the caller falls back to <video> and
        // runs the full 150 ms retry loop. When retryTimeMs() is null there is
        // no later sample to try, so the <video> path encodes this frame too.
        if (blank) continue;
      }
      results.set(request.key, await rasterizer.encode());
    }
  } finally {
    closeContextFrames(context);
    clearContext(context);
  }
  return { results, attempted };
}

async function waitForDecoderDequeue(decoder: DecoderLike, context: DecodeContext): Promise<void> {
  while ((decoder.decodeQueueSize ?? 0) > MAX_DECODE_QUEUE) {
    if (context.error) throw context.error;
    const add = decoder.addEventListener;
    const remove = decoder.removeEventListener;
    if (add && remove) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          remove.call(decoder, "dequeue", onDequeue);
          resolve();
        };
        const onDequeue = () => finish();
        const timer = setTimeout(finish, DECODE_QUEUE_WAIT_MS);
        add.call(decoder, "dequeue", onDequeue, { once: true });
      });
    } else {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      reject(new FrameCaptureTimeoutError());
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function closeContextFrames(context: DecodeContext): void {
  for (const frames of context.frames.values()) {
    for (const frame of frames) {
      try {
        frame.close();
      } catch {
        // Already closed.
      }
    }
  }
  context.frames.clear();
}
