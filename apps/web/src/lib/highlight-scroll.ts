type ScrollableRect = Pick<DOMRect, "top" | "bottom" | "left" | "right"> & { width?: number; height?: number };

function viewportSize() {
  const width = window.innerWidth || document.documentElement.clientWidth || 0;
  const height = window.innerHeight || document.documentElement.clientHeight || 0;
  return { width, height };
}

function rectIsInViewport(rect: ScrollableRect): boolean {
  const { width, height } = viewportSize();
  // jsdom reports zero-sized rects for every element. Treating that as off
  // screen keeps the nearest-scroll behavior testable without layout.
  if ((rect.width === 0 && rect.height === 0) || width <= 0 || height <= 0) return false;
  return rect.top >= 0 && rect.left >= 0 && rect.bottom <= height && rect.right <= width;
}

function clipsOverflow(element: Element): boolean {
  const style = window.getComputedStyle(element);
  const overflowPattern = /(auto|scroll|hidden|clip)/;
  return overflowPattern.test(style.overflow || "") || overflowPattern.test(style.overflowX || "") || overflowPattern.test(style.overflowY || "");
}

/** A highlighted word can be in the window while clipped by an inner panel. */
function isClippedByAncestor(rect: ScrollableRect, element: Element): boolean {
  let parent = element.parentElement;
  while (parent && parent !== document.body) {
    if (clipsOverflow(parent)) {
      const clip = parent.getBoundingClientRect();
      if (clip.width > 0 || clip.height > 0) {
        if (rect.top < clip.top || rect.bottom > clip.bottom || rect.left < clip.left || rect.right > clip.right) return true;
      }
    }
    parent = parent.parentElement;
  }
  return false;
}

function elementIsFullyVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rectIsInViewport(rect) && !isClippedByAncestor(rect, element);
}

/** Scrolls only when the highlighted word has left the visible reading area. */
export function scrollElementIntoViewIfNeeded(element: Element | null): void {
  if (!element || typeof element.getBoundingClientRect !== "function") return;
  if (elementIsFullyVisible(element)) return;
  if (typeof element.scrollIntoView === "function") {
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function rangeAnchorElement(range: Range): Element | null {
  const container = range.startContainer;
  if (container.nodeType === Node.ELEMENT_NODE) return container as Element;
  return container.parentElement;
}

/** Scrolls the element containing a CSS Custom Highlight range when needed. */
export function scrollRangeIntoViewIfNeeded(range: Range | null): void {
  if (!range) return;
  if (typeof range.getClientRects === "function") {
    const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0 || rect.height > 0);
    if (rects.length > 0) {
      const anchor = rangeAnchorElement(range);
      if (rects.every(rect => rectIsInViewport(rect) && (!anchor || !isClippedByAncestor(rect, anchor)))) return;
      if (anchor && typeof anchor.scrollIntoView === "function") {
        anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return;
    }
  }
  scrollElementIntoViewIfNeeded(rangeAnchorElement(range));
}
