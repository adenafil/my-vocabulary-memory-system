import { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./sheet";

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

function ControlledSheet() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open sheet</button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetTitle>Swipeable details</SheetTitle>
          <SheetDescription>Drag the panel to the right on a phone.</SheetDescription>
        </SheetContent>
      </Sheet>
    </>
  );
}

function swipe(element: HTMLElement, fromX: number, toX: number, fromY: number, toY: number) {
  const touch = (clientX: number, clientY: number) => ({ identifier: 1, clientX, clientY });
  fireEvent.touchStart(element, { touches: [touch(fromX, fromY)], changedTouches: [touch(fromX, fromY)] });
  fireEvent.touchMove(element, { touches: [touch((fromX + toX) / 2, (fromY + toY) / 2)], changedTouches: [touch((fromX + toX) / 2, (fromY + toY) / 2)] });
  fireEvent.touchMove(element, { touches: [touch(toX, toY)], changedTouches: [touch(toX, toY)] });
  fireEvent.touchEnd(element, { changedTouches: [touch(toX, toY)] });
}

describe("Sheet swipe dismissal", () => {
  test("closes after a right swipe on a phone", () => {
    vi.useFakeTimers();
    render(<ControlledSheet />);
    const dialog = screen.getByRole("dialog");

    swipe(dialog, 40, 260, 40, 40);
    act(() => { vi.advanceTimersByTime(400); });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("stays open after a vertical drag", () => {
    vi.useFakeTimers();
    render(<ControlledSheet />);
    const dialog = screen.getByRole("dialog");

    swipe(dialog, 40, 44, 40, 220);
    act(() => { vi.advanceTimersByTime(400); });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("can swipe again after reopening", () => {
    vi.useFakeTimers();
    render(<ControlledSheet />);

    swipe(screen.getByRole("dialog"), 40, 260, 40, 40);
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open sheet" }));
    const reopened = screen.getByRole("dialog");
    swipe(reopened, 40, 260, 40, 40);
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("keeps the gesture alive under StrictMode", () => {
    vi.useFakeTimers();
    render(<StrictMode><ControlledSheet /></StrictMode>);

    swipe(screen.getByRole("dialog"), 40, 260, 40, 40);
    act(() => { vi.advanceTimersByTime(400); });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
