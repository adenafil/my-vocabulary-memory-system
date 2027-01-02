import { expect, test } from "bun:test";
import { captureFrameObjectKey, captureObjectKey, captureReplacementObjectKey, versionedObjectKey } from "../../src/infrastructure/storage/storage-keys";

test("creates a private capture key without source metadata", () => {
  expect(captureObjectKey("capture-id", new Date("2026-09-19T00:00:00Z"))).toBe(
    "captures/2026/09/capture-id/display.webp",
  );
});

test("scopes generated frame keys to the worker attempt", () => {
  expect(captureFrameObjectKey("capture-id", "attempt-id", new Date("2026-09-19T00:00:00Z"))).toBe(
    "captures/2026/09/capture-id/frame-attempt-id.webp",
  );
});

test("derives versioned keys without touching the original key", () => {
  expect(versionedObjectKey("captures/2026/09/id/display.webp", 2)).toBe("captures/2026/09/id/display-v2.webp");
  expect(versionedObjectKey("captures/2026/09/id/display.webp", 1)).toBe("captures/2026/09/id/display.webp");
});

test("scopes replacement keys to the attempt that uploaded them", () => {
  expect(captureReplacementObjectKey("capture-id", 2, "attempt-id", new Date("2026-09-19T00:00:00Z"))).toBe(
    "captures/2026/09/capture-id/display-v2-attempt-id.webp",
  );
});
