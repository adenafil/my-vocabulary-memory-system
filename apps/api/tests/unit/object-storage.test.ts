import { expect, test } from "bun:test";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

test("fake object storage supports the private storage contract", async () => {
  const storage = new FakeObjectStorage();
  const bytes = new TextEncoder().encode("image");

  await storage.put("captures/id/display.webp", bytes, { contentType: "image/webp" });
  expect(await storage.exists("captures/id/display.webp")).toBeTrue();
  expect(await storage.createTemporaryReadUrl("captures/id/display.webp", 60)).toContain("ttl=60");

  await storage.delete("captures/id/display.webp");
  expect(await storage.exists("captures/id/display.webp")).toBeFalse();
});
