import { expect, test } from "bun:test";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

test("fake object storage supports the private storage contract", async () => {
  const storage = new FakeObjectStorage();
  const bytes = new TextEncoder().encode("image");

  await storage.put("captures/id/display.webp", bytes, { contentType: "image/webp" });
  expect(await storage.exists("captures/id/display.webp")).toBeTrue();
  expect(await storage.createTemporaryReadUrl("captures/id/display.webp", 60)).toContain("ttl=60");

  const stored = await storage.get("captures/id/display.webp");
  expect(new TextDecoder().decode(stored.bytes)).toBe("image");
  expect(stored.contentType).toBe("image/webp");
  expect(stored.contentLength).toBe(bytes.byteLength);
  await expect(storage.get("captures/id/missing.webp")).rejects.toThrow();

  await storage.delete("captures/id/display.webp");
  expect(await storage.exists("captures/id/display.webp")).toBeFalse();
});
