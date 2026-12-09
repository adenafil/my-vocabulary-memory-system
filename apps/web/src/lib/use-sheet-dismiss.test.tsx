import { useRef } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { shouldDismissSheet, useSheetDismiss } from "./use-sheet-dismiss";

function Harness({ onDismiss, onPress }: { onDismiss: () => void; onPress?: () => void }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const { setContentNode } = useSheetDismiss({ overlayRef, onDismiss });
  return (
    <>
      <div ref={overlayRef} data-testid="overlay" />
      <div ref={setContentNode} data-testid="content" data-state="open">
        <textarea data-testid="field" />
        <button data-testid="button" onClick={onPress}>Press</button>
        <div data-testid="scroller" style={{ overflowX: "auto" }}>
          <div data-testid="scroller-child" />
        </div>
      </div>
    </>
  );
}

const originalWidth = window.innerWidth;

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
});

function touch(clientX: number, clientY: number, identifier = 1) {
  return { identifier, clientX, clientY };
}

function swipe(element: HTMLElement, fromX: number, toX: number, options: { y?: number } = {}) {
  const y = options.y ?? 40;
  fireEvent.touchStart(element, { touches: [touch(fromX, y)] });
  fireEvent.touchMove(element, { touches: [touch(fromX + (toX - fromX) / 2, y)] });
  fireEvent.touchMove(element, { touches: [touch(toX, y)] });
  fireEvent.touchEnd(element, { changedTouches: [touch(toX, y)] });
}

describe("sheet swipe dismissal", () => {
  test("asks to dismiss after a right swipe past the distance threshold", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);

    swipe(screen.getByTestId("content"), 40, 260);
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(300); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  test("springs back after a short right swipe", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");
    const overlay = screen.getByTestId("overlay");

    swipe(content, 40, 100);
    expect(content.style.transform).toContain("translate3d");
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
    expect(overlay.style.opacity).toBe("");
    expect(overlay.style.transition).toBe("");
  });

  test("springs back when the owner refuses the close", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    swipe(content, 40, 260);
    act(() => { vi.advanceTimersByTime(300); });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    act(() => { vi.advanceTimersByTime(100); });
    expect(content.style.transform).toContain("translate3d(0px");

    act(() => { vi.advanceTimersByTime(300); });
    expect(content.style.transform).toBe("");
  });

  test("ignores a mostly vertical drag so the body keeps scrolling", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    const allowed = fireEvent.touchMove(content, { touches: [touch(50, 180)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(50, 180)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(allowed).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("keeps scrolling when the first move is diagonal", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    const first = fireEvent.touchMove(content, { touches: [touch(54, 50)] });
    const second = fireEvent.touchMove(content, { touches: [touch(54, 200)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(54, 200)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("ignores a short sideways twitch before a scroll", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    const twitch = fireEvent.touchMove(content, { touches: [touch(50, 41)] });
    const scroll = fireEvent.touchMove(content, { touches: [touch(50, 180)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(50, 180)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(twitch).toBe(true);
    expect(scroll).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("never nudges the sheet once a scroll has started", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");
    const overlay = screen.getByTestId("overlay");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    fireEvent.touchMove(content, { touches: [touch(52, 52)] });
    fireEvent.touchMove(content, { touches: [touch(58, 90)] });
    const drift = fireEvent.touchMove(content, { touches: [touch(76, 180)] });
    const moreDrift = fireEvent.touchMove(content, { touches: [touch(84, 260)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(84, 260)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(drift).toBe(true);
    expect(moreDrift).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
    expect(overlay.style.opacity).toBe("");
  });

  test("keeps a vertical gesture vertical even if it turns sideways", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    fireEvent.touchMove(content, { touches: [touch(58, 90)] });
    const sideways = fireEvent.touchMove(content, { touches: [touch(160, 100)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(160, 100)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(sideways).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("starts the drag after a clearly horizontal move", () => {
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    const allowed = fireEvent.touchMove(content, { touches: [touch(80, 46)] });

    expect(allowed).toBe(false);
    expect(content.style.transform).toContain("translate3d(40px");
  });

  test("springs back when a drag returns to the starting point", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");
    const overlay = screen.getByTestId("overlay");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    fireEvent.touchMove(content, { touches: [touch(120, 40)] });
    fireEvent.touchMove(content, { touches: [touch(44, 40)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(44, 40)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
    expect(overlay.style.opacity).toBe("");
  });

  test("prevents the browser scroll only once the drag turns horizontal", () => {
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    fireEvent.touchStart(content, { touches: [touch(40, 40)] });
    const allowed = fireEvent.touchMove(content, { touches: [touch(100, 42)] });
    fireEvent.touchEnd(content, { changedTouches: [touch(100, 42)] });

    expect(allowed).toBe(false);
  });

  test("does not move on a left drag", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    swipe(content, 260, 40);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    // jsdom >= 31 serializes zero lengths as 0px instead of 0.
    expect(content.style.transform).toMatch(/^translate3d\(0px, 0(?:px)?, 0(?:px)?\)$/);
  });

  test("stays put when the viewport is above the mobile breakpoint", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const content = screen.getByTestId("content");

    swipe(content, 40, 260);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("never starts on a text field", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);

    swipe(screen.getByTestId("field"), 40, 260);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("content").style.transform).toBe("");
  });

  test("never starts inside a horizontal scroller", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<Harness onDismiss={onDismiss} />);
    const scroller = screen.getByTestId("scroller");
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 600 });
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 300 });

    swipe(screen.getByTestId("scroller-child"), 40, 260);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("content").style.transform).toBe("");
  });

  test("swallows the click that follows a drag", () => {
    const onDismiss = vi.fn();
    const onPress = vi.fn();
    render(<Harness onDismiss={onDismiss} onPress={onPress} />);
    const content = screen.getByTestId("content");
    const button = screen.getByTestId("button");

    swipe(content, 40, 100);
    fireEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("shouldDismissSheet", () => {
  test("uses 30% of the sheet width as the distance threshold", () => {
    expect(shouldDismissSheet(120, 390, 0)).toBe(true);
    expect(shouldDismissSheet(80, 390, 0)).toBe(false);
  });

  test("accepts a short, fast flick", () => {
    expect(shouldDismissSheet(60, 390, 0.8)).toBe(true);
    expect(shouldDismissSheet(12, 390, 0.8)).toBe(false);
  });
});
