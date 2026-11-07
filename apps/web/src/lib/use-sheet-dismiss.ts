import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

type SheetDismissOptions = {
  overlayRef: RefObject<HTMLElement | null>;
  onDismiss: () => void;
};

type Gesture = {
  touchId: number;
  startX: number;
  startY: number;
  axis: "pending" | "horizontal" | "vertical";
  offset: number;
  dragged: boolean;
  samples: Array<{ x: number; at: number }>;
};

const MOBILE_QUERY = "(max-width: 639px)";
const TEXT_ENTRY_SELECTOR = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='slider']";
const IGNORE_SELECTOR = "[data-sheet-drag-ignore]";
// Safari's back gesture starts at the left edge; leave it alone in browser tabs.
const LEFT_EDGE_GUARD = 20;
const DISMISS_FRACTION = 0.3;
const DISMISS_MIN_DISTANCE = 56;
const FLICK_MIN_DISTANCE = 24;
const DISMISS_VELOCITY = 0.55;
// A scroll often starts with a small sideways drift as the thumb rolls. Wait
// for a clearly horizontal move before taking the gesture over from the browser.
const AXIS_LOCK_DISTANCE = 16;
const AXIS_LOCK_RATIO = 2;
const MOVE_TOLERANCE = 8;
const CLICK_SUPPRESSION_MS = 350;
const SPRING_BACK_MS = 200;
const DISMISS_MS = 180;
// A refused close (for example the phone-import confirmation) keeps the sheet
// mounted; give React a beat to commit before springing it back into view.
const DISMISS_SETTLE_MS = 90;
const VELOCITY_WINDOW_MS = 120;
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * A swipe-right dismissal for the mobile full-screen sheet. The gesture only
 * arms below `sm` and never takes over a vertical scroll, a text field, or a
 * nested horizontal scroller. A diagonal drag stays a scroll unless it is
 * clearly horizontal. The sheet follows the finger, then either slides out and
 * closes or springs back. Listeners are native and non-passive so the browser
 * does not claim a horizontal drag as a scroll.
 */
