import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  captureSwipeCommitDistance,
  captureSwipeEdgeOffset,
  shouldCommitCaptureSwipe,
  useCaptureSwipe,
  type CaptureSwipeDirection,
} from "./use-capture-swipe";

function touch(clientX: number, clientY = 40, identifier = 1) {
  return { identifier, clientX, clientY };
}

type HarnessProps = {
  canNavigate?: (direction: CaptureSwipeDirection) => boolean;
  slidesContent?: boolean;
  resetKey?: string;
  onNavigate?: (direction: CaptureSwipeDirection) => void;
  onPress?: () => void;
  withScroller?: boolean;
};

function Harness({
  canNavigate = () => true,
  slidesContent = true,
  resetKey = "one",
  onNavigate = vi.fn(),
  onPress = vi.fn(),
  withScroller = false,
}: HarnessProps) {
  const { setSurfaceNode, setContentNode } = useCaptureSwipe({ canNavigate, onNavigate, slidesContent, resetKey });
  return <div ref={setSurfaceNode} data-testid="surface">
    {withScroller && <div data-testid="scroller" style={{ overflowX: "auto" }}><span data-testid="scroller-child" /></div>}
    <div ref={setContentNode} data-testid="content">
      <button type="button" data-testid="child" onClick={onPress}>Press</button>
    </div>
  </div>;
}

function swipe(element: HTMLElement, fromX: number, toX: number, y = 40) {
  fireEvent.touchStart(element, { touches: [touch(fromX, y)] });
  fireEvent.touchMove(element, { touches: [touch((fromX + toX) / 2, y)] });
  fireEvent.touchMove(element, { touches: [touch(toX, y)] });
  fireEvent.touchEnd(element, { changedTouches: [touch(toX, y)] });
}

const ORIGINAL_INNER_WIDTH = window.innerWidth;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: ORIGINAL_INNER_WIDTH });
});

describe("capture swipe decision helpers", () => {
  test("scales the commit distance with the stage, bounded on both ends", () => {
    expect(captureSwipeCommitDistance(200)).toBe(56);
    expect(captureSwipeCommitDistance(390)).toBe(97.5);
    expect(captureSwipeCommitDistance(1024)).toBe(120);
  });

  test("commits past the distance threshold or on a fast flick", () => {
    expect(shouldCommitCaptureSwipe(20, 390, 0)).toBe(false);
    expect(shouldCommitCaptureSwipe(98, 390, 0)).toBe(true);
    expect(shouldCommitCaptureSwipe(-98, 390, 0)).toBe(true);
    expect(shouldCommitCaptureSwipe(40, 390, 0.6)).toBe(true);
    expect(shouldCommitCaptureSwipe(40, 390, 0.4)).toBe(false);
    expect(shouldCommitCaptureSwipe(60, 390, 0.2)).toBe(false);
  });

  test("damps travel past an edge", () => {
    expect(captureSwipeEdgeOffset(-100)).toBe(-25);
    expect(captureSwipeEdgeOffset(400)).toBe(32);
    expect(captureSwipeEdgeOffset(0)).toBe(0);
  });
});

