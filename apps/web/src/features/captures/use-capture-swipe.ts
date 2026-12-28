import { useCallback, useEffect, useRef, useState } from "react";
import {
  SWIPE_AXIS_LOCK_DISTANCE,
  SWIPE_AXIS_LOCK_RATIO,
  SWIPE_CLICK_SUPPRESSION_MS,
  SWIPE_DISMISS_MS,
  SWIPE_EASE_OUT,
  SWIPE_FLICK_MIN_DISTANCE,
  SWIPE_IGNORE_SELECTOR,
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
} from "@/lib/swipe-gesture";

export type CaptureSwipeDirection = 1 | -1;

export const CAPTURE_SWIPE_COMMIT_FRACTION = 0.25;
export const CAPTURE_SWIPE_COMMIT_MIN_DISTANCE = 56;
export const CAPTURE_SWIPE_COMMIT_MAX_DISTANCE = 120;
export const CAPTURE_SWIPE_COMMIT_VELOCITY = 0.55;
const CAPTURE_SWIPE_EDGE_RESISTANCE = 0.25;
const CAPTURE_SWIPE_EDGE_MAX_OFFSET = 32;

type CaptureSwipeOptions = {
  /** Whether the gesture has a frame or capture to move to in this direction. */
  canNavigate: (direction: CaptureSwipeDirection) => boolean;
  /** Called once the gesture commits and any exit motion has finished. */
  onNavigate: (direction: CaptureSwipeDirection) => void;
  /** Let the wrapped media follow the finger; other media commit on release. */
  slidesContent: boolean;
  /** Changing this cancels any active gesture and clears the transform. */
  resetKey: string;
};

type CaptureSwipeGesture = {
  touchId: number;
  startX: number;
  startY: number;
  axis: "pending" | "horizontal" | "vertical";
  dragged: boolean;
  width: number;
  widthMeasured: boolean;
  samples: SwipeSample[];
};

export function captureSwipeCommitDistance(width: number) {
  return Math.max(CAPTURE_SWIPE_COMMIT_MIN_DISTANCE, Math.min(CAPTURE_SWIPE_COMMIT_MAX_DISTANCE, width * CAPTURE_SWIPE_COMMIT_FRACTION));
}

/**
 * A release commits when the drag is past the distance threshold or flicks
 * fast enough in the drag direction. `velocity` is positive in that direction.
 */
export function shouldCommitCaptureSwipe(offset: number, width: number, velocity: number) {
  const distance = Math.abs(offset);
  if (distance < SWIPE_FLICK_MIN_DISTANCE) return false;
  return distance >= captureSwipeCommitDistance(width) || velocity >= CAPTURE_SWIPE_COMMIT_VELOCITY;
}

/** Damped travel when there is no previous or next target in that direction. */
export function captureSwipeEdgeOffset(offset: number) {
  return Math.sign(offset) * Math.min(CAPTURE_SWIPE_EDGE_MAX_OFFSET, Math.abs(offset) * CAPTURE_SWIPE_EDGE_RESISTANCE);
}

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Touch gesture for the capture detail media viewport. Horizontal drags move
 * the wrapped image with the finger; releasing past the distance or flick
 * threshold commits to the next/previous frame or capture, and anything
 * shorter springs back. Vertical scrolling, text fields, horizontal scrollers,
 * and taps stay with the browser and the controls inside the stage.
 */
