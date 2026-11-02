import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ZoomLockSetting } from "./zoom-lock-setting";
import { DEFAULT_VIEWPORT, LOCKED_VIEWPORT, ZOOM_LOCK_STORAGE_KEY } from "./zoom-lock";

beforeEach(() => {
  window.localStorage.clear();
  document.head.innerHTML = `<meta name="viewport" content="${DEFAULT_VIEWPORT}">`;
  delete document.documentElement.dataset.zoomLock;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.head.innerHTML = "";
  delete document.documentElement.dataset.zoomLock;
});

test("toggles page zoom lock and saves the choice on this device", async () => {
  const user = userEvent.setup();
  render(<ZoomLockSetting />);

  const toggle = screen.getByRole("switch", { name: "Lock page zoom" });
  expect(toggle).toHaveAttribute("aria-checked", "false");

  await user.click(toggle);

  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(window.localStorage.getItem(ZOOM_LOCK_STORAGE_KEY)).toBe("1");
  expect(document.querySelector('meta[name="viewport"]')).toHaveAttribute("content", LOCKED_VIEWPORT);

  await user.click(toggle);

  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(window.localStorage.getItem(ZOOM_LOCK_STORAGE_KEY)).toBeNull();
  expect(document.querySelector('meta[name="viewport"]')).toHaveAttribute("content", DEFAULT_VIEWPORT);
});

test("starts locked when this device already saved the choice", () => {
  window.localStorage.setItem(ZOOM_LOCK_STORAGE_KEY, "1");
  render(<ZoomLockSetting />);

  expect(screen.getByRole("switch", { name: "Lock page zoom" })).toHaveAttribute("aria-checked", "true");
});

test("keeps the switch on when this device cannot save the choice", async () => {
  const user = userEvent.setup();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage is blocked", "SecurityError");
  });
  render(<ZoomLockSetting />);

  const toggle = screen.getByRole("switch", { name: "Lock page zoom" });
  await user.click(toggle);

  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(document.documentElement.dataset.zoomLock).toBe("on");
});
