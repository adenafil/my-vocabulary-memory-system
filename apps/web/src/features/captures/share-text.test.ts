import { afterEach, describe, expect, test, vi } from "vitest";
import { shareTextContent } from "./share-text";

afterEach(() => {
  vi.restoreAllMocks();
  delete (navigator as unknown as Record<string, unknown>).share;
  delete (navigator as unknown as Record<string, unknown>).clipboard;
});

describe("share text helper", () => {
  test("shares the text through the system share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });

    await expect(shareTextContent("Saved passage.")).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ text: "Saved passage." });
  });

  test("treats a dismissed share sheet as a cancel, not an error", async () => {
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError")),
      configurable: true,
    });

    await expect(shareTextContent("Saved passage.")).resolves.toBe("dismissed");
  });

  test("falls back to the clipboard when sharing is unsupported", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    await expect(shareTextContent("Saved passage.")).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith("Saved passage.");
  });

  test("rethrows unexpected share failures", async () => {
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockRejectedValue(new Error("boom")),
      configurable: true,
    });

    await expect(shareTextContent("Saved passage.")).rejects.toThrow("boom");
  });
});
