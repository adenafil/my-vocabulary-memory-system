import type { Capture, CaptureFrame } from "@/types/api";

/** One image the fullscreen viewer can show. `frameId` is null for a list-only capture. */
export type ViewerImageSlot = {
  frameId: string | null;
  imageUrl: string;
};

/**
 * The image-only slides for a capture. A merged capture skips image-less
 * frames; an unmerged detail or list row falls back to its single display URL.
 */
export function resolveViewerImageSlots(capture: Capture | null | undefined): ViewerImageSlot[] {
  if (!capture || capture.kind !== "image") return [];
  const frames = capture.frames ?? [];
  const withImages = frames
    .filter((frame): frame is CaptureFrame & { imageUrl: string } => typeof frame.imageUrl === "string" && frame.imageUrl.length > 0)
    .map(frame => ({ frameId: frame.id, imageUrl: frame.imageUrl }));
  if (withImages.length > 0) return withImages;
  return capture.imageUrl ? [{ frameId: null, imageUrl: capture.imageUrl }] : [];
}

export function captureHasViewerImage(capture: Capture | null | undefined): boolean {
  return resolveViewerImageSlots(capture).length > 0;
}

/**
 * The viewer opens on the deep-linked frame, otherwise the primary frame,
 * otherwise the first image the capture has.
 */
export function activeViewerSlotIndex(slots: ViewerImageSlot[], frames: readonly CaptureFrame[] | undefined, activeFrameId: string | null): number {
  if (slots.length === 0) return -1;
  if (activeFrameId) {
    const selected = slots.findIndex(slot => slot.frameId === activeFrameId);
    if (selected >= 0) return selected;
  }
  const primaryId = frames?.find(frame => frame.isPrimary)?.id;
  if (primaryId) {
    const primary = slots.findIndex(slot => slot.frameId === primaryId);
    if (primary >= 0) return primary;
  }
  return 0;
}

/** Nearest image-bearing capture in the active list, skipping text/moment rows. */
export function findAdjacentImageCapture(items: readonly Capture[], fromIndex: number, step: 1 | -1): Capture | null {
  if (fromIndex < 0) return null;
  for (let index = fromIndex + step; index >= 0 && index < items.length; index += step) {
    const candidate = items[index];
    if (candidate && captureHasViewerImage(candidate)) return candidate;
  }
  return null;
}
