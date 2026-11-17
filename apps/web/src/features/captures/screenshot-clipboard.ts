/**
 * A long edge of 1280 px keeps subtitle text readable while cutting vision
 * tokens. Claude's standard tier bills a 1920x1080 frame at 1,560 tokens; the
 * same frame at 1280x720 is 1,196. High-resolution tiers save even more, and
 * Gemini 2.x drops from six tiles to two. Larger images are never enlarged.
 */
export const SCREENSHOT_MAX_LONG_EDGE = 1280;

export type ScreenshotSize = { width: number; height: number };

export function fitScreenshotSize(
  width: number,
  height: number,
  maxLongEdge = SCREENSHOT_MAX_LONG_EDGE,
): ScreenshotSize {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("The screenshot has no usable dimensions.");
  }
  const scale = Math.min(1, maxLongEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Chat UIs only accept an image on the clipboard as PNG, and some browsers do
 * not expose the image write API at all. Callers fall back to the prompt-only
 * path when this is false.
 */
export function canCopyScreenshotToClipboard(): boolean {
  if (typeof navigator === "undefined" || typeof ClipboardItem === "undefined") return false;
  if (typeof navigator.clipboard?.write !== "function") return false;
  if (typeof ClipboardItem.supports === "function") return ClipboardItem.supports("image/png");
  return true;
}

/**
 * Writes the screenshot to the clipboard. Call this synchronously inside the
 * click handler and pass a promise for the PNG bytes: browsers that require
 * transient user activation reject a write that happens after an awaited
 * fetch, but accept a promise stored inside ClipboardItem.
 */
export function copyScreenshotToClipboard(png: Promise<Blob>): Promise<void> {
  if (!canCopyScreenshotToClipboard()) {
    return Promise.reject(new Error("Copying an image to the clipboard is not supported here."));
  }
  return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/**
 * Decodes the capture image, shrinks it to the token-friendly long edge, and
 * re-encodes it as lossless PNG so the chat UI can accept the clipboard item.
 */
export async function prepareScreenshotImage(
  source: Blob,
  maxLongEdge = SCREENSHOT_MAX_LONG_EDGE,
): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  try {
    const size = fitScreenshotSize(bitmap.width, bitmap.height, maxLongEdge);
    if (size.width === bitmap.width && size.height === bitmap.height && source.type === "image/png") {
      return source;
    }

    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The screenshot could not be prepared.");
    context.drawImage(bitmap, 0, 0, size.width, size.height);

    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("The screenshot could not be prepared.");
    return png;
  } finally {
    bitmap.close();
  }
}
