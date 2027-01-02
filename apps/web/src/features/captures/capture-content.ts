import { ApiError } from "@/lib/api-client";
import type { Capture } from "@/types/api";

/** Message shown when a text capture with saved text would be saved empty. */
export const TEXT_CONTENT_EMPTY_ERROR = "Enter replacement text, or use Clear content to remove the saved passage.";

/** Copy shown for merged captures, which must be split before content changes. */
export const MERGED_CONTENT_LOCKED_MESSAGE = "Split before replacing or clearing content";

type ContentCapture = Pick<Capture, "kind" | "textContent" | "imageUrl"> & { hasContent?: boolean | undefined };

/** Whether a capture currently holds image or text content. Older cached payloads omit `hasContent`. */
export function captureHasContent(capture: ContentCapture): boolean {
  if (capture.hasContent === false) return false;
  if (capture.kind === "text") return Boolean(capture.textContent?.trim());
  if (capture.kind === "image") return Boolean(capture.imageUrl);
  return false;
}

/** Merged captures are excluded from in-place content replacement and clearing. */
export function isMergedCapture(capture: Pick<Capture, "kind" | "frameCount" | "frames">): boolean {
  const frames = capture.kind === "text" ? [] : capture.frames ?? [];
  return (capture.frameCount ?? 0) > 1 || frames.length > 1;
}

/** Content lifecycle support: raw moments are unsupported, merged captures must be split first. */
export function captureContentSupport(capture: Pick<Capture, "kind" | "frameCount" | "frames">): "supported" | "unsupported" | "merged" {
  if (capture.kind === "moment") return "unsupported";
  if (isMergedCapture(capture)) return "merged";
  return "supported";
}

/**
 * Builds the textContent portion of a capture PATCH. Empty text is never sent
 * through PATCH: an empty replacement for saved text is blocked, while a
 * cleared capture may save other fields without refilling its text.
 */
export function textContentPatch(
  capture: Pick<Capture, "kind" | "textContent" | "imageUrl"> & { hasContent?: boolean | undefined },
  value: string,
): { patch: { textContent?: string }; error?: undefined } | { patch?: undefined; error: string } {
  if (capture.kind !== "text") return { patch: {} };
  if (!value.trim()) {
    if (captureHasContent(capture)) return { error: TEXT_CONTENT_EMPTY_ERROR };
    return { patch: {} };
  }
  return { patch: { textContent: value } };
}

/** Extracts the existing capture id from a duplicate-image error's details. */
export function duplicateCaptureIdFromError(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "DUPLICATE_CAPTURE") return null;
  const detail = error.details?.find(item => item.path === "captureId");
  return detail?.message?.trim() || null;
}
