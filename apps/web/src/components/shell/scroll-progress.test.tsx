import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getScrollProgress, ScrollProgress } from "./scroll-progress";

function setDocumentMetrics(scrollTop: number, scrollHeight: number, clientHeight: number) {
  const scroller = document.scrollingElement ?? document.documentElement;
  Object.defineProperty(window, "scrollY", { configurable: true, value: scrollTop });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: clientHeight });
  Object.defineProperty(scroller, "scrollTop", { configurable: true, value: scrollTop });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: clientHeight });
}

function renderProgress() {
  const { container } = render(<MemoryRouter><ScrollProgress /></MemoryRouter>);
  const bar = container.querySelector<HTMLElement>(".scroll-progress");
  if (!bar) throw new Error("ScrollProgress did not render its rail");
  return bar;
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  setDocumentMetrics(0, 1000, 1000);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-scroll-root]").forEach(node => node.remove());
  vi.unstubAllGlobals();
});

describe("getScrollProgress", () => {
  test.each([
    [0, 2000, 1000, 0],
    [10, 2000, 1000, 0.01],
    [500, 2000, 1000, 0.5],
    [990, 2000, 1000, 0.99],
    [1000, 2000, 1000, 1],
    [-20, 2000, 1000, 0],
    [1200, 2000, 1000, 1],
    [0, 1000, 1000, 0],
    [0, 500, 1000, 0],
  ])("maps %i / (%i - %i) to %f", (scrollTop, scrollHeight, clientHeight, expected) => {
    expect(getScrollProgress(scrollTop, scrollHeight, clientHeight)).toBe(expected);
  });
});

describe("ScrollProgress", () => {
  test("tracks continuous document scroll positions, not just 0, 50, and 100", async () => {
    const bar = renderProgress();
    expect(bar.style.getPropertyValue("--scroll-progress")).toBe("0");

    for (const [scrollTop, expected] of [[10, "0.01"], [500, "0.5"], [990, "0.99"], [1000, "1"]] as const) {
      setDocumentMetrics(scrollTop, 2000, 1000);
      window.dispatchEvent(new Event("scroll"));
      await waitFor(() => expect(bar.style.getPropertyValue("--scroll-progress")).toBe(expected));
    }

    // Scrolling back up retracts the fill to the left.
    setDocumentMetrics(250, 2000, 1000);
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(bar.style.getPropertyValue("--scroll-progress")).toBe("0.25"));
  });

  test("uses a page-level scroll root when one is present", async () => {
    const root = document.createElement("div");
    root.setAttribute("data-scroll-root", "true");
    Object.defineProperty(root, "scrollTop", { configurable: true, value: 1000 });
    Object.defineProperty(root, "scrollHeight", { configurable: true, value: 3000 });
    Object.defineProperty(root, "clientHeight", { configurable: true, value: 1000 });
    document.body.append(root);

    const bar = renderProgress();
    expect(bar.style.getPropertyValue("--scroll-progress")).toBe("0.5");

    Object.defineProperty(root, "scrollTop", { configurable: true, value: 3000 });
    root.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(bar.style.getPropertyValue("--scroll-progress")).toBe("1"));
  });
});
