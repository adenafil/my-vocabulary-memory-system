import {
  fitWithin,
  FrameRasterizer,
  MAX_FRAME_EDGE,
  retryTimeMs,
  type PlannedFrameCapture,
} from "./frame-utils";
import {
  createWebCodecsMkvFrameSource,
  isFrameCaptureTimeoutError,
  isFrameUnavailableError,
} from "./webcodecs-frame-extractor";

export { fitWithin, isBlankFrame, retryTimeMs } from "./frame-utils";
export type { PlannedFrameCapture } from "./frame-utils";

const METADATA_TIMEOUT_MS = 15_000;
const SEEK_TIMEOUT_MS = 15_000;
const FRAME_CALLBACK_TIMEOUT_MS = 1_500;
const VIDEO_WORKER_METADATA_TIMEOUT_MS = 3_000;
const DEFAULT_VIDEO_POOL_SIZE = 3;
const MAX_VIDEO_POOL_SIZE = 4;
const WEBCODECS_TIMEOUT_WINDOW_MS = 120_000;
const MAX_WEBCODECS_TIMEOUTS_PER_WINDOW = 3;
const MAX_WEBCODECS_RUNTIME_FAILURES = 2;

export type LocalVideo = {
  element: HTMLVideoElement;
  objectUrl: string;
  durationMs: number;
  width: number;
  height: number;
};

export type LocalFrameSourceOptions = {
  /**
   * Expected cue sample times for this run, in ascending order. Planned cues
   * let the WebCodecs path decode each needed video GOP once and capture every
   * cue frame inside it in a single pass.
   */
  plannedCaptures?: readonly PlannedFrameCapture[];
  /**
   * Maximum hidden <video> elements in the seek fallback pool. Defaults to 3.
   * Each element decodes independently; extra elements are dropped if this
   * device cannot open another decoder.
   */
  videoPoolSize?: number;
  /** Opens one extra hidden <video> sharing the local file. */
  openVideoWorker?: (primary: LocalVideo) => Promise<LocalVideo>;
  /** Clock used by the WebCodecs timeout circuit breaker. */
  now?: () => number;
};

export type LocalFrameSource = {
  capture: (timeMs: number, endMs: number) => Promise<Blob>;
  close: () => void;
};

type RasterizerCache = {
  width: number;
  height: number;
  rasterizer: FrameRasterizer;
};

const rasterizerCache = new WeakMap<LocalVideo, RasterizerCache>();
const probeCache = new WeakMap<LocalVideo, FrameRasterizer>();

/**
 * Opens a local file in a hidden <video> element. The film is read from the
 * phone's storage through the object URL; it is never uploaded or copied.
 */
export async function openLocalVideo(file: File): Promise<LocalVideo> {
  if (!file.size) throw new Error("The video file is empty.");
  const objectUrl = URL.createObjectURL(file);
  const element = createHiddenVideoElement(objectUrl);
  document.body.append(element);

  try {
    await waitForEvent(element, "loadedmetadata", METADATA_TIMEOUT_MS);
  } catch (error) {
    closeLocalVideo({ element, objectUrl, durationMs: 0, width: 0, height: 0 });
    throw new Error(
      "The browser could not read this file. Its container or codec may not be supported here.",
      { cause: error },
    );
  }

  // The server draws the cue text on each uploaded frame. If the browser were
  // to render a container subtitle track into the captured frame as well, the
  // result would have the subtitle twice.
  disableTextTracks(element);

  const durationMs = Number.isFinite(element.duration) ? Math.round(element.duration * 1_000) : 0;
  if (durationMs <= 0) {
    closeLocalVideo({ element, objectUrl, durationMs, width: 0, height: 0 });
    throw new Error("The video duration could not be read.");
  }

  return {
    element,
    objectUrl,
    durationMs,
    width: element.videoWidth,
    height: element.videoHeight,
  };
}

function createHiddenVideoElement(objectUrl: string): HTMLVideoElement {
  const element = document.createElement("video");
  element.preload = "auto";
  element.muted = true;
  element.playsInline = true;
  element.setAttribute("aria-hidden", "true");
  element.style.position = "fixed";
  element.style.left = "-9999px";
  element.style.top = "0";
  element.style.width = "2px";
  element.style.height = "2px";
  element.style.opacity = "0";
  element.style.pointerEvents = "none";
  element.src = objectUrl;
  return element;
}

