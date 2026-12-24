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
  baseOffset: number;
  width: number;
  widthMeasured: boolean;
  dragged: boolean;
  samples: SwipeSample[];
  regrabbed: boolean;
  frozenSettleOpen?: boolean | undefined;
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

function drawerOffset(signedAlong: number, baseOffset: number, width: number, gain: number) {
  // Reserve the axis-lock travel as a dead zone: the drawer is still at its
  // starting position when horizontal lock engages, then moves from there.
  const travel = signedAlong >= 0
    ? Math.max(0, signedAlong - SWIPE_AXIS_LOCK_DISTANCE)
    : Math.min(0, signedAlong + SWIPE_AXIS_LOCK_DISTANCE);
  return Math.min(width, Math.max(0, baseOffset + travel * gain));
}

function translateXFromTransform(transform: string) {
  const match = transform.match(/matrix3d\(([^)]*)\)/) ?? transform.match(/matrix\(([^)]*)\)/);
  if (match) {
    const values = match[1]!.split(",").map(part => Number.parseFloat(part));
    const x = match[0].startsWith("matrix3d(") ? values[12] : values[4];
    if (Number.isFinite(x)) return x!;
  }
  const translate = transform.match(/translate3d\(([^,)]*)/) ?? transform.match(/translateX\(([^)]*)\)/);
  const x = translate ? Number.parseFloat(translate[1]!) : Number.NaN;
  return Number.isFinite(x) ? x : 0;
}

function currentTranslateX(element: HTMLElement) {
  const computed = window.getComputedStyle(element).transform;
  if (computed && computed !== "none") return translateXFromTransform(computed);
  return translateXFromTransform(element.style.transform);
}

