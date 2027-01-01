import type { CaptureFrame } from "@/types/api";

type FrameIdentity = Pick<CaptureFrame, "id" | "isPrimary">;

/**
 * Picks the frame an encounter should show: its resolved frame when present,
 * then the primary frame, then the first frame.
 */
export function selectEncounterFrame<T extends FrameIdentity>(
  frames: readonly T[] | undefined,
  frameId: string | null | undefined,
): T | null {
  const available = frames ?? [];
  if (frameId) {
    const match = available.find((frame) => frame.id === frameId);
    if (match) return match;
  }
  return available.find((frame) => frame.isPrimary) ?? available[0] ?? null;
}

/** Same selection as {@link selectEncounterFrame}, as an index (0 when empty). */
export function selectEncounterFrameIndex(
  frames: readonly FrameIdentity[] | undefined,
  frameId: string | null | undefined,
): number {
  const available = frames ?? [];
  if (frameId) {
    const match = available.findIndex((frame) => frame.id === frameId);
    if (match >= 0) return match;
  }
  const primary = available.findIndex((frame) => frame.isPrimary);
  return primary >= 0 ? primary : 0;
}
