import { expect, test } from "bun:test";
import { captureObjectKeys, versionedObjectKey } from "../../src/infrastructure/storage/storage-keys";

test("creates private capture keys without source metadata", () => {
  expect(captureObjectKeys("capture-id", new Date("2026-09-19T00:00:00Z"))).toEqual({
    display: "captures/2026/09/capture-id/display.webp",
    thumbnail: "captures/2026/09/capture-id/thumbnail.webp",
  });
});

test("derives versioned keys without touching the original key", () => {
  expect(versionedObjectKey("captures/2026/09/id/display.webp", 2)).toBe("captures/2026/09/id/display-v2.webp");
  expect(versionedObjectKey("captures/2026/09/id/thumbnail.webp", 2)).toBe("captures/2026/09/id/thumbnail-v2.webp");
  expect(versionedObjectKey("captures/2026/09/id/display.webp", 1)).toBe("captures/2026/09/id/display.webp");
});
