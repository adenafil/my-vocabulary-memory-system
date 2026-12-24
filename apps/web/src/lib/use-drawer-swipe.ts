import { useCallback, useEffect, useRef } from "react";
import { shouldDismissSheet } from "./use-sheet-dismiss";
import {
  SWIPE_AXIS_LOCK_DISTANCE,
  SWIPE_AXIS_LOCK_RATIO,
  SWIPE_CLICK_SUPPRESSION_MS,
  SWIPE_DISMISS_MS,
  SWIPE_EASE_OUT,
  SWIPE_IGNORE_SELECTOR,
  SWIPE_LEFT_EDGE_GUARD,
  SWIPE_MOVE_TOLERANCE,
  SWIPE_SPRING_BACK_MS,
  SWIPE_TEXT_ENTRY_SELECTOR,
  SWIPE_VELOCITY_WINDOW_MS,
  cancelRunningAnimations,
  findTouch,
  readWidth,
  releaseVelocity,
  startsInHorizontalScroller,
  type SwipeSample,
} from "./swipe-gesture";

type DrawerSwipeOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type DrawerGesture = {
  touchId: number;
  startX: number;
  startY: number;
  axis: "pending" | "horizontal" | "vertical";
  mode: "opening" | "closing";
  offset: number;
  dragged: boolean;
  samples: SwipeSample[];
};

/** Matches the Claude shell breakpoint: the drawer only exists below `lg`. */
const DRAWER_MEDIA_QUERY = "(max-width: 1023px)";
// Any open modal layer (the capture action sheet, dialogs, menus) owns the touch.
const OPEN_LAYER_SELECTOR = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';
const SETTLE_BUFFER_MS = 60;
// Move the drawer faster than the finger so a swipe still feels responsive
// when it starts near the right edge of a phone screen.
const DRAWER_OPEN_GAIN = 1.75;
const DRAWER_CLOSE_GAIN = 1.35;
// Wide (< lg) tablets commit the open swipe well before 30% of the viewport.
const DRAWER_OPEN_MAX_COMMIT_DISTANCE = 96;

function drawerEnabled() {
  return typeof window.matchMedia === "function" && window.matchMedia(DRAWER_MEDIA_QUERY).matches;
}

function drawerGain(mode: DrawerGesture["mode"]) {
  return mode === "opening" ? DRAWER_OPEN_GAIN : DRAWER_CLOSE_GAIN;
}

function drawerOffset(along: number, width: number, gain: number) {
  return Math.min(width, Math.max(0, along * gain));
}

/**
 * Touch gestures for a left-side mobile drawer. When closed (below `lg`), a
 * right swipe anywhere outside the guarded edge, text fields, horizontal
 * scrollers, and open dialogs pulls the drawer in under the finger. When open,
 * a left swipe pulls it out and fades the overlay. Releasing past the same
 * distance/flick thresholds commits the motion; otherwise it springs back.
 * Vertical scrolling and clicks after a drag are left undisturbed.
 */