export function useSheetDismiss({ overlayRef, onDismiss }: SheetDismissOptions) {
  const contentRef = useRef<HTMLElement | null>(null);
  const [mountedNode, setMountedNode] = useState<HTMLElement | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const dismissing = useRef(false);
  const suppressClick = useRef(false);
  const clickTimer = useRef<number | null>(null);
  const dismissTimer = useRef<number | null>(null);
  const settleTimer = useRef<number | null>(null);
  const springBackCleanup = useRef<(() => void) | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const clearClickTimer = () => {
    if (clickTimer.current === null) return;
    window.clearTimeout(clickTimer.current);
    clickTimer.current = null;
  };

  const cancelSpringBack = () => {
    springBackCleanup.current?.();
    springBackCleanup.current = null;
  };

  const resetInteraction = () => {
    gesture.current = null;
    dismissing.current = false;
    suppressClick.current = false;
    clearClickTimer();
    if (dismissTimer.current !== null) {
      window.clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    cancelSpringBack();
  };

  useEffect(() => () => resetInteraction(), []);

  const dismissSheet = (width: number) => {
    dismissing.current = true;
    cancelSpringBack();
    const content = contentRef.current;
    const overlay = overlayRef.current;
    if (content) {
      content.style.willChange = "transform";
      content.style.transition = `transform ${DISMISS_MS}ms ${EASE_OUT}`;
      content.style.transform = `translate3d(${Math.max(width, 1)}px, 0, 0)`;
    }
    if (overlay) {
      overlay.style.transition = `opacity ${DISMISS_MS}ms ease-out`;
      overlay.style.opacity = "0";
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (dismissTimer.current !== null) {
        window.clearTimeout(dismissTimer.current);
        dismissTimer.current = null;
      }
      content?.removeEventListener("transitionend", onTransitionEnd);
      // Any click from the gesture itself has already fired by now. The close
      // request is programmatic, so it must not be swallowed by the drag.
      suppressClick.current = false;
      clearClickTimer();
      onDismissRef.current();
      settleTimer.current = window.setTimeout(() => {
        settleTimer.current = null;
        const current = contentRef.current;
        if (!current || current.dataset.state !== "open") return;
        // The owner refused the close (a confirmation, a pending import).
        dismissing.current = false;
        springBack();
      }, DISMISS_SETTLE_MS);
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === content && event.propertyName === "transform") finish();
    };
    content?.addEventListener("transitionend", onTransitionEnd);
    dismissTimer.current = window.setTimeout(finish, DISMISS_MS + 60);
  };

  const springBack = () => {
    const content = contentRef.current;
    const overlay = overlayRef.current;
    if (!content) return;
    cancelSpringBack();
    content.style.willChange = "transform";
    content.style.transition = `transform ${SPRING_BACK_MS}ms ${EASE_OUT}`;
    content.style.transform = "translate3d(0px, 0, 0)";
    if (overlay) {
      overlay.style.transition = `opacity ${SPRING_BACK_MS}ms ease-out`;
      overlay.style.opacity = "1";
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      springBackCleanup.current = null;
      content.style.transition = "";
      content.style.transform = "";
      content.style.willChange = "";
      if (overlay) {
        overlay.style.transition = "";
        overlay.style.opacity = "";
      }
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === content && event.propertyName === "transform") finish();
    };
    const timer = window.setTimeout(finish, SPRING_BACK_MS + 60);
    const cleanup = () => {
      window.clearTimeout(timer);
      content.removeEventListener("transitionend", onTransitionEnd);
    };
    content.addEventListener("transitionend", onTransitionEnd);
    springBackCleanup.current = cleanup;
  };

  useEffect(() => {
    if (!mountedNode) return;
    resetInteraction();

    const onTouchStart = (event: TouchEvent) => {
      if (dismissing.current) return;
      if (event.touches.length !== 1) return;
      if (typeof window.matchMedia !== "function" || !window.matchMedia(MOBILE_QUERY).matches) return;
      const touch = event.touches[0]!;
      if (touch.clientX < LEFT_EDGE_GUARD) return;
      const target = event.target;
      if (target instanceof Element) {
        if (target.closest(TEXT_ENTRY_SELECTOR) || target.closest(IGNORE_SELECTOR)) return;
        if (startsInHorizontalScroller(target, mountedNode)) return;
      }
      cancelSpringBack();
      gesture.current = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        axis: "pending",
        offset: 0,
        dragged: false,
        samples: [{ x: touch.clientX, at: performance.now() }],
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      const current = gesture.current;
      if (!current || dismissing.current) return;
      if (event.touches.length !== 1) {
        const wasDragged = current.dragged;
        gesture.current = null;
        if (wasDragged) springBack();
        return;
      }
      const touch = findTouch(event.touches, current.touchId);
      if (!touch) return;
      const dx = touch.clientX - current.startX;
      const dy = touch.clientY - current.startY;
      if (current.axis === "pending") {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_DISTANCE) return;
        if (Math.abs(dx) > Math.abs(dy) * AXIS_LOCK_RATIO) {
          current.axis = "horizontal";
          cancelRunningAnimations(contentRef.current);
          cancelRunningAnimations(overlayRef.current);
        } else {
          current.axis = "vertical";
          return;
        }
      }
      // Once the gesture is a scroll, it stays a scroll: never let a later
      // sideways drift nudge the sheet or steal the gesture from the browser.
      if (current.axis !== "horizontal") return;
      if (event.cancelable) event.preventDefault();

      const offset = Math.max(0, dx);
      current.offset = offset;
      if (offset > MOVE_TOLERANCE) current.dragged = true;
      const now = performance.now();
      current.samples.push({ x: touch.clientX, at: now });
      while (current.samples.length > 1 && now - current.samples[0]!.at > VELOCITY_WINDOW_MS) current.samples.shift();

      const content = contentRef.current;
      const overlay = overlayRef.current;
      if (content) {
        content.style.transition = "none";
        content.style.transform = `translate3d(${offset}px, 0, 0)`;
      }
      if (overlay) {
        const width = Math.max(readWidth(content), 1);
        overlay.style.opacity = String(Math.max(0, 1 - offset / width));
      }
    };

    const onTouchEnd = (event: TouchEvent) => {
      const current = gesture.current;
      if (!current) return;
      const touch = findTouch(event.changedTouches, current.touchId);
      if (!touch) return;
      if (current.axis !== "horizontal") {
        gesture.current = null;
        return;
      }
      const now = performance.now();
      const offset = Math.max(0, touch.clientX - current.startX);
      const velocity = releaseVelocity(current.samples, touch.clientX, now);
      const width = readWidth(contentRef.current);
      const shouldDismiss = shouldDismissSheet(offset, width, velocity);
      // The finger may have returned near the start after moving the sheet. Use
      // the peak drag so the sheet still springs back instead of staying offset.
      const dragged = current.dragged;
      gesture.current = null;
      if (!dragged) return;

      if (shouldDismiss) dismissSheet(width);
      else springBack();

      suppressClick.current = true;
      clearClickTimer();
      clickTimer.current = window.setTimeout(() => {
        clickTimer.current = null;
        suppressClick.current = false;
      }, CLICK_SUPPRESSION_MS);
    };

    const onTouchCancel = () => {
      const current = gesture.current;
      gesture.current = null;
      if (current?.dragged) springBack();
    };

    // A drag must not also press the control where the finger landed.
    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      clearClickTimer();
      event.preventDefault();
      event.stopPropagation();
    };

    mountedNode.addEventListener("touchstart", onTouchStart, { passive: true });
    mountedNode.addEventListener("touchmove", onTouchMove, { passive: false });
    mountedNode.addEventListener("touchend", onTouchEnd);
    mountedNode.addEventListener("touchcancel", onTouchCancel);
    mountedNode.addEventListener("click", onClickCapture, true);
    return () => {
      mountedNode.removeEventListener("touchstart", onTouchStart);
      mountedNode.removeEventListener("touchmove", onTouchMove);
      mountedNode.removeEventListener("touchend", onTouchEnd);
      mountedNode.removeEventListener("touchcancel", onTouchCancel);
      mountedNode.removeEventListener("click", onClickCapture, true);
      resetInteraction();
    };
  }, [mountedNode]);

  const setContentNode = useCallback((node: HTMLElement | null) => {
    contentRef.current = node;
    setMountedNode(node);
  }, []);

  return { setContentNode };
}

