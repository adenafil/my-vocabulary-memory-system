import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  DEFAULT_VIEWPORT,
  LOCKED_VIEWPORT,
  ZOOM_LOCK_EVENT,
  ZOOM_LOCK_STORAGE_KEY,
  installZoomLock,
  isZoomLockEnabled,
  setZoomLockEnabled,
} from "./zoom-lock";

let cleanup: () => void;

beforeEach(() => {
  window.localStorage.clear();
  document.head.innerHTML = `<meta name="viewport" content="${DEFAULT_VIEWPORT}">`;
  delete document.documentElement.dataset.zoomLock;
  cleanup = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.head.innerHTML = "";
  delete document.documentElement.dataset.zoomLock;
});

function viewportMeta() {
  return document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
}

test("leaves the page alone until the owner locks zoom", () => {
  cleanup = installZoomLock();

  expect(isZoomLockEnabled()).toBe(false);
  expect(viewportMeta()).toHaveAttribute("content", DEFAULT_VIEWPORT);
  expect(document.documentElement.dataset.zoomLock).toBe("off");

  const wheel = new WheelEvent("wheel", { ctrlKey: true, cancelable: true });
  window.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
});

test("locks the viewport, touch gestures, and ctrl + wheel", () => {
  cleanup = installZoomLock();
  setZoomLockEnabled(true);

  expect(isZoomLockEnabled()).toBe(true);
  expect(window.localStorage.getItem(ZOOM_LOCK_STORAGE_KEY)).toBe("1");
  expect(viewportMeta()).toHaveAttribute("content", LOCKED_VIEWPORT);
  expect(document.documentElement.dataset.zoomLock).toBe("on");

  const ctrlWheel = new WheelEvent("wheel", { ctrlKey: true, cancelable: true });
  window.dispatchEvent(ctrlWheel);
  expect(ctrlWheel.defaultPrevented).toBe(true);

  const plainWheel = new WheelEvent("wheel", { cancelable: true });
  window.dispatchEvent(plainWheel);
  expect(plainWheel.defaultPrevented).toBe(false);

  const gesture = new Event("gesturestart", { cancelable: true });
  window.dispatchEvent(gesture);
  expect(gesture.defaultPrevented).toBe(true);
});

test("restores normal zoom when the owner turns the lock off", () => {
  cleanup = installZoomLock();
  setZoomLockEnabled(true);
  setZoomLockEnabled(false);

  expect(isZoomLockEnabled()).toBe(false);
  expect(window.localStorage.getItem(ZOOM_LOCK_STORAGE_KEY)).toBeNull();
  expect(viewportMeta()).toHaveAttribute("content", DEFAULT_VIEWPORT);
  expect(document.documentElement.dataset.zoomLock).toBe("off");

  const wheel = new WheelEvent("wheel", { ctrlKey: true, cancelable: true });
  window.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
});

test("keeps the lock on this page view when storage refuses the write", () => {
  cleanup = installZoomLock();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage is blocked", "SecurityError");
  });

  setZoomLockEnabled(true);

  expect(isZoomLockEnabled()).toBe(true);
  expect(document.documentElement.dataset.zoomLock).toBe("on");
  expect(viewportMeta()).toHaveAttribute("content", LOCKED_VIEWPORT);

  const wheel = new WheelEvent("wheel", { ctrlKey: true, cancelable: true });
  window.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);

  const gesture = new Event("gesturestart", { cancelable: true });
  window.dispatchEvent(gesture);
  expect(gesture.defaultPrevented).toBe(true);
});

test("notifies the settings switch after a local change", () => {
  const listener = vi.fn();
  window.addEventListener(ZOOM_LOCK_EVENT, listener);

  setZoomLockEnabled(true);

  expect(listener).toHaveBeenCalledOnce();
  window.removeEventListener(ZOOM_LOCK_EVENT, listener);
});

test("follows a choice made in another tab", () => {
  cleanup = installZoomLock();
  window.localStorage.setItem(ZOOM_LOCK_STORAGE_KEY, "1");

  window.dispatchEvent(new StorageEvent("storage", { key: ZOOM_LOCK_STORAGE_KEY, newValue: "1" }));

  expect(viewportMeta()).toHaveAttribute("content", LOCKED_VIEWPORT);
  expect(document.documentElement.dataset.zoomLock).toBe("on");
});
