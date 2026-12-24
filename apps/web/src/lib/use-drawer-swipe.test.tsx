import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useDrawerSwipe } from "./use-drawer-swipe";

const originalWidth = window.innerWidth;

function Harness({
  initialOpen = false,
  onOpenChange,
  onPress,
  extraLayer = false,
}: {
  initialOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onPress?: () => void;
  extraLayer?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const { setOverlayNode, setContentNode } = useDrawerSwipe({
    open,
    onOpenChange: value => {
      setOpen(value);
      onOpenChange?.(value);
    },
  });
  return (
    <>
      <button type="button" data-testid="outside-button" onClick={onPress}>Outside</button>
      <div data-testid="page">
        Page
        <textarea data-testid="field" />
        <div data-testid="scroller" style={{ overflowX: "auto" }}>
          <div data-testid="scroller-child" />
        </div>
      </div>
      {extraLayer && <div role="dialog" data-state="open" data-testid="other-dialog" />}
      {open && (
        <>
          <div ref={setOverlayNode} data-testid="overlay" data-state="open" />
          <div ref={setContentNode} data-testid="drawer" data-state="open" role="dialog">
            <textarea data-testid="drawer-field" />
            <button type="button" data-testid="drawer-button" onClick={onPress}>Drawer press</button>
            <div data-testid="drawer-scroller" style={{ overflowX: "auto" }}>
              <div data-testid="drawer-scroller-child" />
            </div>
          </div>
        </>
      )}
    </>
  );
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
});

function touch(clientX: number, clientY: number, identifier = 1) {
  return { identifier, clientX, clientY };
}

function touchStart(element: HTMLElement, x: number, y = 40) {
  fireEvent.touchStart(element, { touches: [touch(x, y)] });
}

function touchMove(element: HTMLElement, x: number, y = 40) {
  return fireEvent.touchMove(element, { touches: [touch(x, y)] });
}

function touchEnd(element: HTMLElement, x: number, y = 40) {
  fireEvent.touchEnd(element, { changedTouches: [touch(x, y)] });
}

function makeScrollable(element: HTMLElement) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: 600 });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: 300 });
}

