function padded(value: number): string {
  return value.toString().padStart(2, "0");
}

export function captureObjectKey(captureId: string, date = new Date()): string {
  return `captures/${date.getUTCFullYear()}/${padded(date.getUTCMonth() + 1)}/${captureId}/display.webp`;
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
