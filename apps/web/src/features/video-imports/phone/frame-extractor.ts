const METADATA_TIMEOUT_MS = 15_000;
const SEEK_TIMEOUT_MS = 15_000;
const FRAME_CALLBACK_TIMEOUT_MS = 1_500;
const MAX_FRAME_EDGE = 1_280;
const WEBP_QUALITY = 0.9;

export type LocalVideo = {
  element: HTMLVideoElement;
  objectUrl: string;
  durationMs: number;
  width: number;
  height: number;
};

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
      const blank = isBlankFrame(readProbePixels(video));
      if (!blank) return;
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(
    "This device's browser cannot decode this file. Try the Termux importer or convert it to MP4 (H.264/AAC).",
    { cause: lastError },
  );
}

export async function captureLocalFrame(
  video: LocalVideo,
  timeMs: number,
  endMs: number,
): Promise<Blob> {
  const target = fitWithin(video.width, video.height, MAX_FRAME_EDGE);
  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("The browser could not create a canvas for the frame.");

  let drawTimeMs = timeMs;
  for (;;) {
    await seekTo(video, drawTimeMs);
    context.drawImage(video.element, 0, 0, target.width, target.height);

    // A seek that lands on a black or undecoded frame gets the same second
    // chance the server worker gives it: sample 150 ms later inside the cue.
    const retryAt = retryTimeMs(drawTimeMs, endMs);
    if (retryAt === null || !isBlankFrame(readCanvasPixels(canvas))) break;
    drawTimeMs = retryAt;
  }

  const blob = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);
  if (!blob) throw new Error("The browser could not encode the frame as WebP.");
  return blob;
}

export function closeLocalVideo(video: LocalVideo): void {
  try {
    video.element.pause();
    video.element.removeAttribute("src");
    video.element.load();
    video.element.remove();
  } finally {
    URL.revokeObjectURL(video.objectUrl);
  }
}

/** Same retry window the Termux importer uses when a seek lands badly. */
export function retryTimeMs(sampleTimeMs: number, endMs: number): number | null {
  const next = Math.min(endMs - 50, sampleTimeMs + 150);
  return next > sampleTimeMs ? next : null;
}

export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** A fully black or transparent probe frame means the decoder did not deliver. */
export function isBlankFrame(data: Uint8ClampedArray): boolean {
  let luminanceSum = 0;
  let luminanceSquaredSum = 0;
  let alphaSum = 0;
  const pixels = Math.floor(data.length / 4);
  if (pixels === 0) return true;

  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3] ?? 0;
    const luminance = 0.2126 * (data[index] ?? 0)
      + 0.7152 * (data[index + 1] ?? 0)
      + 0.0722 * (data[index + 2] ?? 0);
    alphaSum += alpha;
    luminanceSum += luminance;
    luminanceSquaredSum += luminance * luminance;
  }

  const average = luminanceSum / pixels;
  const variance = Math.max(0, luminanceSquaredSum / pixels - average * average);
  const averageAlpha = alphaSum / pixels;
  return averageAlpha < 8 || (average < 6 && variance < 4);
}

function readProbePixels(video: LocalVideo): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return new Uint8ClampedArray();
  context.drawImage(video.element, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

function readCanvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const probe = document.createElement("canvas");
  probe.width = 32;
  probe.height = 32;
  const context = probe.getContext("2d", { alpha: false });
  if (!context) return new Uint8ClampedArray();
  context.drawImage(canvas, 0, 0, probe.width, probe.height);
  return context.getImageData(0, 0, probe.width, probe.height).data;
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

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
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
