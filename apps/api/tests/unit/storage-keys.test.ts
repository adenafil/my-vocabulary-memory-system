import { expect, test } from "bun:test";
import { captureObjectKeys } from "../../src/infrastructure/storage/storage-keys";

test("creates private capture keys without source metadata", () => {
  expect(captureObjectKeys("capture-id", new Date("2026-09-19T00:00:00Z"))).toEqual({
    display: "captures/2026/09/capture-id/display.webp",
    thumbnail: "captures/2026/09/capture-id/thumbnail.webp",
  });
});
