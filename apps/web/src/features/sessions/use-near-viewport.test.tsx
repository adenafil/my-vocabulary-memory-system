import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useNearViewport } from "./use-near-viewport";

function Probe() {
  const { ref, near } = useNearViewport<HTMLDivElement>();
  return <div ref={ref} data-testid="probe">{near ? "full" : "preview"}</div>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useNearViewport", () => {
  test("renders full immediately without IntersectionObserver", () => {
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("full");
  });

  test("activates before paint when the element is already close to the viewport", () => {
    const observe = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      observe = observe;
      disconnect() {}
    });
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("full");
    expect(observe).not.toHaveBeenCalled();
  });

  test("stays light until an offscreen row approaches the viewport", () => {
    const observers: Array<{ callback: IntersectionObserverCallback; target: Element; disconnected: boolean }> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) { observers.push({ callback: this.callback, target, disconnected: false }); }
      disconnect() { const entry = observers.find(item => item.target === this.target); if (entry) entry.disconnected = true; }
      target: Element | null = null;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 5000, bottom: 6000, left: 0, right: 300, width: 300, height: 1000, x: 0, y: 5000, toJSON: () => ({}),
    });

    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("preview");
    expect(observers).toHaveLength(1);

    act(() => {
      observers[0]!.callback([{ target: observers[0]!.target, isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(screen.getByTestId("probe")).toHaveTextContent("full");
  });
});