/**
 * Touch gestures for a left-side mobile drawer. When closed (below `lg`), a
 * right swipe anywhere outside the guarded edge, text fields, horizontal
 * scrollers, and open dialogs pulls the drawer in under the finger. When open,
 * a left swipe pulls it out and fades the overlay. Releasing past the same
 * distance/flick thresholds commits the motion; otherwise it springs back.
 * A settle animation can be grabbed again and continues from its current
 * visual position. Vertical scrolling and clicks after a drag are left
 * undisturbed.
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
  const settleTargetRef = useRef<boolean | null>(null);
  const settleWidthRef = useRef<number | null>(null);

  const prepareDragStyles = useCallback(() => {
    // Set the drag-only styles once, when horizontal lock engages (or when a
    // node mounts mid-gesture). Touchmove then only writes transform/opacity,
    // with no layout reads or repeated style setup on the hot path. Leaving
    // `animation: none` in place until unmount prevents the CSS enter/exit
    // animation from replaying when the inline styles are cleared.
    const content = contentRef.current;
    if (content) {
      content.style.animation = "none";
      content.style.transition = "none";
      content.style.willChange = "transform";
    }
    const overlay = overlayRef.current;
    if (overlay) {
      overlay.style.animation = "none";
      overlay.style.transition = "none";
      overlay.style.willChange = "opacity";
    }
  }, []);

  const applyDrag = useCallback((current: DrawerGesture, width: number) => {
    const content = contentRef.current;
    const overlay = overlayRef.current;
    const progress = Math.min(1, Math.max(0, current.offset / width));
    if (content) {
      content.style.transform = `translate3d(${current.mode === "opening" ? current.offset - width : -current.offset}px, 0, 0)`;
    }
    if (overlay) {
      overlay.style.opacity = String(current.mode === "opening" ? progress : 1 - progress);
    }
  }, []);

  const applyActiveDrag = useCallback((measuredNode?: HTMLElement | null) => {
    const current = gesture.current;
    if (!current || current.axis !== "horizontal") return;
    if (measuredNode && !current.widthMeasured) {
      current.width = Math.max(readWidth(measuredNode), 1);
      current.widthMeasured = true;
    }
    if (!current.width) current.width = Math.max(window.innerWidth, 1);
    prepareDragStyles();
    applyDrag(current, current.width);
  }, [applyDrag, prepareDragStyles]);

  const setContentNode = useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    if (node) applyActiveDrag(node);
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

    function settleOpen(widthHint?: number) {
      const content = contentRef.current;
      if (!content) return;
      settleTargetRef.current = true;
      settleWidthRef.current = Math.max(widthHint ?? readWidth(content), 1);
      animateTo(0, 1, SWIPE_SPRING_BACK_MS, () => {
        settleTargetRef.current = null;
        settleWidthRef.current = null;
        const currentContent = contentRef.current;
        const currentOverlay = overlayRef.current;
        if (currentContent) {
          // Keep `animation: none` from prepareDragStyles until unmount so
          // clearing the transform cannot restart the CSS enter animation.
          currentContent.style.transition = "";
          currentContent.style.transform = "";
          currentContent.style.willChange = "";
        }
        if (currentOverlay) {
          currentOverlay.style.transition = "";
          currentOverlay.style.opacity = "";
          currentOverlay.style.willChange = "";
        }
      });
    }

    function settleClosed(widthHint?: number) {
      settleTargetRef.current = false;
      const content = contentRef.current;
      if (!content) {
        settleTargetRef.current = null;
        settleWidthRef.current = null;
        onOpenChangeRef.current(false);
        return;
      }
      const width = Math.max(widthHint ?? readWidth(content), 1);
      settleWidthRef.current = width;
      animateTo(-width, 0, SWIPE_DISMISS_MS, () => {
        settleTargetRef.current = null;
        settleWidthRef.current = null;
        onOpenChangeRef.current(false);
      });
    }

    function resumeFrozenSettle(current: DrawerGesture) {
      if (current.frozenSettleOpen === undefined) return;
      if (current.frozenSettleOpen) settleOpen(current.width || undefined);
      else settleClosed(current.width || undefined);
    }

    function freezeSettle(current: DrawerGesture) {
      const content = contentRef.current;
      if (!content) return;
      const width = Math.max(settleWidthRef.current ?? readWidth(content), 1);
      const x = Math.min(0, Math.max(-width, currentTranslateX(content)));
      cancelAnimation();
      current.width = width;
      current.widthMeasured = true;
      current.baseOffset = -x;
      current.offset = current.baseOffset;
      prepareDragStyles();
      applyDrag(current, width);
    }

    function cancelActiveGesture(current: DrawerGesture) {
      gesture.current = null;
      stopTouchTracking();
      if (current.frozenSettleOpen !== undefined) {
        resumeFrozenSettle(current);
      } else if (current.axis !== "horizontal") {
        return;
      } else if (current.mode === "opening") {
        settleClosed(current.width || undefined);
      } else {
        settleOpen(current.width || undefined);
      }
      if (current.dragged) suppressClickAfterDrag();
    }

    function onTouchStart(event: TouchEvent) {
      if (gesture.current) return;
      // A touch during a settle animation grabs the drawer mid-flight; the
      // animation is frozen below once the touch target checks pass.
      const settling = animationCleanup.current !== null;
      if (settling && !openRef.current) return;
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
      const nextGesture: DrawerGesture = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        axis: "pending",
        mode: closing ? "closing" : "opening",
        offset: 0,
        baseOffset: 0,
        width: 0,
        widthMeasured: false,
        dragged: false,
        samples: [{ x: touch.clientX, at: performance.now() }],
        regrabbed: settling,
        frozenSettleOpen: settling ? (settleTargetRef.current ?? true) : undefined,
      };
      gesture.current = nextGesture;
      if (settling) freezeSettle(nextGesture);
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
          // rest of the touch: stop listening so scrolling stays cheap. A
          // regrabbed settle animation resumes toward its previous target.
          gesture.current = null;
          stopTouchTracking();
          resumeFrozenSettle(current);
          return;
        }
        const along = current.mode === "opening" ? dx : -dx;
        if (along <= 0 && !current.regrabbed) {
          gesture.current = null;
          stopTouchTracking();
          return;
        }
        current.axis = "horizontal";
        if (!current.widthMeasured) {
          current.width = Math.max(readWidth(contentRef.current), 1);
          current.widthMeasured = contentRef.current !== null;
        }
        prepareDragStyles();
        cancelRunningAnimations(contentRef.current);
        cancelRunningAnimations(overlayRef.current);
        if (current.mode === "opening") onOpenChangeRef.current(true);
      }
      if (current.axis !== "horizontal") return;
      if (event.cancelable) event.preventDefault();
      if (!current.widthMeasured && contentRef.current) {
        current.width = Math.max(readWidth(contentRef.current), 1);
        current.widthMeasured = true;
      }
      if (!current.width) current.width = Math.max(window.innerWidth, 1);
      const width = current.width;
      const along = current.mode === "opening" ? dx : -dx;
      current.offset = drawerOffset(along, current.baseOffset, width, drawerGain(current.mode));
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
      if (current.axis !== "horizontal") {
        resumeFrozenSettle(current);
        return;
      }
      const now = performance.now();
      if (!current.widthMeasured && contentRef.current) {
        current.width = Math.max(readWidth(contentRef.current), 1);
        current.widthMeasured = true;
      }
      if (!current.width) current.width = Math.max(window.innerWidth, 1);
      const width = current.width;
      const gain = drawerGain(current.mode);
      const along = current.mode === "opening" ? touch.clientX - current.startX : current.startX - touch.clientX;
      const offset = drawerOffset(along, current.baseOffset, width, gain);
      const rawVelocity = releaseVelocity(current.samples, touch.clientX, now);
      const velocity = (current.mode === "opening" ? rawVelocity : -rawVelocity) * gain;
      const commit = current.mode === "opening"
        ? shouldDismissSheet(offset, width, velocity, DRAWER_OPEN_MAX_COMMIT_DISTANCE)
        : shouldDismissSheet(offset, width, velocity);
      const shouldOpen = current.mode === "opening" ? commit : !commit;
      if (shouldOpen) settleOpen(width);
      else settleClosed(width);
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
  }, [applyDrag, prepareDragStyles]);

  return { setOverlayNode, setContentNode };
}
