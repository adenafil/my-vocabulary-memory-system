import { useCallback, type MouseEvent } from "react";

/**
 * Controls keep working while a selection is active. Anything else on the page
 * is a dismissal target, the way a phone gallery leaves selection mode when the
 * user taps the background, a caption, or the page chrome around the grid.
 */
const CONTROL_SELECTOR = "a, button, input, select, textarea, label, [role='tab'], [role='toolbar'], [role='dialog'], [role='alertdialog'], dialog[open]";

/**
 * Returns a click handler for the page container. A tap outside the media
 * button of a capture exits selection mode; a tap on a control or on the
 * selection bar is left to that control.
 *
 * This listens for click rather than pointerdown so scrolling the grid does not
 * accidentally leave selection mode.
 */
export function useCaptureSelectionDismiss(selecting: boolean, cancel: () => void) {
  return useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!selecting) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(CONTROL_SELECTOR)) return;
      cancel();
    },
    [selecting, cancel],
  );
}
