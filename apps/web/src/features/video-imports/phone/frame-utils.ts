export const MAX_FRAME_EDGE = 1_280;
export const WEBP_QUALITY = 0.9;
/**
 * A healthy GOP capture finishes well under this. Keep a stalled decoder from
 * freezing the parallel capture workers for the old 15 second wait.
 */
export const DEFAULT_FRAME_CAPTURE_TIMEOUT_MS = 8_000;

export type FrameCanvas = HTMLCanvasElement | OffscreenCanvas;
export type Frame2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type FrameSource = CanvasImageSource | VideoFrame;

export type PlannedFrameCapture = {
  sampleTimeMs: number;
  endMs: number;
};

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

export function createFrameCanvas(width: number, height: number): FrameCanvas {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function getFrameContext(
  canvas: FrameCanvas,
  alpha = false,
  willReadFrequently = false,
): Frame2DContext | null {
  return canvas.getContext("2d", { alpha, willReadFrequently });
}

export async function encodeFrameWebp(canvas: FrameCanvas): Promise<Blob> {
  let blob: Blob | null;
  if ("convertToBlob" in canvas) {
    blob = await canvas.convertToBlob({ type: "image/webp", quality: WEBP_QUALITY });
  } else {
    blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", WEBP_QUALITY);
    });
  }
  if (!blob || blob.size === 0 || (blob.type && blob.type !== "image/webp")) {
    throw new Error("The browser could not encode the frame as WebP.");
  }
  return blob;
}

/**
 * Reusable full-size canvas plus a tiny probe canvas. Reading 32×32 pixels from
 * the probe is much cheaper than copying a full 1280×720 frame back to JS, and
 * keeping both contexts alive avoids allocating them for every cue.
 */
export class FrameRasterizer {
  readonly canvas: FrameCanvas;
  private readonly context: Frame2DContext;
  private readonly probe: FrameCanvas;
  private readonly probeContext: Frame2DContext;

  constructor(readonly width: number, readonly height: number) {
    this.canvas = createFrameCanvas(width, height);
    const context = getFrameContext(this.canvas, false);
    if (!context) throw new Error("The browser could not create a canvas for the frame.");
    this.context = context;

    this.probe = createFrameCanvas(32, 32);
    const probeContext = getFrameContext(this.probe, false, true);
    if (!probeContext) throw new Error("The browser could not create a probe canvas for the frame.");
    this.probeContext = probeContext;
  }

  draw(source: FrameSource): void {
    this.context.drawImage(source, 0, 0, this.width, this.height);
  }

  isBlank(): boolean {
    this.probeContext.drawImage(this.canvas, 0, 0, 32, 32);
    return isBlankFrame(this.probeContext.getImageData(0, 0, 32, 32).data);
  }

  async encode(): Promise<Blob> {
    return encodeFrameWebp(this.canvas);
  }
}