describe("useCaptureSwipe", () => {
  test("follows the finger and moves to the next capture on a left drag", () => {
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(120)] });
    expect(content.style.transform).toBe("translate3d(-100px, 0px, 0px)");

    fireEvent.touchEnd(surface, { changedTouches: [touch(120)] });
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(300); });

    expect(onNavigate).toHaveBeenCalledWith(1);
    expect(content.style.transform).toBe("");
    expect(content.style.transition).toBe("");
    expect(content.style.willChange).toBe("");
  });

  test("moves to the previous capture on a right drag", () => {
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(100)] });
    fireEvent.touchMove(surface, { touches: [touch(220)] });
    expect(content.style.transform).toBe("translate3d(120px, 0px, 0px)");
    fireEvent.touchEnd(surface, { changedTouches: [touch(220)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(onNavigate).toHaveBeenCalledWith(-1);
  });

  test("accepts a short fast flick and springs back a slow short drag", () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    now = 20;
    fireEvent.touchMove(surface, { touches: [touch(160)] });
    now = 40;
    fireEvent.touchEnd(surface, { changedTouches: [touch(160)] });
    act(() => { vi.advanceTimersByTime(300); });
    expect(onNavigate).toHaveBeenCalledWith(1);
    onNavigate.mockClear();

    now = 1_000;
    fireEvent.touchStart(surface, { touches: [touch(220)] });
    now = 1_010;
    fireEvent.touchMove(surface, { touches: [touch(160)] });
    expect(content.style.transform).toContain("translate3d(-60px");
    now = 1_500;
    fireEvent.touchEnd(surface, { changedTouches: [touch(160)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(onNavigate).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("resists at an edge and ignores directions with no target", () => {
    const onNavigate = vi.fn();
    render(<Harness canNavigate={direction => direction === -1} onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(120)] });
    expect(content.style.transform).toBe("translate3d(-25px, 0px, 0px)");
    fireEvent.touchEnd(surface, { changedTouches: [touch(120)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(onNavigate).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("ignores the gesture when neither direction has a target", () => {
    const onNavigate = vi.fn();
    render(<Harness canNavigate={() => false} onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    swipe(surface, 220, 100);

    expect(onNavigate).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
  });

  test("leaves mostly vertical drags to the native scroll", () => {
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(200, 40)] });
    fireEvent.touchMove(surface, { touches: [touch(180, 100)] });
    fireEvent.touchMove(surface, { touches: [touch(100, 100)] });
    fireEvent.touchEnd(surface, { changedTouches: [touch(100, 100)] });

    expect(content.style.transform).toBe("");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  test("suppresses the click after a drag but keeps taps working", () => {
    const onPress = vi.fn();
    const onNavigate = vi.fn();
    render(<Harness onPress={onPress} onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const child = screen.getByTestId("child");

    fireEvent.click(child);
    expect(onPress).toHaveBeenCalledTimes(1);

    swipe(surface, 220, 100);
    fireEvent.click(child);
    expect(onPress).toHaveBeenCalledTimes(1);

    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.click(child);
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  test("suppresses the click after a short drag that springs back", () => {
    const onPress = vi.fn();
    const onNavigate = vi.fn();
    render(<Harness onPress={onPress} onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");
    const child = screen.getByTestId("child");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(160)] });
    expect(content.style.transform).toContain("translate3d(-60px");
    fireEvent.touchEnd(surface, { changedTouches: [touch(160)] });
    expect(content.style.transform).toBe("translate3d(0px, 0px, 0px)");
    fireEvent.click(child);
    expect(onPress).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(400); });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(content.style.transform).toBe("");
    fireEvent.click(child);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test("lets horizontal scrollers keep their own swipe", () => {
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} withScroller />);
    const surface = screen.getByTestId("surface");
    const scroller = screen.getByTestId("scroller");
    const child = screen.getByTestId("scroller-child");
    Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 240 });
    Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 120 });

    fireEvent.touchStart(child, { touches: [touch(220)] });
    fireEvent.touchMove(child, { touches: [touch(120)] });
    fireEvent.touchEnd(child, { changedTouches: [touch(120)] });
    act(() => { vi.advanceTimersByTime(300); });

    expect(onNavigate).not.toHaveBeenCalled();
  });

  test("commits without animation when content does not slide", () => {
    const onNavigate = vi.fn();
    render(<Harness slidesContent={false} onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(100)] });
    expect(content.style.transform).toBe("");
    fireEvent.touchEnd(surface, { changedTouches: [touch(100)] });

    expect(onNavigate).toHaveBeenCalledWith(1);
    expect(content.style.transform).toBe("");
  });

  test("honors reduced motion by committing immediately", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    const onNavigate = vi.fn();
    render(<Harness onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(100)] });
    fireEvent.touchEnd(surface, { changedTouches: [touch(100)] });

    expect(onNavigate).toHaveBeenCalledWith(1);
    expect(content.style.transform).toBe("");
  });

  test("clears a live drag when the reset key changes", () => {
    const onNavigate = vi.fn();
    const { rerender } = render(<Harness resetKey="one" onNavigate={onNavigate} />);
    const surface = screen.getByTestId("surface");
    const content = screen.getByTestId("content");

    fireEvent.touchStart(surface, { touches: [touch(220)] });
    fireEvent.touchMove(surface, { touches: [touch(120)] });
    expect(content.style.transform).toBe("translate3d(-100px, 0px, 0px)");

    rerender(<Harness resetKey="two" onNavigate={onNavigate} />);
    expect(content.style.transform).toBe("");

    fireEvent.touchEnd(surface, { changedTouches: [touch(120)] });
    act(() => { vi.advanceTimersByTime(300); });
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
