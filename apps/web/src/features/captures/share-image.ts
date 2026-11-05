type ShareNavigator = Navigator & {
  share?: (data: { files: File[] }) => Promise<void>;
  canShare?: (data: { files: File[] }) => boolean;
};

export function extensionForImageMimeType(mimeType: string | null | undefined): string {
  switch (mimeType?.toLowerCase().split(";")[0]?.trim()) {
    case "image/jpeg": return "jpg";
    case "image/png": return "png";
    case "image/webp": return "webp";
    default: return "webp";
  }
}

export function shareImageFilename(captureId: string, mimeType: string | null | undefined): string {
  return `wordkeep-capture-${captureId}.${extensionForImageMimeType(mimeType)}`;
}

export async function fetchCaptureImageFile(captureId: string, mimeType: string | null | undefined, frameId?: string | null): Promise<File> {
  const path = frameId
    ? `/api/v1/captures/${captureId}/frames/${frameId}/image`
    : `/api/v1/captures/${captureId}/image`;
  const response = await fetch(path, { credentials: "include" });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message ?? "The image could not be loaded.");
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error("The image could not be loaded.");
  const type = blob.type.startsWith("image/") ? blob.type : (mimeType ?? "image/webp");
  return new File([blob], shareImageFilename(captureId, type), { type });
}

export function fileShareSupport(file: File): "shareable" | "download-only" {
  const navigatorWithShare = navigator as ShareNavigator;
  if (typeof navigatorWithShare.share !== "function") return "download-only";
  if (typeof navigatorWithShare.canShare === "function") {
    try {
      if (!navigatorWithShare.canShare({ files: [file] })) return "download-only";
    } catch {
      return "download-only";
    }
  }
  return "shareable";
}

export async function shareImageFile(file: File): Promise<"shared" | "dismissed"> {
  const navigatorWithShare = navigator as ShareNavigator;
  if (typeof navigatorWithShare.share !== "function") throw new Error("Sharing is not supported here.");
  try {
    await navigatorWithShare.share({ files: [file] });
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "dismissed";
    throw error;
  }
}

export function downloadImageFile(file: File): void {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
