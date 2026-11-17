import { afterEach, describe, expect, test, vi } from "vitest";
import {
  canCopyScreenshotToClipboard,
  copyScreenshotToClipboard,
  fitScreenshotSize,
  prepareScreenshotImage,
} from "./screenshot-clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fitScreenshotSize", () => {
  test("shrinks a landscape frame to the token-friendly long edge", () => {
    expect(fitScreenshotSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
  });

  test("shrinks a portrait screenshot by its long edge", () => {
    expect(fitScreenshotSize(1080, 2400)).toEqual({ width: 576, height: 1280 });
  });

  test("never enlarges a small image", () => {
    expect(fitScreenshotSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  test("rejects unusable dimensions", () => {
    expect(() => fitScreenshotSize(0, 100)).toThrow("no usable dimensions");
  });
});

describe("canCopyScreenshotToClipboard", () => {
  test("is false when the browser cannot write images", () => {
    vi.stubGlobal("ClipboardItem", undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn() } });
    expect(canCopyScreenshotToClipboard()).toBe(false);
  });

  test("is false when the image representation is unsupported", () => {
    vi.stubGlobal("ClipboardItem", { supports: () => false });
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn() } });
    expect(canCopyScreenshotToClipboard()).toBe(false);
  });

  test("is true when the browser exposes the PNG clipboard write", () => {
    vi.stubGlobal("ClipboardItem", { supports: () => true });
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn() } });
    expect(canCopyScreenshotToClipboard()).toBe(true);
  });
});

describe("copyScreenshotToClipboard", () => {
  test("hands the clipboard a promise for the PNG bytes", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const items: unknown[] = [];
    class FakeClipboardItem {
      static supports() {
        return true;
      }

      constructor(data: Record<string, unknown>) {
        items.push(data);
      }
    }
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", { clipboard: { write } });

    const png = Promise.resolve(new Blob(["png"], { type: "image/png" }));
    await copyScreenshotToClipboard(png);

    expect(write).toHaveBeenCalledTimes(1);
    expect(items[0]).toEqual({ "image/png": png });
  });

  test("rejects when the browser has no image clipboard support", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    vi.stubGlobal("navigator", { clipboard: {} });
    await expect(copyScreenshotToClipboard(Promise.resolve(new Blob()))).rejects.toThrow("not supported");
  });
});

describe("prepareScreenshotImage", () => {
  test("resizes and re-encodes the screenshot as PNG", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1920, height: 1080, close }));
    const drawImage = vi.fn();
    const png = new Blob(["png"], { type: "image/png" });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(png));

    await expect(prepareScreenshotImage(new Blob(["original"], { type: "image/webp" }))).resolves.toBe(png);

    expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 1920, height: 1080 }), 0, 0, 1280, 720);
    expect(close).toHaveBeenCalled();
  });

  test("keeps an already-small PNG without re-encoding it", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 800, height: 600, close }));
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob");
    const png = new Blob(["png"], { type: "image/png" });

    await expect(prepareScreenshotImage(png)).resolves.toBe(png);

    expect(toBlob).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
});