export function useDrawerSwipe({ open, onOpenChange }: DrawerSwipeOptions) {
  const contentRef = useRef<HTMLElement | null>(null);
  const overlayRef = useRef<HTMLElement | null>(null);
  const gesture = useRef<DrawerGesture | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const suppressClick = useRef(false);
  const clickTimer = useRef<number | null>(null);
  const animationCleanup = useRef<(() => void) | null>(null);

  const applyDrag = useCallback((current: DrawerGesture, width: number) => {
    const content = contentRef.current;
    const overlay = overlayRef.current;
    const progress = Math.min(1, Math.max(0, current.offset / width));
    if (content) {
      content.style.transition = "none";
      content.style.willChange = "transform";
      content.style.transform = `translate3d(${current.mode === "opening" ? current.offset - width : -current.offset}px, 0, 0)`;
    }
    if (overlay) {
      overlay.style.transition = "none";
      overlay.style.opacity = String(current.mode === "opening" ? progress : 1 - progress);
    }
  }, []);

  const applyActiveDrag = useCallback(() => {
    const current = gesture.current;
    if (!current || current.axis !== "horizontal") return;
    // The dialog mounts with an enter animation; cancel it before the inline
    // transform takes over so the drawer appears exactly under the finger.
    cancelRunningAnimations(contentRef.current);
    cancelRunningAnimations(overlayRef.current);
    applyDrag(current, Math.max(readWidth(contentRef.current), 1));
  }, [applyDrag]);

  const setContentNode = useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    if (node) applyActiveDrag();
  }, [applyActiveDrag]);

  const setOverlayNode = useCallback((node: HTMLDivElement | null) => {
    overlayRef.current = node;
    if (node) applyActiveDrag();
  }, [applyActiveDrag]);

  useEffect(() => {
    function clearClickTimer() {
      if (clickTimer.current === null) return;
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }

    function cancelAnimation() {
      animationCleanup.current?.();
      animationCleanup.current = null;
    }

    function suppressClickAfterDrag() {
      suppressClick.current = true;
      clearClickTimer();
      clickTimer.current = window.setTimeout(() => {
        clickTimer.current = null;
        suppressClick.current = false;
      }, SWIPE_CLICK_SUPPRESSION_MS);
    }

    function stopTouchTracking() {
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchCancel);
    }

    function animateTo(targetX: number, targetOpacity: number, duration: number, onEnd: () => void) {
      cancelAnimation();
      const content = contentRef.current;
      const overlay = overlayRef.current;
      if (!content) {
        onEnd();
        return;
      }
      let finished = false;
      let timer = 0;
      const onTransitionEnd = (event: TransitionEvent) => {
        if (event.target === content && event.propertyName === "transform") finish();
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        content.removeEventListener("transitionend", onTransitionEnd);
        if (animationCleanup.current === cleanup) animationCleanup.current = null;
      };
      const finish = () => {
        if (finished) return;
        finished = true;
        cleanup();
        onEnd();
      };
      animationCleanup.current = cleanup;
      cancelRunningAnimations(content);
      cancelRunningAnimations(overlay);
      content.style.willChange = "transform";
      content.style.transition = `transform ${duration}ms ${SWIPE_EASE_OUT}`;
      content.style.transform = `translate3d(${targetX}px, 0, 0)`;
      if (overlay) {
        overlay.style.transition = `opacity ${duration}ms ease-out`;
        overlay.style.opacity = String(targetOpacity);
      }
      content.addEventListener("transitionend", onTransitionEnd);
      timer = window.setTimeout(finish, duration + SETTLE_BUFFER_MS);
    }

    function settleOpen() {
      if (!contentRef.current) return;
      animateTo(0, 1, SWIPE_SPRING_BACK_MS, () => {
        const content = contentRef.current;
        const overlay = overlayRef.current;
        if (content) {
          content.style.transition = "";
          content.style.transform = "";
          content.style.willChange = "";
        }
        if (overlay) {
          overlay.style.transition = "";
          overlay.style.opacity = "";
        }
      });
    }

    function settleClosed() {
      if (!contentRef.current) {
        onOpenChangeRef.current(false);
        return;
      }
      const width = Math.max(readWidth(contentRef.current), 1);
      animateTo(-width, 0, SWIPE_DISMISS_MS, () => {
        onOpenChangeRef.current(false);
      });
    }

    function cancelActiveGesture(current: DrawerGesture) {
      gesture.current = null;
      stopTouchTracking();
      if (current.axis !== "horizontal") return;
      if (current.mode === "opening") settleClosed();
      else settleOpen();
      if (current.dragged) suppressClickAfterDrag();
    }

    function onTouchStart(event: TouchEvent) {
      if (gesture.current || animationCleanup.current) return;
      if (event.touches.length !== 1) return;
      if (!drawerEnabled()) return;
      const touch = event.touches[0]!;
      const target = event.target;
      const element = target instanceof Element ? target : null;
      const closing = openRef.current;
      if (closing) {
        const content = contentRef.current;
        if (!content || !(target instanceof Node) || !content.contains(target)) return;
        if (element?.closest(SWIPE_TEXT_ENTRY_SELECTOR) || element?.closest(SWIPE_IGNORE_SELECTOR)) return;
        if (element && startsInHorizontalScroller(element, content)) return;
      } else {
        if (touch.clientX < SWIPE_LEFT_EDGE_GUARD) return;
        if (document.querySelector(OPEN_LAYER_SELECTOR)) return;
        if (element?.closest(SWIPE_TEXT_ENTRY_SELECTOR) || element?.closest(SWIPE_IGNORE_SELECTOR)) return;
        if (element && startsInHorizontalScroller(element)) return;
      }
      gesture.current = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        axis: "pending",
        mode: closing ? "closing" : "opening",
        offset: 0,
        dragged: false,
        samples: [{ x: touch.clientX, at: performance.now() }],
      };
      window.addEventListener("touchmove", onTouchMove, { passive: false });
      window.addEventListener("touchend", onTouchEnd);
      window.addEventListener("touchcancel", onTouchCancel);
    }

    function onTouchMove(event: TouchEvent) {
      const current = gesture.current;
      if (!current) return;
      if (event.touches.length !== 1) {
        cancelActiveGesture(current);
        return;
      }
      const touch = findTouch(event.touches, current.touchId);
      if (!touch) return;
      const dx = touch.clientX - current.startX;
      const dy = touch.clientY - current.startY;
      if (current.axis === "pending") {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_LOCK_DISTANCE) return;
        if (Math.abs(dx) <= Math.abs(dy) * SWIPE_AXIS_LOCK_RATIO) {
          // A vertical gesture belongs to the browser scroll, now and for the
          // rest of the touch: stop listening so scrolling stays cheap.
          gesture.current = null;
          stopTouchTracking();
          return;
        }
        const along = current.mode === "opening" ? dx : -dx;
        if (along <= 0) {
          gesture.current = null;
          stopTouchTracking();
          return;
        }
        current.axis = "horizontal";
        cancelRunningAnimations(contentRef.current);
        cancelRunningAnimations(overlayRef.current);
        if (current.mode === "opening") onOpenChangeRef.current(true);
      }
      if (current.axis !== "horizontal") return;
      if (event.cancelable) event.preventDefault();
      const width = Math.max(readWidth(contentRef.current), 1);
      const along = current.mode === "opening" ? dx : -dx;
      current.offset = drawerOffset(along, width, drawerGain(current.mode));
      if (current.offset > SWIPE_MOVE_TOLERANCE) current.dragged = true;
      const now = performance.now();
      current.samples.push({ x: touch.clientX, at: now });
      while (current.samples.length > 1 && now - current.samples[0]!.at > SWIPE_VELOCITY_WINDOW_MS) current.samples.shift();
      applyDrag(current, width);
    }

    function onTouchEnd(event: TouchEvent) {
      const current = gesture.current;
      if (!current) return;
      const touch = findTouch(event.changedTouches, current.touchId);
      if (!touch) return;
      gesture.current = null;
      stopTouchTracking();
      if (current.axis !== "horizontal") return;
      const now = performance.now();
      const width = Math.max(readWidth(contentRef.current), 1);
      const gain = drawerGain(current.mode);
      const along = current.mode === "opening" ? touch.clientX - current.startX : current.startX - touch.clientX;
      const offset = drawerOffset(along, width, gain);
      const rawVelocity = releaseVelocity(current.samples, touch.clientX, now);
      const velocity = (current.mode === "opening" ? rawVelocity : -rawVelocity) * gain;
      const commit = current.mode === "opening"
        ? shouldDismissSheet(offset, width, velocity, DRAWER_OPEN_MAX_COMMIT_DISTANCE)
        : shouldDismissSheet(offset, width, velocity);
      const shouldOpen = current.mode === "opening" ? commit : !commit;
      if (shouldOpen) settleOpen();
      else settleClosed();
      if (current.dragged) suppressClickAfterDrag();
    }

    function onTouchCancel() {
      const current = gesture.current;
      if (!current) return;
      cancelActiveGesture(current);
    }

    function onClickCapture(event: MouseEvent) {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      clearClickTimer();
      event.preventDefault();
      event.stopPropagation();
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("click", onClickCapture, true);
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("click", onClickCapture, true);
      stopTouchTracking();
      gesture.current = null;
      suppressClick.current = false;
      clearClickTimer();
      cancelAnimation();
    };
  }, [applyDrag]);

  return { setOverlayNode, setContentNode };
}
