import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { captureImageObjectPath, LIST_IMAGE_URL_REUSE_MS, preferCaptureImageUrl, useListImageSeenAt } from "./capture-prefetch";
import type { Capture } from "@/types/api";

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