function disableTextTracks(element: HTMLVideoElement): void {
  for (const textTrack of element.textTracks) {
    textTrack.mode = "disabled";
  }
}

async function openVideoWorker(primary: LocalVideo): Promise<LocalVideo> {
  const element = createHiddenVideoElement(primary.objectUrl);
  document.body.append(element);
  try {
    await waitForEvent(element, "loadedmetadata", VIDEO_WORKER_METADATA_TIMEOUT_MS);
  } catch (error) {
    disposeVideoElement(element);
    throw error;
  }
  disableTextTracks(element);
  return {
    element,
    objectUrl: primary.objectUrl,
    durationMs: primary.durationMs,
    width: element.videoWidth > 0 ? element.videoWidth : primary.width,
    height: element.videoHeight > 0 ? element.videoHeight : primary.height,
  };
}

/**
 * Confirms that the browser can actually decode this file. Audio codecs such
 * as DTS or TrueHD can make <video> refuse to play even when the video track is
 * H.264, so the check draws a real frame instead of trusting canPlayType().
 */
export async function probeLocalVideo(video: LocalVideo): Promise<void> {
  const samples = [
    Math.min(1_000, Math.max(0, video.durationMs * 0.1)),
    Math.floor(video.durationMs / 2),
  ];
  let lastError: unknown = null;

  for (const sample of samples) {
    try {
      await seekTo(video, sample);
      const probe = probeRasterizer(video);
      probe.draw(video.element);
      if (!probe.isBlank()) return;
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(
    "This device's browser cannot decode this file. Try the Termux importer or convert it to MP4 (H.264/AAC).",
    { cause: lastError },
  );
}

/**
 * Opens the fastest capture source available for this film. Matroska files can
 * decode with WebCodecs straight from the local bytes (no DOM seeks); other
 * containers, codecs, or runtime failures transparently fall back to the
 * existing <video> seek path.
 */
export async function openLocalFrameSource(
  file: File,
  video: LocalVideo,
  options: LocalFrameSourceOptions = {},
): Promise<LocalFrameSource> {
  const webCodecs = await createWebCodecsMkvFrameSource(file, video, {
    plannedCaptures: options.plannedCaptures ?? [],
  }).catch((error: unknown) => {
    if (import.meta.env.DEV) {
      console.warn("[frame-extractor] WebCodecs source could not start; using <video> seeks.", error);
    }
    return null;
  });

  const requestedPoolSize = options.videoPoolSize ?? DEFAULT_VIDEO_POOL_SIZE;
  const poolSize = Math.max(
    1,
    Math.min(
      MAX_VIDEO_POOL_SIZE,
      Number.isFinite(requestedPoolSize) ? Math.floor(requestedPoolSize) : DEFAULT_VIDEO_POOL_SIZE,
    ),
  );
  const videoPool = new VideoFramePool(
    video,
    poolSize,
    options.openVideoWorker ?? openVideoWorker,
  );

  const now = options.now ?? Date.now;
  let activeWebCodecs = webCodecs;
  let consecutiveRuntimeFailures = 0;
  const recentTimeoutsAt: number[] = [];
  let webCodecsTail: Promise<unknown> = Promise.resolve();

  function disableWebCodecs(): void {
    const source = activeWebCodecs;
    activeWebCodecs = null;
    source?.close();
  }

  function queueWebCodecsCapture(timeMs: number, endMs: number): Promise<Blob | null> {
    const run = webCodecsTail.then(async () => {
      const source = activeWebCodecs;
      if (!source) return null;
      try {
        const blob = await source.capture(timeMs, endMs);
        consecutiveRuntimeFailures = 0;
        return blob;
      } catch (error) {
        if (isFrameCaptureTimeoutError(error)) {
          // The WebCodecs source marks only this GOP for <video> and replaces
          // its decoder. Keep WebCodecs for other GOPs, but stop using it when
          // timeouts keep clustering even with healthy captures in between.
          const at = now();
          while (
            recentTimeoutsAt.length > 0
            && at - recentTimeoutsAt[0]! >= WEBCODECS_TIMEOUT_WINDOW_MS
          ) {
            recentTimeoutsAt.shift();
          }
          recentTimeoutsAt.push(at);
          if (recentTimeoutsAt.length >= MAX_WEBCODECS_TIMEOUTS_PER_WINDOW) {
            disableWebCodecs();
          }
        } else if (!isFrameUnavailableError(error)) {
          consecutiveRuntimeFailures += 1;
          if (consecutiveRuntimeFailures >= MAX_WEBCODECS_RUNTIME_FAILURES) {
            disableWebCodecs();
          }
        }
        if (import.meta.env.DEV) {
          console.warn(
            "[frame-extractor] WebCodecs frame failed; using <video> for this cue.",
            error,
          );
        }
        return null;
      }
    });
    webCodecsTail = run.then(() => undefined, () => undefined);
    return run;
  }

  return {
    async capture(timeMs: number, endMs: number): Promise<Blob> {
      const webCodecsBlob = await queueWebCodecsCapture(timeMs, endMs);
      if (webCodecsBlob) return webCodecsBlob;
      return videoPool.capture(timeMs, endMs);
    },
    close() {
      disableWebCodecs();
      videoPool.close();
    },
  };
}

type VideoPoolWorker = {
  video: LocalVideo;
  primary: boolean;
  busy: boolean;
  removed: boolean;
};

type VideoPoolWaiter = {
  resolve: (worker: VideoPoolWorker) => void;
  reject: (error: Error) => void;
};

class VideoFramePool {
  private readonly workers: VideoPoolWorker[];
  private readonly waiters: VideoPoolWaiter[] = [];
  private readonly size: number;
  private started = false;
  private closed = false;

  constructor(
    primary: LocalVideo,
    size: number,
    private readonly openWorker: (primary: LocalVideo) => Promise<LocalVideo>,
  ) {
    this.size = size;
    this.workers = [{ video: primary, primary: true, busy: false, removed: false }];
  }

  async capture(timeMs: number, endMs: number): Promise<Blob> {
    this.ensureStarted();
    for (;;) {
      const worker = await this.acquire();
      if (this.closed) {
        this.release(worker);
        throw new Error("The frame source is closed.");
      }
      try {
        const blob = await captureLocalFrame(worker.video, timeMs, endMs);
        this.release(worker);
        return blob;
      } catch (error) {
        if (!worker.primary && !this.closed) {
          // A device that cannot run several decoders may let the extra video
          // open but fail to seek. Drop that worker and try another one.
          this.discard(worker);
          continue;
        }
        this.release(worker);
        throw error;
      }
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const error = new Error("The frame source is closed.");
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
    for (const worker of this.workers) {
      worker.removed = true;
      if (!worker.primary) closeVideoWorker(worker.video);
    }
    this.workers.length = 0;
  }

  private ensureStarted(): void {
    if (this.started) return;
    this.started = true;
    const primary = this.workers[0]!.video;
    const extraCount = Math.max(0, this.size - 1);
    for (let index = 0; index < extraCount; index += 1) {
      void Promise.resolve()
        .then(() => this.openWorker(primary))
        .then(
          (video) => {
            if (this.closed) {
              closeVideoWorker(video);
              return;
            }
            this.workers.push({ video, primary: false, busy: false, removed: false });
            this.dispatchWaiters();
          },
          () => {
            // Degrade to the workers that did open.
          },
        );
    }
  }

  private acquire(): Promise<VideoPoolWorker> {
    if (this.closed) return Promise.reject(new Error("The frame source is closed."));
    const free = this.workers.find((worker) => !worker.busy && !worker.removed);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    return new Promise<VideoPoolWorker>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.dispatchWaiters();
    });
  }

  private release(worker: VideoPoolWorker): void {
    if (!worker.removed) worker.busy = false;
    this.dispatchWaiters();
  }

  private discard(worker: VideoPoolWorker): void {
    if (worker.removed) return;
    worker.removed = true;
    worker.busy = false;
    const index = this.workers.indexOf(worker);
    if (index >= 0) this.workers.splice(index, 1);
    if (!worker.primary) closeVideoWorker(worker.video);
    this.dispatchWaiters();
  }

  private dispatchWaiters(): void {
    while (this.waiters.length > 0) {
      const free = this.workers.find((worker) => !worker.busy && !worker.removed);
      if (!free) return;
      const waiter = this.waiters.shift()!;
      free.busy = true;
      waiter.resolve(free);
    }
  }
}

export async function captureLocalFrame(
  video: LocalVideo,
  timeMs: number,
  endMs: number,
): Promise<Blob> {
  const rasterizer = videoRasterizer(video);

  let drawTimeMs = timeMs;
  for (;;) {
    await seekTo(video, drawTimeMs);
    rasterizer.draw(video.element);

    // A seek that lands on a black or undecoded frame gets the same second
    // chance the server worker gives it: sample 150 ms later inside the cue.
    const retryAt = retryTimeMs(drawTimeMs, endMs);
    if (retryAt === null || !rasterizer.isBlank()) break;
    drawTimeMs = retryAt;
  }

  return rasterizer.encode();
}

export function closeLocalVideo(video: LocalVideo): void {
  try {
    disposeVideoElement(video.element);
  } finally {
    rasterizerCache.delete(video);
    probeCache.delete(video);
    URL.revokeObjectURL(video.objectUrl);
  }
}

function closeVideoWorker(video: LocalVideo): void {
  try {
    disposeVideoElement(video.element);
  } finally {
    rasterizerCache.delete(video);
    probeCache.delete(video);
  }
}

function disposeVideoElement(element: HTMLVideoElement): void {
  element.pause();
  element.removeAttribute("src");
  element.load();
  element.remove();
}

function videoRasterizer(video: LocalVideo): FrameRasterizer {
  const target = fitWithin(video.width, video.height, MAX_FRAME_EDGE);
  const cached = rasterizerCache.get(video);
  if (cached && cached.width === target.width && cached.height === target.height) {
    return cached.rasterizer;
  }
  const rasterizer = new FrameRasterizer(target.width, target.height);
  rasterizerCache.set(video, { width: target.width, height: target.height, rasterizer });
  return rasterizer;
}

function probeRasterizer(video: LocalVideo): FrameRasterizer {
  const cached = probeCache.get(video);
  if (cached) return cached;
  const rasterizer = new FrameRasterizer(32, 32);
  probeCache.set(video, rasterizer);
  return rasterizer;
}

async function seekTo(video: LocalVideo, timeMs: number): Promise<void> {
  const element = video.element;
  const lastFrame = Math.max(0, video.durationMs / 1_000 - 0.05);
  const target = Math.min(lastFrame, Math.max(0, timeMs / 1_000));

  if (Math.abs(element.currentTime - target) < 0.001) {
    await waitForPresentedFrame(element);
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("The video decoder did not answer the seek in time."));
    }, SEEK_TIMEOUT_MS);
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      element.removeEventListener("seeked", onSeeked);
    };
    element.addEventListener("seeked", onSeeked);
    try {
      element.currentTime = target;
    } catch (error) {
      cleanup();
      reject(error);
    }
  });

  await waitForPresentedFrame(element);
}

async function waitForPresentedFrame(element: HTMLVideoElement): Promise<void> {
  if ("requestVideoFrameCallback" in element) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, FRAME_CALLBACK_TIMEOUT_MS);
      element.requestVideoFrameCallback(() => {
        window.clearTimeout(timer);
        resolve();
      });
    });
    return;
  }
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

function waitForEvent(element: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => finish(new Error(`Timed out waiting for ${event}.`)), timeoutMs);
    const onEvent = () => finish(null);
    const onError = () => finish(new Error("The video element reported a media error."));
    const finish = (error: Error | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      element.removeEventListener(event, onEvent);
      element.removeEventListener("error", onError);
      if (error) reject(error);
      else resolve();
    };
    element.addEventListener(event, onEvent, { once: true });
    element.addEventListener("error", onError, { once: true });
  });
}
