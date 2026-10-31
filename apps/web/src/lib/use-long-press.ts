import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";

type UseLongPressOptions = {
  onLongPress: () => void;
  delay?: number;
  moveTolerance?: number;
  disabled?: boolean;
};

export type LongPressHandlers = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
};

const DEFAULT_DELAY = 500;
const DEFAULT_MOVE_TOLERANCE = 8;

/**
 * Turns a press-and-hold into one callback without delaying ordinary taps.
 *
 * A long press is a navigation gesture, not a click: once the timer fires the
 * following click is swallowed so the card does not also open. The suppression
 * survives the render that switches a tile into selection mode, because the
 * release click can land on the replacement button.
 */
export function useLongPress({ onLongPress, delay = DEFAULT_DELAY, moveTolerance = DEFAULT_MOVE_TOLERANCE, disabled = false }: UseLongPressOptions): LongPressHandlers {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const longPressFired = useRef(false);
  const suppressClick = useRef(false);
  const callback = useRef(onLongPress);
  callback.current = onLongPress;

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => {
    if (!disabled) return;
    clearTimer();
    start.current = null;
  }, [disabled, clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    clearTimer();
    longPressFired.current = false;
    // Clear a stale suppression even while selection mode disables the gesture.
    suppressClick.current = false;
    if (disabled) {
      start.current = null;
      return;
    }
    if (start.current && start.current.pointerId !== event.pointerId) {
      start.current = null;
      return;
    }
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (!start.current) return;
      // The press is complete even if the release lands on the replacement
      // selection button, so clear the anchor before the tree re-renders.
      start.current = null;
      longPressFired.current = true;
      suppressClick.current = true;
      callback.current();
    }, delay);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const origin = start.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > moveTolerance) {
      clearTimer();
      start.current = null;
    }
  };

  const end = (event: ReactPointerEvent<HTMLElement>) => {
    if (start.current?.pointerId !== event.pointerId) return;
    clearTimer();
    start.current = null;
  };

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (start.current || longPressFired.current) event.preventDefault();
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClick.current) return;
    // Keyboard activation reports no click count and is never the tail of a
    // press, so it must still open the capture.
    if (event.detail === 0) {
      suppressClick.current = false;
      return;
    }
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return { onPointerDown, onPointerMove, onPointerUp: end, onPointerLeave: end, onPointerCancel: end, onContextMenu, onClickCapture };
}
