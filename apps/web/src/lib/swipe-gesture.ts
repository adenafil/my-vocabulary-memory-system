/** Constants and helpers shared by touch-driven swipe gestures. */

export type SwipeSample = { x: number; at: number };

export const SWIPE_EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
export const SWIPE_CLICK_SUPPRESSION_MS = 350;
export const SWIPE_SPRING_BACK_MS = 200;
export const SWIPE_DISMISS_MS = 180;
export const SWIPE_AXIS_LOCK_DISTANCE = 16;
export const SWIPE_AXIS_LOCK_RATIO = 2;
export const SWIPE_MOVE_TOLERANCE = 8;
export const SWIPE_VELOCITY_WINDOW_MS = 120;
export const SWIPE_FLICK_MIN_DISTANCE = 24;
// Safari's back gesture starts at the left edge; leave it alone in browser tabs.
export const SWIPE_LEFT_EDGE_GUARD = 20;
export const SWIPE_TEXT_ENTRY_SELECTOR = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='slider']";
export const SWIPE_IGNORE_SELECTOR = "[data-sheet-drag-ignore]";

export function findTouch(touches: TouchList, identifier: number) {
  for (let index = 0; index < touches.length; index += 1) {
    const touch = touches[index];
    if (touch?.identifier === identifier) return touch;
  }
  return null;
}

export function readWidth(element: HTMLElement | null) {
  const measured = element?.getBoundingClientRect().width ?? 0;
  return measured > 0 ? measured : window.innerWidth;
}

export function releaseVelocity(samples: SwipeSample[], endX: number, endAt: number) {
  const cutoff = endAt - SWIPE_VELOCITY_WINDOW_MS;
  const recent = samples.filter(sample => sample.at >= cutoff);
  recent.push({ x: endX, at: endAt });
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const elapsed = last.at - first.at;
  return elapsed > 0 ? (last.x - first.x) / elapsed : 0;
}

/** Walk up from the touch target until the root (or the document) looking for
 *  an element that scrolls sideways, so its own swipe is never hijacked. */
export function startsInHorizontalScroller(target: Element, root: Element | null = null) {
  let element: Element | null = target;
  while (element && element !== root) {
    if (element instanceof HTMLElement) {
      const overflowX = window.getComputedStyle(element).overflowX;
      if ((overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth + 1) return true;
    }
    element = element.parentElement;
  }
  return false;
}

export function cancelRunningAnimations(element: HTMLElement | null) {
  if (!element || typeof element.getAnimations !== "function") return;
  element.getAnimations().forEach(animation => animation.cancel());
}
