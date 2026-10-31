import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useLongPress } from "./use-long-press";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function Harness({ onLongPress, onClick, disabled = false }: { onLongPress: () => void; onClick?: () => void; disabled?: boolean }) {
  const handlers = useLongPress({ onLongPress, disabled });
  return <button type="button" {...handlers} onClick={onClick}>Hold me</button>;
}

function pointerDown(target: HTMLElement, pointerId = 1) {
  fireEvent.pointerDown(target, { button: 0, clientX: 10, clientY: 10, pointerId });
}

describe("long press", () => {
  test("fires after the hold delay and swallows the release click", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Harness onLongPress={onLongPress} onClick={onClick} />);
    const button = screen.getByRole("button");

    pointerDown(button);
    act(() => vi.advanceTimersByTime(499));
    expect(onLongPress).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(onLongPress).toHaveBeenCalledTimes(1);

    fireEvent.pointerUp(button, { pointerId: 1 });
    fireEvent.click(button, { detail: 1 });
    expect(onClick).not.toHaveBeenCalled();

    pointerDown(button, 2);
    fireEvent.pointerUp(button, { pointerId: 2 });
    fireEvent.click(button, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("does not swallow a keyboard activation after a hold", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    render(<Harness onLongPress={onLongPress} onClick={onClick} />);
    const button = screen.getByRole("button");

    pointerDown(button, 1);
    act(() => vi.advanceTimersByTime(500));
    expect(onLongPress).toHaveBeenCalledTimes(1);

    // The release happened outside the tile, so the hook never saw a pointer
    // click. Pressing Enter on the focused control must still work.
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    fireEvent.click(button, { detail: 0 });

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("allows another hold after the first one fires", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    render(<Harness onLongPress={onLongPress} />);
    const button = screen.getByRole("button");

    pointerDown(button, 1);
    act(() => vi.advanceTimersByTime(500));
    expect(onLongPress).toHaveBeenCalledTimes(1);

    // The release can land outside the tile after it re-renders. A later hold
    // from a new touch must still start rather than be mistaken for a second
    // finger on the old press.
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    pointerDown(button, 2);
    act(() => vi.advanceTimersByTime(500));

    expect(onLongPress).toHaveBeenCalledTimes(2);
  });

  test("cancels when the pointer moves past the tolerance", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    render(<Harness onLongPress={onLongPress} />);
    const button = screen.getByRole("button");

    pointerDown(button);
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 30, clientY: 10 });
    act(() => vi.advanceTimersByTime(600));

    expect(onLongPress).not.toHaveBeenCalled();
  });

  test("cancels a short tap before the delay", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    render(<Harness onLongPress={onLongPress} />);
    const button = screen.getByRole("button");

    pointerDown(button);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerUp(button, { pointerId: 1 });
    act(() => vi.advanceTimersByTime(300));

    expect(onLongPress).not.toHaveBeenCalled();
  });

  test("does nothing while disabled", () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    render(<Harness onLongPress={onLongPress} disabled />);

    pointerDown(screen.getByRole("button"));
    act(() => vi.advanceTimersByTime(600));

    expect(onLongPress).not.toHaveBeenCalled();
  });
});
