import { useCallback, useRef } from "react";

/**
 * After a bulk action removes capture rows, a long mobile list can leave the
 * viewport stranded at the shortened bottom. This anchor brings the capture
 * list header back into view when it has scrolled out of sight, and moves
 * focus there so the refreshed counts are announced.
 */
export function useCaptureListAnchor<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T>(null);
  const returnToAnchor = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    // Only travel when the header is already above the viewport. Deleting a
    // capture near the top should not move a list the user can still see.
    if (node.getBoundingClientRect().top < 0) {
      node.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
    }
    // The selection bar (and the delete trigger) unmounts with the action, so
    // focus is handed back to the list header instead of the document body.
    node.focus({ preventScroll: true });
  }, []);
  return { ref, returnToAnchor };
}
