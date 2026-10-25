export type ScrollSnapshot = {
  top: number;
  height: number;
  clientHeight: number;
};

function readSnapshot(root: HTMLElement | null): ScrollSnapshot {
  if (root) {
    return { top: root.scrollTop, height: root.scrollHeight, clientHeight: root.clientHeight };
  }
  const scroller = document.scrollingElement ?? document.documentElement;
  return {
    top: window.scrollY || scroller.scrollTop || 0,
    height: scroller.scrollHeight,
    clientHeight: scroller.clientHeight || window.innerHeight,
  };
}

function scheduleFrame(callback: () => void): number {
  if (typeof requestAnimationFrame !== "function") {
    callback();
    return 0;
  }
  return requestAnimationFrame(callback);
}

function cancelFrame(id: number) {
  if (id && typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
}

/**
 * Watch whichever element actually scrolls the page: the document normally, or
 * a page-level `[data-scroll-root]` such as the Moments feed. The current
 * snapshot is delivered immediately on attach; scroll and resize updates are
 * coalesced to one animation frame, so callers can do layout reads safely.
 */
export function subscribeToActiveScroll(onScroll: (snapshot: ScrollSnapshot) => void): () => void {
  let root: HTMLElement | null = null;
  let listening = false;
  let frame = 0;
  let framePending = false;
  let syncFrame = 0;
  let syncPending = false;
  let resizeObserver: ResizeObserver | null = null;

  const measure = () => {
    if (framePending) return;
    framePending = true;
    frame = scheduleFrame(() => {
      framePending = false;
      frame = 0;
      onScroll(readSnapshot(root));
    });
  };

  const observeRoot = () => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (typeof ResizeObserver !== "function") return;
    resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(root ?? document.body);
  };

  const attach = () => {
    const next = document.querySelector<HTMLElement>("[data-scroll-root]");
    if (listening && next === root) return;
    if (listening) {
      if (root) root.removeEventListener("scroll", measure);
      else window.removeEventListener("scroll", measure);
    }
    root = next;
    if (root) root.addEventListener("scroll", measure, { passive: true });
    else window.addEventListener("scroll", measure, { passive: true });
    listening = true;
    observeRoot();
    onScroll(readSnapshot(root));
  };

  const queueAttach = () => {
    if (syncPending) return;
    syncPending = true;
    syncFrame = scheduleFrame(() => {
      syncPending = false;
      syncFrame = 0;
      attach();
    });
  };

  window.addEventListener("resize", measure);
  const mutations = new MutationObserver(queueAttach);
  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-scroll-root"],
  });
  attach();

  return () => {
    cancelFrame(frame);
    cancelFrame(syncFrame);
    window.removeEventListener("resize", measure);
    if (listening) {
      if (root) root.removeEventListener("scroll", measure);
      else window.removeEventListener("scroll", measure);
    }
    resizeObserver?.disconnect();
    mutations.disconnect();
  };
}
