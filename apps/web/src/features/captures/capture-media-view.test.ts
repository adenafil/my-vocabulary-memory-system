import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  CAPTURE_MEDIA_VIEW_STORAGE_KEY,
  readCaptureMediaViewPreference,
  writeCaptureMediaViewPreference,
} from "./capture-media-view";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

test("opens image first until the owner chooses video", () => {
  expect(readCaptureMediaViewPreference()).toBe("image");

  writeCaptureMediaViewPreference("video");

  expect(window.localStorage.getItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY)).toBe("video");
  expect(readCaptureMediaViewPreference()).toBe("video");
});

test("falls back to image for an unknown stored value", () => {
  window.localStorage.setItem(CAPTURE_MEDIA_VIEW_STORAGE_KEY, "gallery");

  expect(readCaptureMediaViewPreference()).toBe("image");
});

test("keeps working when storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Storage is blocked", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage is blocked", "SecurityError");
  });

  expect(readCaptureMediaViewPreference()).toBe("image");
  expect(() => writeCaptureMediaViewPreference("video")).not.toThrow();
});