/** Distance, or a short but fast flick, dismisses the sheet. */
export function shouldDismissSheet(offset: number, width: number, velocity: number) {
  if (offset < FLICK_MIN_DISTANCE) return false;
  const distanceThreshold = Math.max(DISMISS_MIN_DISTANCE, width * DISMISS_FRACTION);
  return offset >= distanceThreshold || velocity >= DISMISS_VELOCITY;
}

function findTouch(touches: TouchList, identifier: number) {
  for (let index = 0; index < touches.length; index += 1) {
    const touch = touches[index];
    if (touch?.identifier === identifier) return touch;
  }
  return null;
}

function readWidth(element: HTMLElement | null) {
  const measured = element?.getBoundingClientRect().width ?? 0;
  return measured > 0 ? measured : window.innerWidth;
}

function releaseVelocity(samples: Gesture["samples"], endX: number, endAt: number) {
  const cutoff = endAt - VELOCITY_WINDOW_MS;
  const recent = samples.filter((sample) => sample.at >= cutoff);
  recent.push({ x: endX, at: endAt });
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const elapsed = last.at - first.at;
  return elapsed > 0 ? (last.x - first.x) / elapsed : 0;
}

function startsInHorizontalScroller(target: Element, root: HTMLElement) {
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

function cancelRunningAnimations(element: HTMLElement | null) {
  if (!element || typeof element.getAnimations !== "function") return;
  element.getAnimations().forEach((animation) => animation.cancel());
}
