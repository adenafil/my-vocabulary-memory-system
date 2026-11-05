function padded(value: number): string {
  return value.toString().padStart(2, "0");
}

export function captureObjectKey(captureId: string, date = new Date()): string {
  return `captures/${date.getUTCFullYear()}/${padded(date.getUTCMonth() + 1)}/${captureId}/display.webp`;
}

/**
 * Frame renders are scoped to the attempt that requested them, so overlapping
 * workers never share an object key. A late worker that loses its claim can
 * then only delete its own render, never a frame another attempt completed.
 */
export function captureFrameObjectKey(
  captureId: string,
  frameAttemptId: string,
  date = new Date(),
): string {
  return `captures/${date.getUTCFullYear()}/${padded(date.getUTCMonth() + 1)}/${captureId}/frame-${frameAttemptId}.webp`;
}

/**
 * Derives the object key for a re-processed media version without touching
 * the original key, so a failed migration never leaves a dangling reference.
 * `display.webp` becomes `display-v2.webp`.
 */
export function versionedObjectKey(objectKey: string, version: number): string {
  if (version <= 1) return objectKey;
  if (objectKey.endsWith(".webp")) return `${objectKey.slice(0, -".webp".length)}-v${version}.webp`;
  return `${objectKey}-v${version}`;
}