function transformX(element: HTMLElement) {
  const match = element.style.transform.match(/translate3d\((-?[\d.]+)px/);
  return match ? Number(match[1]) : Number.NaN;
}

describe("drawer swipe gestures", () => {
  test("opens after a right swipe and follows the finger", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 40, 40);
    // The axis-lock travel is a dead zone: at 16px the drawer is still fully
    // offscreen instead of popping in by the gain-scaled lock distance.
    expect(touchMove(page, 56, 42)).toBe(false);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    const drawer = screen.getByTestId("drawer");
    expect(drawer.style.transform).toContain("translate3d(-390px");
    expect(drawer.style.animation).toBe("none");

    expect(touchMove(page, 100, 42)).toBe(false);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(drawer.style.transform).toContain("translate3d(-313px");
    expect(Number(screen.getByTestId("overlay").style.opacity)).toBeCloseTo(77 / 390);
    expect(drawer.style.transition).toBe("none");
    expect(drawer.style.willChange).toBe("transform");
    expect(screen.getByTestId("overlay").style.animation).toBe("none");
    expect(screen.getByTestId("overlay").style.willChange).toBe("opacity");

    touchMove(page, 220, 42);
    expect(drawer.style.transform).toContain("translate3d(-103px");

    touchEnd(page, 220, 42);
    act(() => { vi.advanceTimersByTime(400); });

    expect(screen.getByTestId("drawer").style.transform).toBe("");
    expect(screen.getByTestId("drawer").style.transition).toBe("");
    expect(screen.getByTestId("overlay").style.opacity).toBe("");
    // Animation stays suppressed for this mount so clearing the transform
    // cannot restart the CSS enter animation.
    expect(screen.getByTestId("drawer").style.animation).toBe("none");
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  test("springs back closed after a short right swipe and swallows the click", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    const onPress = vi.fn();
    render(<Harness onOpenChange={onOpenChange} onPress={onPress} />);
    const button = screen.getByTestId("outside-button");

    touchStart(button, 40, 40);
    touchMove(button, 62, 40);
    expect(screen.getByTestId("drawer").style.transform).toContain("translate3d(-379.5px");
    touchEnd(button, 62, 40);

    fireEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);

    act(() => { vi.advanceTimersByTime(400); });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  test("opens on a fast short flick", () => {
    vi.useFakeTimers();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 40, 40);
    now += 10;
    touchMove(page, 65, 40);
    now += 10;
    touchEnd(page, 90, 40);
    act(() => { vi.advanceTimersByTime(400); });

    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("drawer")).toBeInTheDocument();
  });

  test("scales the opening drag so a short swipe from the right corner opens the drawer", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 300, 40);
    touchMove(page, 380, 42);
    const drawer = screen.getByTestId("drawer");
    expect(drawer.style.transform).toContain("translate3d(-278px");
    expect(Number(screen.getByTestId("overlay").style.opacity)).toBeCloseTo(112 / 390);
    touchEnd(page, 380, 42);
    act(() => { vi.advanceTimersByTime(400); });

    // 112px is below the uncapped 30% threshold (117px) but past the 96px cap.
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("drawer").style.transform).toBe("");
  });

  test("clamps the drawer drag to the viewport width", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 20, 40);
    touchMove(page, 380, 42);
    const drawer = screen.getByTestId("drawer");
    expect(drawer.style.transform).toContain("translate3d(0px, 0px, 0px)");
    expect(screen.getByTestId("overlay").style.opacity).toBe("1");
    touchEnd(page, 380, 42);
    act(() => { vi.advanceTimersByTime(400); });

    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("drawer").style.transform).toBe("");
  });

  test("measures the drawer width once per closing drag", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");
    const measure = vi.spyOn(drawer, "getBoundingClientRect");

    touchStart(drawer, 300, 40);
    touchMove(drawer, 240, 42);
    expect(measure).toHaveBeenCalledTimes(1);
    touchMove(drawer, 180, 42);
    touchMove(drawer, 120, 42);
    expect(measure).toHaveBeenCalledTimes(1);

    touchEnd(drawer, 120, 42);
    act(() => { vi.advanceTimersByTime(300); });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  test("grabs a spring-back animation and continues the drag", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");

    touchStart(drawer, 300, 40);
    touchMove(drawer, 278, 40);
    touchEnd(drawer, 278, 40);
    // The spring-back toward open is now animating; grabbing it must not wait.
    touchStart(drawer, 300, 40);
    touchMove(drawer, 240, 42);
    expect(transformX(drawer)).toBeCloseTo(-59.4);
    touchMove(drawer, 100, 42);
    expect(transformX(drawer)).toBeCloseTo(-248.4);
    touchEnd(drawer, 100, 42);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  test("grabs a closing settle animation and pulls the drawer back from its frozen position", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 40, 40);
    touchMove(page, 62, 40);
    touchEnd(page, 62, 40);
    // The cancelled opening is animating closed; the drawer element still
    // exists until the settle completes.
    const drawer = screen.getByTestId("drawer");
    touchStart(drawer, 100, 40);
    touchMove(drawer, 300, 42);
    // Frozen at -390px, then pulled right by (200 - 16) * 1.35 = 248.4px.
    expect(transformX(drawer)).toBeCloseTo(-141.6);
    touchEnd(drawer, 300, 42);
    act(() => { vi.advanceTimersByTime(300); });

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  test("ignores vertical drags, wrong-direction swipes, and the guarded left edge", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 200, 40);
    expect(touchMove(page, 200, 180)).toBe(true);
    touchMove(page, 320, 180);
    touchEnd(page, 320, 180);
    expect(onOpenChange).not.toHaveBeenCalled();

    touchStart(page, 300, 40);
    touchMove(page, 100, 42);
    touchEnd(page, 100, 42);
    expect(onOpenChange).not.toHaveBeenCalled();

    touchStart(page, 12, 40);
    touchMove(page, 220, 40);
    touchEnd(page, 220, 40);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  test("ignores text fields, horizontal scrollers, and open dialogs when opening", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);

    const field = screen.getByTestId("field");
    touchStart(field, 40, 40);
    touchMove(field, 220, 42);
    touchEnd(field, 220, 42);

    const scroller = screen.getByTestId("scroller");
    makeScrollable(scroller);
    const scrollerChild = screen.getByTestId("scroller-child");
    touchStart(scrollerChild, 40, 40);
    touchMove(scrollerChild, 220, 42);
    touchEnd(scrollerChild, 220, 42);

    expect(onOpenChange).not.toHaveBeenCalled();
    cleanup();

    render(<Harness onOpenChange={onOpenChange} extraLayer />);
    const page = screen.getByTestId("page");
    touchStart(page, 40, 40);
    touchMove(page, 220, 42);
    touchEnd(page, 220, 42);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("closes after a left swipe and follows the finger", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");

    touchStart(drawer, 300, 40);
    expect(touchMove(drawer, 240, 42)).toBe(false);
    expect(drawer.style.transform).toContain("translate3d(-59.4px");
    expect(Number(screen.getByTestId("overlay").style.opacity)).toBeCloseTo(1 - 59.4 / 390);

    touchMove(drawer, 100, 42);
    expect(drawer.style.transform).toContain("translate3d(-248.4px");

    touchEnd(drawer, 100, 42);
    expect(drawer.style.transform).toContain("translate3d(-390px");
    act(() => { vi.advanceTimersByTime(300); });

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  test("closes on a fast short left flick", () => {
    vi.useFakeTimers();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");

    touchStart(drawer, 300, 40);
    now += 10;
    touchMove(drawer, 270, 40);
    now += 10;
    touchEnd(drawer, 240, 40);
    act(() => { vi.advanceTimersByTime(300); });

    // 60px of finger travel draws 59.4px after the dead zone (below 117px); the flick velocity commits.
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  test("springs back open after a short left swipe and ignores a right swipe", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");

    touchStart(drawer, 300, 40);
    touchMove(drawer, 278, 40);
    touchEnd(drawer, 278, 40);
    act(() => { vi.advanceTimersByTime(400); });

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("drawer").style.transform).toBe("");
    expect(screen.getByTestId("overlay").style.opacity).toBe("");

    touchStart(drawer, 100, 40);
    touchMove(drawer, 260, 40);
    touchEnd(drawer, 260, 40);
    expect(drawer.style.transform).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("keeps vertical scrolling, text fields, and horizontal scrollers working inside the drawer", () => {
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");

    touchStart(drawer, 200, 40);
    expect(touchMove(drawer, 200, 180)).toBe(true);
    touchEnd(drawer, 200, 180);
    expect(drawer.style.transform).toBe("");

    const field = screen.getByTestId("drawer-field");
    touchStart(field, 300, 40);
    touchMove(field, 100, 40);
    touchEnd(field, 100, 40);
    expect(drawer.style.transform).toBe("");

    const scroller = screen.getByTestId("drawer-scroller");
    makeScrollable(scroller);
    const scrollerChild = screen.getByTestId("drawer-scroller-child");
    touchStart(scrollerChild, 300, 40);
    touchMove(scrollerChild, 100, 40);
    touchEnd(scrollerChild, 100, 40);
    expect(drawer.style.transform).toBe("");

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("stays inert above the drawer breakpoint", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.useFakeTimers();
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const page = screen.getByTestId("page");

    touchStart(page, 40, 40);
    touchMove(page, 220, 42);
    touchEnd(page, 220, 42);
    expect(onOpenChange).not.toHaveBeenCalled();

    cleanup();
    render(<Harness initialOpen onOpenChange={onOpenChange} />);
    const drawer = screen.getByTestId("drawer");
    touchStart(drawer, 300, 40);
    touchMove(drawer, 100, 42);
    touchEnd(drawer, 100, 42);
    expect(drawer.style.transform).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
