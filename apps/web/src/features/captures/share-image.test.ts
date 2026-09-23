import { afterEach, describe, expect, test, vi } from "vitest";
import {
  downloadImageFile,
  extensionForImageMimeType,
  fetchCaptureImageFile,
  fileShareSupport,
  shareImageFile,
  shareImageFilename,
} from "./share-image";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>).share;
  delete (navigator as unknown as Record<string, unknown>).canShare;
});

describe("share image helpers", () => {
  test("maps image mime types to file extensions", () => {
    expect(extensionForImageMimeType("image/webp")).toBe("webp");
    expect(extensionForImageMimeType("image/jpeg")).toBe("jpg");
    expect(extensionForImageMimeType("image/png")).toBe("png");
    expect(extensionForImageMimeType("image/jpeg; charset=binary")).toBe("jpg");
    expect(extensionForImageMimeType(null)).toBe("webp");
    expect(extensionForImageMimeType("application/octet-stream")).toBe("webp");
  });

  test("builds a stable share filename per capture", () => {
    expect(shareImageFilename("cap-1", "image/webp")).toBe("wordkeep-capture-cap-1.webp");
    expect(shareImageFilename("cap-1", "image/jpeg")).toBe("wordkeep-capture-cap-1.jpg");
  });

  test("fetches the image bytes as a shareable file", async () => {
    const blob = new Blob(["image-bytes"], { type: "image/webp" });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
    vi.stubGlobal("fetch", fetchMock);

    const file = await fetchCaptureImageFile("cap-1", "image/webp");

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/captures/cap-1/image", { credentials: "include" });
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("wordkeep-capture-cap-1.webp");
    expect(file.type).toBe("image/webp");
  });

  test("surfaces the API error message when the image cannot load", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: "Image is not available for this capture." } }),
    }));

    await expect(fetchCaptureImageFile("cap-1", "image/webp")).rejects.toThrow("Image is not available for this capture.");
  });

  test("rejects empty image payloads", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob([], { type: "image/webp" }),
    }));

    await expect(fetchCaptureImageFile("cap-1", "image/webp")).rejects.toThrow("The image could not be loaded.");
  });

  test("detects when file sharing is unavailable", () => {
    const file = new File(["bytes"], "wordkeep-capture-cap-1.webp", { type: "image/webp" });
    expect(fileShareSupport(file)).toBe("download-only");

    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    expect(fileShareSupport(file)).toBe("shareable");

    Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });
    expect(fileShareSupport(file)).toBe("download-only");
  });

  test("treats a dismissed share sheet as a cancel, not an error", async () => {
    const file = new File(["bytes"], "wordkeep-capture-cap-1.webp", { type: "image/webp" });
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError")),
      configurable: true,
    });

    await expect(shareImageFile(file)).resolves.toBe("dismissed");
  });

  test("downloads the file when sharing is unsupported", () => {
    const file = new File(["bytes"], "wordkeep-capture-cap-1.webp", { type: "image/webp" });
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    const revokeObjectURL = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    try {
      downloadImageFile(file);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = originalCreate;
      // Keep a revoke function in place: downloadImageFile revokes asynchronously after this test restores globals.
      URL.revokeObjectURL = originalRevoke ?? revokeObjectURL;
    }
  });
});