export function useCaptureSwipe(options: CaptureSwipeOptions) {
  const surfaceRef = useRef<HTMLElement | null>(null);
  const [surfaceElement, setSurfaceElement] = useState<HTMLElement | null>(null);
  const contentRef = useRef<HTMLElement | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const gestureRef = useRef<CaptureSwipeGesture | null>(null);
  const settlingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const clickTimerRef = useRef<number | null>(null);
  const settleCleanupRef = useRef<(() => void) | null>(null);

  const setSurfaceNode = useCallback((node: HTMLElement | null) => {
    surfaceRef.current = node;
    setSurfaceElement(node);
  }, []);

  const setContentNode = useCallback((node: HTMLElement | null) => {
    contentRef.current = node;
  }, []);

  useEffect(() => {
    const surface = surfaceElement;
    if (!surface) return;
    let disposed = false;

    function clearClickTimer() {
      if (clickTimerRef.current === null) return;
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }

    function suppressClickAfterDrag() {
      suppressClickRef.current = true;
      clearClickTimer();
      clickTimerRef.current = window.setTimeout(() => {
        clickTimerRef.current = null;
        suppressClickRef.current = false;
      }, SWIPE_CLICK_SUPPRESSION_MS);
    }

    function cancelSettle() {
      settleCleanupRef.current?.();
      settleCleanupRef.current = null;
    }

    function resetContentStyles() {
      const content = contentRef.current;
      if (!content) return;
      cancelRunningAnimations(content);
      content.style.transition = "";
      content.style.transform = "";
      content.style.willChange = "";
    }

    function finishSpringBack() {
      if (!optionsRef.current.slidesContent || !contentRef.current) return;
      if (prefersReducedMotion()) {
        resetContentStyles();
        return;
      }
      settlingRef.current = true;
      animateContent(0, SWIPE_SPRING_BACK_MS, () => {
        resetContentStyles();
        settlingRef.current = false;
      });
    }

    function animateContent(targetX: number, duration: number, onEnd: () => void) {
      const content = contentRef.current;
      if (!content) {
        onEnd();
        return;
      }
      cancelSettle();
      cancelRunningAnimations(content);
      let finished = false;
      let timer = 0;
      const finish = () => {
        if (finished || disposed) return;
        finished = true;
        cleanup();
        onEnd();
      };
      const onTransitionEnd = (event: TransitionEvent) => {
        if (event.target === content && event.propertyName === "transform") finish();
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        content.removeEventListener("transitionend", onTransitionEnd);
        if (settleCleanupRef.current === cleanup) settleCleanupRef.current = null;
      };
      settleCleanupRef.current = cleanup;
      content.style.willChange = "transform";
      content.style.transition = `transform ${duration}ms ${SWIPE_EASE_OUT}`;
      content.style.transform = `translate3d(${targetX}px, 0, 0)`;
      content.addEventListener("transitionend", onTransitionEnd);
      timer = window.setTimeout(finish, duration + 60);
    }

    function measureWidth(current: CaptureSwipeGesture) {
      if (!current.widthMeasured) {
        current.width = Math.max(readWidth(surfaceRef.current), 1);
        current.widthMeasured = true;
      }
      return current.width;
    }

    function resetGesture(current: CaptureSwipeGesture) {
      if (current.axis === "horizontal" && current.dragged) {
        if (optionsRef.current.slidesContent) finishSpringBack();
        else resetContentStyles();
      }
    }

    function onTouchStart(event: TouchEvent) {
      if (settlingRef.current) return;
      if (event.touches.length !== 1) {
        const current = gestureRef.current;
        if (current) {
          gestureRef.current = null;
          resetGesture(current);
        }
        return;
      }
      const target = event.target;
      if (target instanceof Element) {
        if (target.closest(SWIPE_TEXT_ENTRY_SELECTOR) || target.closest(SWIPE_IGNORE_SELECTOR)) return;
        if (startsInHorizontalScroller(target, surface)) return;
      }
      const currentOptions = optionsRef.current;
      if (!currentOptions.canNavigate(1) && !currentOptions.canNavigate(-1)) return;
      const touch = event.touches[0]!;
      gestureRef.current = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        axis: "pending",
        dragged: false,
        width: 0,
        widthMeasured: false,
        samples: [{ x: touch.clientX, at: performance.now() }],
      };
    }

    function onTouchMove(event: TouchEvent) {
      const current = gestureRef.current;
      if (!current) return;
      if (event.touches.length !== 1) {
        gestureRef.current = null;
        resetGesture(current);
        return;
      }
      const touch = findTouch(event.touches, current.touchId);
      if (!touch) return;
      const dx = touch.clientX - current.startX;
      const dy = touch.clientY - current.startY;
      if (current.axis === "pending") {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_LOCK_DISTANCE) return;
        if (Math.abs(dx) <= Math.abs(dy) * SWIPE_AXIS_LOCK_RATIO) {
          current.axis = "vertical";
          return;
        }
        current.axis = "horizontal";
        if (optionsRef.current.slidesContent) {
          const content = contentRef.current;
          if (content) {
            cancelRunningAnimations(content);
            content.style.transition = "none";
            content.style.willChange = "transform";
          }
        }
      }
      if (current.axis !== "horizontal") return;
      if (event.cancelable) event.preventDefault();
      const currentOptions = optionsRef.current;
      if (currentOptions.slidesContent && contentRef.current) {
        const direction: CaptureSwipeDirection = dx < 0 ? 1 : -1;
        const allowed = dx !== 0 && currentOptions.canNavigate(direction);
        const offset = dx === 0 ? 0 : allowed ? dx : captureSwipeEdgeOffset(dx);
        contentRef.current.style.transform = `translate3d(${offset}px, 0, 0)`;
      }
      if (Math.abs(dx) > SWIPE_MOVE_TOLERANCE) current.dragged = true;
      const now = performance.now();
      current.samples.push({ x: touch.clientX, at: now });
      while (current.samples.length > 1 && now - current.samples[0]!.at > SWIPE_VELOCITY_WINDOW_MS) current.samples.shift();
    }

    function onTouchEnd(event: TouchEvent) {
      const current = gestureRef.current;
      if (!current) return;
      const touch = findTouch(event.changedTouches, current.touchId);
      if (!touch) return;
      gestureRef.current = null;
      if (current.axis === "vertical") return;
      const dx = touch.clientX - current.startX;
      const dy = touch.clientY - current.startY;
      let horizontal = current.axis === "horizontal";
      if (current.axis === "pending") {
        horizontal = Math.abs(dx) > Math.abs(dy) * 1.25 && Math.abs(dx) >= SWIPE_AXIS_LOCK_DISTANCE;
        if (horizontal && Math.abs(dx) > SWIPE_MOVE_TOLERANCE) current.dragged = true;
      }
      if (!horizontal) return;
      const currentOptions = optionsRef.current;
      const direction: CaptureSwipeDirection = dx < 0 ? 1 : -1;
      const width = measureWidth(current);
      const rawVelocity = releaseVelocity(current.samples, touch.clientX, performance.now());
      const velocity = direction === 1 ? -rawVelocity : rawVelocity;
      const allowed = dx !== 0 && currentOptions.canNavigate(direction);
      const commit = allowed && shouldCommitCaptureSwipe(dx, width, velocity);
      if (current.dragged) suppressClickAfterDrag();
      if (commit) {
        if (currentOptions.slidesContent && contentRef.current && !prefersReducedMotion()) {
          settlingRef.current = true;
          const exitX = direction === 1 ? -width : width;
          animateContent(exitX, SWIPE_DISMISS_MS, () => {
            resetContentStyles();
            settlingRef.current = false;
            optionsRef.current.onNavigate(direction);
          });
        } else {
          resetContentStyles();
          settlingRef.current = false;
          currentOptions.onNavigate(direction);
        }
        return;
      }
      if (current.axis === "horizontal" && current.dragged) finishSpringBack();
    }

    function onTouchCancel() {
      const current = gestureRef.current;
      if (!current) return;
      gestureRef.current = null;
      resetGesture(current);
    }

    function onClickCapture(event: MouseEvent) {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      clearClickTimer();
      event.preventDefault();
      event.stopPropagation();
    }

    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchmove", onTouchMove, { passive: false });
    surface.addEventListener("touchend", onTouchEnd);
    surface.addEventListener("touchcancel", onTouchCancel);
    surface.addEventListener("click", onClickCapture, true);
    return () => {
      disposed = true;
      gestureRef.current = null;
      settlingRef.current = false;
      suppressClickRef.current = false;
      clearClickTimer();
      cancelSettle();
      resetContentStyles();
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchmove", onTouchMove);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchCancel);
      surface.removeEventListener("click", onClickCapture, true);
    };
  }, [surfaceElement, options.resetKey]);

  return { setSurfaceNode, setContentNode };
}
