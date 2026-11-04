/** Which media mode an image capture opens with. Device-local, like the skin. */
export const CAPTURE_MEDIA_VIEW_STORAGE_KEY = "wordkeep-capture-media-view";

export type CaptureMediaView = "image" | "video";

export const DEFAULT_CAPTURE_MEDIA_VIEW: CaptureMediaView = "image";

export function readCaptureMediaViewPreference(): CaptureMediaView {
  if (typeof window === "undefined") return DEFAULT_CAPTURE_MEDIA_VIEW;
  try {
    return window.localStorage.getItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY) === "video"
      ? "video"
      : DEFAULT_CAPTURE_MEDIA_VIEW;
  } catch {
    // Blocked storage (private mode, embedded webviews) leaves the image first.
    return DEFAULT_CAPTURE_MEDIA_VIEW;
  }
}

export function writeCaptureMediaViewPreference(view: CaptureMediaView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY, view);
  } catch {
    // The switch still works for this page view when storage is blocked.
  }
}
