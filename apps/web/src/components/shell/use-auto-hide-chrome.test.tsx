import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { nextChromeScrollState, useAutoHideChrome, type ChromeScrollState } from "./use-auto-hide-chrome";

const initial: ChromeScrollState = { hidden: false, lastY: 0, up: 0, down: 0 };

function setDocumentMetrics(scrollTop: number, scrollHeight = 2000, clientHeight = 1000) {
  const scroller = document.scrollingElement ?? document.documentElement;
  Object.defineProperty(window, "scrollY", { configurable: true, value: scrollTop });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: clientHeight });
  Object.defineProperty(scroller, "scrollTop", { configurable: true, value: scrollTop });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: clientHeight });
}

function setRootMetrics(root: HTMLElement, scrollTop: number) {
  Object.defineProperty(root, "scrollTop", { configurable: true, value: scrollTop });
  Object.defineProperty(root, "scrollHeight", { configurable: true, value: 3000 });
  Object.defineProperty(root, "clientHeight", { configurable: true, value: 1000 });
}

function scrollDocumentTo(scrollTop: number) {
  setDocumentMetrics(scrollTop);
  window.dispatchEvent(new Event("scroll"));
}

function ChromeHarness() {
  const hidden = useAutoHideChrome();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <>
      <header data-testid="header" data-hidden={hidden} />
      <p data-testid="path">{pathname}</p>
      <button type="button" onClick={() => navigate("/next")}>Next page</button>
    </>
  );
}

function renderHarness() {
  render(<MemoryRouter initialEntries={["/inbox"]}><ChromeHarness /></MemoryRouter>);
  return screen.getByTestId("header");
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  setDocumentMetrics(0);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-scroll-root]").forEach(node => node.remove());
  vi.unstubAllGlobals();
});

describe("nextChromeScrollState", () => {
  test("stays visible until the downward scroll clears the top guard", () => {
    expect(nextChromeScrollState(initial, 50).hidden).toBe(false);
    expect(nextChromeScrollState(initial, 65).hidden).toBe(true);
  });

  test("accumulates slow downward scrolling instead of needing one large event", () => {
    let state = initial;
    for (const top of [20, 40, 60, 80]) state = nextChromeScrollState(state, top);
    expect(state.hidden).toBe(true);
  });

  test("ignores jitter in both directions", () => {
    let state: ChromeScrollState = { hidden: true, lastY: 500, up: 0, down: 0 };
    for (const top of [503, 500, 503, 500, 503]) state = nextChromeScrollState(state, top);
    expect(state.hidden).toBe(true);
  });

  test("keeps the chrome state when shrinking content clamps the page to a new maximum", () => {
    const hidden: ChromeScrollState = { hidden: true, lastY: 900, up: 0, down: 0 };

    // The capture stage collapses and the document loses 200px. The browser
    // pulls the scroll position from 900 to the new maximum at 700.
    const clamped = nextChromeScrollState(hidden, 700, 700);
    expect(clamped).toEqual({ hidden: true, lastY: 700, up: 0, down: 0 });

    // The next frame shrinks again and clamps further. Still layout, not a
    // reader gesture, so the chrome must not reopen.
    expect(nextChromeScrollState(clamped, 640, 640)).toEqual({ hidden: true, lastY: 640, up: 0, down: 0 });
  });

  test("still reveals on a real upward scroll below the new maximum", () => {
    const hidden: ChromeScrollState = { hidden: true, lastY: 900, up: 0, down: 0 };
    expect(nextChromeScrollState(hidden, 690, 700).hidden).toBe(false);
  });

  test("still reveals near the top when the page is clamped there", () => {
    const hidden: ChromeScrollState = { hidden: true, lastY: 900, up: 0, down: 0 };
    expect(nextChromeScrollState(hidden, 8, 8).hidden).toBe(false);
  });

  test("reveals once upward movement accumulates past the threshold", () => {
    let state = nextChromeScrollState(initial, 500);
    expect(state.hidden).toBe(true);

    state = nextChromeScrollState(state, 497);
    expect(state.hidden).toBe(true);

    state = nextChromeScrollState(state, 494);
    expect(state.hidden).toBe(false);
  });

  test("always shows near the top, even after a long downward scroll", () => {
    const hidden = nextChromeScrollState(initial, 900);
    expect(hidden.hidden).toBe(true);
    expect(nextChromeScrollState(hidden, 10).hidden).toBe(false);
  });

  test("keeps the previous state for a non-finite position", () => {
    expect(nextChromeScrollState(initial, Number.NaN)).toBe(initial);
  });
});

describe("useAutoHideChrome", () => {
  test("starts visible even when the page is restored mid-scroll", () => {
    setDocumentMetrics(500);

    const header = renderHarness();

    expect(header).toHaveAttribute("data-hidden", "false");
  });

  test("hides on downward scroll and returns on upward scroll", async () => {
    const header = renderHarness();

    scrollDocumentTo(300);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    scrollDocumentTo(290);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  });

  test("returns as soon as the page is back near the top", async () => {
    const header = renderHarness();

    scrollDocumentTo(500);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    scrollDocumentTo(8);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  });

  test("does not treat small two-way jitter as a scroll direction", async () => {
    const header = renderHarness();

    scrollDocumentTo(500);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    for (const top of [503, 500, 503, 500]) scrollDocumentTo(top);
    expect(header).toHaveAttribute("data-hidden", "true");
  });

  test("stays hidden when shrinking content clamps the page at the bottom", async () => {
    const header = renderHarness();

    scrollDocumentTo(900);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    // The stage collapses: the document loses 300px and the browser clamps the
    // scroll position to the new maximum. This used to arrive as an upward
    // scroll and reopen the chrome, which re-expanded the page in a loop.
    setDocumentMetrics(700, 1700, 1000);
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    // A real upward scroll below the new maximum still restores the chrome.
    setDocumentMetrics(690, 1700, 1000);
    window.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  });

  test("starts visible again when the route changes", async () => {
    const user = userEvent.setup();
    const header = renderHarness();

    scrollDocumentTo(500);
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    await user.click(screen.getByRole("button", { name: "Next page" }));

    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/next"));
    expect(header).toHaveAttribute("data-hidden", "false");
  });

  test("follows a page-level scroll root instead of the document", async () => {
    const root = document.createElement("div");
    root.setAttribute("data-scroll-root", "true");
    setRootMetrics(root, 0);
    document.body.append(root);

    const header = renderHarness();

    setRootMetrics(root, 300);
    root.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "true"));

    setRootMetrics(root, 280);
    root.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(header).toHaveAttribute("data-hidden", "false"));
  });

  test("stays visible when disabled", async () => {
    function DisabledHarness() {
      const hidden = useAutoHideChrome(false);
      return <header data-testid="header" data-hidden={hidden} />;
    }

    render(<MemoryRouter><DisabledHarness /></MemoryRouter>);
    const header = screen.getByTestId("header");

    scrollDocumentTo(300);
    scrollDocumentTo(600);

    expect(header).toHaveAttribute("data-hidden", "false");
  });
});
