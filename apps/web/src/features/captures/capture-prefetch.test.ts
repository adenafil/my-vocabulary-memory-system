import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { captureImageObjectPath, LIST_IMAGE_URL_REUSE_MS, preferCaptureImageUrl, useCaptureIntentPrefetch, useListImageSeenAt } from "./capture-prefetch";
import { getCapture } from "./capture-api";
import type { Capture } from "@/types/api";

vi.mock("./capture-api", () => ({ getCapture: vi.fn() }));

const mockedGetCapture = vi.mocked(getCapture);

function imageCapture(id: string, imageUrl: string | null): Capture {
  return { id, imageUrl } as Capture;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("capture image URL reuse", () => {
  const now = 1_800_000_000_000;
  const listUrl = "https://cdn.example/display/capture-1.webp?X-Amz-Date=1&X-Amz-Signature=list";
  const detailUrl = "https://cdn.example/display/capture-1.webp?X-Amz-Date=2&X-Amz-Signature=detail";

  test("compares the object path instead of the presigned query string", () => {
    expect(captureImageObjectPath(listUrl)).toBe("/display/capture-1.webp");
    expect(captureImageObjectPath("/api/v1/captures/capture-1/image?v=2")).toBe("/api/v1/captures/capture-1/image");
    expect(captureImageObjectPath(null)).toBeNull();
  });

  test("keeps the already loaded list URL while its presign is young", () => {
    const detail = imageCapture("capture-1", detailUrl);
    const listItem = imageCapture("capture-1", listUrl);

    expect(preferCaptureImageUrl(detail, listItem, now - 60_000, now).imageUrl).toBe(listUrl);
  });

  test("uses the fresh detail URL once the list URL is near expiry", () => {
    const detail = imageCapture("capture-1", detailUrl);
    const listItem = imageCapture("capture-1", listUrl);

    expect(preferCaptureImageUrl(detail, listItem, now - LIST_IMAGE_URL_REUSE_MS - 1, now).imageUrl).toBe(detailUrl);
  });

  test("uses the detail URL when the list points at a different object", () => {
    const detail = imageCapture("capture-1", detailUrl);
    const listItem = imageCapture("capture-1", "https://cdn.example/display/capture-2.webp?X-Amz-Signature=list");

    expect(preferCaptureImageUrl(detail, listItem, now, now).imageUrl).toBe(detailUrl);
  });

  test("falls back to the detail URL when the list has no image", () => {
    const detail = imageCapture("capture-1", detailUrl);

    expect(preferCaptureImageUrl(detail, imageCapture("capture-1", null), now, now).imageUrl).toBe(detailUrl);
  });
});

describe("list image ages", () => {
  test("keeps an earlier page's URL old when a later page is appended", () => {
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const first = imageCapture("capture-1", "https://cdn.example/display/capture-1.webp?X-Amz-Signature=first");
    const second = imageCapture("capture-2", "https://cdn.example/display/capture-2.webp?X-Amz-Signature=second");
    const { result, rerender } = renderHook(({ items, updatedAt }: { items: Capture[]; updatedAt: number }) => useListImageSeenAt(items, updatedAt), { initialProps: { items: [first], updatedAt: now } });

    now += 11 * 60_000;
    rerender({ items: [first, second], updatedAt: now });

    expect(result.current.get(first.imageUrl!)).toBe(1_800_000_000_000);
    expect(result.current.get(second.imageUrl!)).toBe(now);
  });

  test("treats a freshly signed URL as young even when the item was listed before", () => {
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const oldUrl = "https://cdn.example/display/capture-1.webp?X-Amz-Signature=old";
    const newUrl = "https://cdn.example/display/capture-1.webp?X-Amz-Signature=new";
    const { result, rerender } = renderHook(({ items, updatedAt }: { items: Capture[]; updatedAt: number }) => useListImageSeenAt(items, updatedAt), { initialProps: { items: [imageCapture("capture-1", oldUrl)], updatedAt: now } });

    now += 11 * 60_000;
    rerender({ items: [imageCapture("capture-1", newUrl)], updatedAt: now });

    expect(result.current.has(oldUrl)).toBe(false);
    expect(result.current.get(newUrl)).toBe(now);
  });

  test("uses the cached list response time instead of mount time for existing URLs", () => {
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const cachedAt = now - 11 * 60_000;
    const url = "https://cdn.example/display/capture-1.webp?X-Amz-Signature=cached";
    const { result } = renderHook(() => useListImageSeenAt([imageCapture("capture-1", url)], cachedAt));

    expect(result.current.get(url)).toBe(cachedAt);
    expect(preferCaptureImageUrl(imageCapture("capture-1", "https://cdn.example/display/capture-1.webp?X-Amz-Signature=detail"), imageCapture("capture-1", url), result.current.get(url)!, now).imageUrl).toContain("Signature=detail");
  });
});

describe("capture intent prefetch", () => {
  beforeEach(() => {
    mockedGetCapture.mockReset();
    mockedGetCapture.mockResolvedValue({ capture: imageCapture("capture-1", null) } as never);
  });

  function wrapper(client: QueryClient) {
    return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  }

  function testClient() {
    return new QueryClient({ defaultOptions: { queries: { retry: false } } });
  }

  test("warms the detail query immediately for a deliberate intent", async () => {
    const client = testClient();
    const { result } = renderHook(() => useCaptureIntentPrefetch(imageCapture("capture-1", null)), { wrapper: wrapper(client) });

    act(() => result.current.now());

    await waitFor(() => expect(mockedGetCapture).toHaveBeenCalledTimes(1));
    expect(mockedGetCapture).toHaveBeenCalledWith("capture-1");
    expect(client.getQueryData(["capture", "capture-1"])).toEqual({ capture: imageCapture("capture-1", null) });
  });

  test("waits out a pointer crossing before spending the request", async () => {
    const client = testClient();
    const { result } = renderHook(() => useCaptureIntentPrefetch(imageCapture("capture-1", null), { delayMs: 10 }), { wrapper: wrapper(client) });

    act(() => result.current.schedule());
    expect(mockedGetCapture).not.toHaveBeenCalled();

    await waitFor(() => expect(mockedGetCapture).toHaveBeenCalledTimes(1));
  });

  test("cancels a scheduled prefetch when the pointer leaves", async () => {
    const client = testClient();
    const { result } = renderHook(() => useCaptureIntentPrefetch(imageCapture("capture-1", null), { delayMs: 10 }), { wrapper: wrapper(client) });

    act(() => result.current.schedule());
    act(() => result.current.cancel());

    await new Promise(resolve => window.setTimeout(resolve, 40));
    expect(mockedGetCapture).not.toHaveBeenCalled();
  });

  test("is a no-op without a QueryClient", async () => {
    const { result } = renderHook(() => useCaptureIntentPrefetch(imageCapture("capture-1", null)));

    act(() => result.current.now());
    await new Promise(resolve => window.setTimeout(resolve, 20));

    expect(mockedGetCapture).not.toHaveBeenCalled();
  });
});
