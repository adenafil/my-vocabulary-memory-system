import { afterEach, describe, expect, test, vi } from "vitest";
import { watchForStaleChunks } from "./stale-chunk-reload";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => values.set(key, value)),
  };
}

function preloadError() {
  return new Event("vite:preloadError", { cancelable: true });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("watchForStaleChunks", () => {
  test("reloads once when a deploy removed the imported chunk", () => {
    const reload = vi.fn();
    const storage = memoryStorage();
    const stop = watchForStaleChunks({ reload, storage, now: () => 1_000 });
    const event = preloadError();

    window.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith("wordkeep-chunk-reload-at", "1000");
    stop();
  });

  test("keeps the original error during the guard window instead of looping", () => {
    const reload = vi.fn();
    const storage = memoryStorage({ "wordkeep-chunk-reload-at": "1000" });
    const stop = watchForStaleChunks({ reload, storage, now: () => 2_000 });
    const event = preloadError();

    window.dispatchEvent(event);

    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    stop();
  });

  test("reloads again once the guard window has passed", () => {
    const reload = vi.fn();
    const storage = memoryStorage({ "wordkeep-chunk-reload-at": "1000" });
    const stop = watchForStaleChunks({ reload, storage, now: () => 20_000 });
    const event = preloadError();

    window.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    stop();
  });

  test("leaves the error alone when storage is unavailable", () => {
    const reload = vi.fn();
    const stop = watchForStaleChunks({ reload, storage: null, now: () => 1_000 });
    const event = preloadError();

    window.dispatchEvent(event);

    expect(reload).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    stop();
  });

  test("stops listening after cleanup", () => {
    const reload = vi.fn();
    const stop = watchForStaleChunks({ reload, storage: memoryStorage(), now: () => 1_000 });
    stop();

    window.dispatchEvent(preloadError());

    expect(reload).not.toHaveBeenCalled();
  });
});
