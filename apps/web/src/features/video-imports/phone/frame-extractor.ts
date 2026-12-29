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
  for (const textTrack of element.textTracks) {
    textTrack.mode = "disabled";
  }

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

  const maxWebCodecsFailures = 2;
  let activeWebCodecs = webCodecs;
  let consecutiveWebCodecsFailures = 0;
  let captureTail: Promise<unknown> = Promise.resolve();

  function disableWebCodecs(): void {
    const source = activeWebCodecs;
    activeWebCodecs = null;
    source?.close();
  }

  return {
    capture(timeMs: number, endMs: number): Promise<Blob> {
      // <video> seeks share one media element, and the WebCodecs decoder is
      // sequential too. Queue captures while uploads run in parallel.
      const run = captureTail.then(async () => {
        if (activeWebCodecs && consecutiveWebCodecsFailures < maxWebCodecsFailures) {
          try {
            const blob = await activeWebCodecs.capture(timeMs, endMs);
            consecutiveWebCodecsFailures = 0;
            return blob;
          } catch (error) {
            if (isFrameCaptureTimeoutError(error)) {
              // A hung decoder will not recover; never spend 15s per cue on
              // it. Drop WebCodecs for the rest of the run and seek <video>.
              consecutiveWebCodecsFailures = maxWebCodecsFailures;
              disableWebCodecs();
            } else if (!isFrameUnavailableError(error)) {
              consecutiveWebCodecsFailures += 1;
              if (consecutiveWebCodecsFailures >= maxWebCodecsFailures) disableWebCodecs();
            }
            if (import.meta.env.DEV) {
              console.warn(
                "[frame-extractor] WebCodecs frame failed; falling back to <video> seek.",
                error,
              );
            }
          }
        }
        return captureLocalFrame(video, timeMs, endMs);
      });
      captureTail = run.then(() => undefined, () => undefined);
      return run;
    },
    close() {
      disableWebCodecs();
    },
  };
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
  rasterizerCache.delete(video);
  probeCache.delete(video);
  try {
    video.element.pause();
    video.element.removeAttribute("src");
    video.element.load();
    video.element.remove();
  } finally {
    URL.revokeObjectURL(video.objectUrl);
  }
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
