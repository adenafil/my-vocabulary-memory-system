/** Where the floating capture action rail remembers its docked position. */
export const CAPTURE_ACTION_RAIL_STORAGE_KEY = "wordkeep-capture-actions-dock.v1";
/** Whether the desktop capture action rail is expanded or folded to its tab. */
export const CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY = "wordkeep-capture-actions-open.v1";

export const CAPTURE_ACTION_RAIL_MARGIN = 8;
export const CAPTURE_ACTION_RAIL_KEYBOARD_STEP = 0.1;
export const CAPTURE_ACTION_RAIL_DRAG_THRESHOLD = 8;
export const CAPTURE_ACTION_RAIL_CLICK_SUPPRESSION_MS = 350;

export type CaptureActionRailSide = "left" | "right";

export type CaptureActionRailDock = {
  side: CaptureActionRailSide;
  /** Vertical travel fraction: 0 is the top edge, 1 is the bottom edge. */
  y: number;
};

export const DEFAULT_CAPTURE_ACTION_RAIL_DOCK: CaptureActionRailDock = { side: "right", y: 0.5 };

export function clampRailFraction(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CAPTURE_ACTION_RAIL_DOCK.y;
  return Math.min(1, Math.max(0, value));
}

export function parseCaptureActionRailDock(raw: string | null | undefined): CaptureActionRailDock {
  if (!raw) return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
    const candidate = parsed as { side?: unknown; y?: unknown };
    if (candidate.side !== "left" && candidate.side !== "right") return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
    if (typeof candidate.y !== "number") return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
    return { side: candidate.side, y: clampRailFraction(candidate.y) };
  } catch {
    return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
  }
}

export function readCaptureActionRailDock(): CaptureActionRailDock {
  if (typeof window === "undefined") return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
  try {
    return parseCaptureActionRailDock(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY));
  } catch {
    // Blocked storage (private mode, embedded webviews) keeps the default dock.
    return DEFAULT_CAPTURE_ACTION_RAIL_DOCK;
  }
}

export function writeCaptureActionRailDock(dock: CaptureActionRailDock): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_STORAGE_KEY, JSON.stringify({
      side: dock.side === "left" ? "left" : "right",
      y: clampRailFraction(dock.y),
    }));
  } catch {
    // The dock still applies for this page view when storage refuses the write.
  }
}

export function parseCaptureActionRailOpen(raw: string | null | undefined): boolean {
  return raw !== "closed" && raw !== "false";
}

export function readCaptureActionRailOpen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return parseCaptureActionRailOpen(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY));
  } catch {
    // Blocked storage keeps the desktop rail expanded.
    return true;
  }
}

export function writeCaptureActionRailOpen(open: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY, open ? "open" : "closed");
  } catch {
    // The rail still toggles for this page view when storage refuses the write.
  }
}

export function railTravelBounds(viewportHeight: number, railHeight: number, margin = CAPTURE_ACTION_RAIL_MARGIN) {
  const minTop = margin;
  const maxTop = Math.max(minTop, viewportHeight - Math.max(0, railHeight) - margin);
  return { minTop, maxTop };
}

export function railTopFromFraction(y: number, viewportHeight: number, railHeight: number, margin = CAPTURE_ACTION_RAIL_MARGIN): number {
  const { minTop, maxTop } = railTravelBounds(viewportHeight, railHeight, margin);
  return minTop + clampRailFraction(y) * (maxTop - minTop);
}

export function railFractionFromTop(top: number, viewportHeight: number, railHeight: number, margin = CAPTURE_ACTION_RAIL_MARGIN): number {
  const { minTop, maxTop } = railTravelBounds(viewportHeight, railHeight, margin);
  if (maxTop <= minTop) return DEFAULT_CAPTURE_ACTION_RAIL_DOCK.y;
  return clampRailFraction((top - minTop) / (maxTop - minTop));
}

export function clampRailCoordinate(value: number, size: number, viewportSize: number, margin = CAPTURE_ACTION_RAIL_MARGIN): number {
  const max = Math.max(margin, viewportSize - Math.max(0, size) - margin);
  return Math.min(max, Math.max(margin, value));
}

/** Nearest side wins; a release exactly on the centre line falls toward the right. */
export function snapCaptureActionRailSide(left: number, width: number, viewportWidth: number): CaptureActionRailSide {
  return left + width / 2 < viewportWidth / 2 ? "left" : "right";
}

export function railDockX(side: CaptureActionRailSide, railWidth: number, viewportWidth: number, margin = CAPTURE_ACTION_RAIL_MARGIN): number {
  return side === "left"
    ? margin
    : Math.max(margin, viewportWidth - Math.max(0, railWidth) - margin);
}
