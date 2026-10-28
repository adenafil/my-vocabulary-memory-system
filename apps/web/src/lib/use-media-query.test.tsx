import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useMediaQuery } from "./use-media-query";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query === "(max-width: 1023.98px)" && matches; },
    media: query,
    onchange: null,
    addEventListener: (_event: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_event: string, listener: () => void) => { listeners.delete(listener); },
    addListener: (listener: () => void) => { listeners.add(listener); },
    removeListener: (listener: () => void) => { listeners.delete(listener); },
    dispatchEvent: () => false,
  }));
  return {
    setMatches(next: boolean) {
      matches = next;
      for (const listener of [...listeners]) listener();
    },
    listenerCount: () => listeners.size,
  };
}

test("re-renders when the media query changes and unsubscribes on unmount", () => {
  const media = stubMedia(false);
  const { result, unmount } = renderHook(() => useMediaQuery("(max-width: 1023.98px)"));
  expect(result.current).toBe(false);

  act(() => media.setMatches(true));
  expect(result.current).toBe(true);

  act(() => media.setMatches(false));
  expect(result.current).toBe(false);

  unmount();
  expect(media.listenerCount()).toBe(0);
});

test("uses the fallback when matchMedia is unavailable", () => {
  vi.stubGlobal("matchMedia", undefined);
  const { result } = renderHook(() => useMediaQuery("(max-width: 1023.98px)", true));
  expect(result.current).toBe(true);
});
