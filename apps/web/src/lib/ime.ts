import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * True while the browser is composing text with an input method. Enter,
 * Escape, and arrow keys during composition belong to the IME, so custom
 * keyboard handlers should leave them alone.
 */
export function isImeComposing(event: ReactKeyboardEvent): boolean {
  return event.nativeEvent.isComposing;
}

/**
 * True when Enter is confirming an IME composition rather than acting on the
 * field. Safari can deliver the confirming keydown after `compositionend`,
 * when `isComposing` is already false, and reports `keyCode: 229`
 * (VK_PROCESSKEY) instead. See WebKit bug 165004.
 *
 * Keep this check on Enter only: some mobile virtual keyboards report 229 for
 * ordinary keys, but nested behind an Enter gate it cannot misfire.
 */
export function isImeConfirmingEnter(event: ReactKeyboardEvent): boolean {
  return isImeComposing(event) || event.nativeEvent.keyCode === 229;
}
