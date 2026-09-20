import { expect, test } from "bun:test";
import sharp from "sharp";
import { SharpImageProcessor } from "../../src/infrastructure/image/sharp-image-processor";

test("converts the screenshot fixture to bounded WebP display and thumbnail images", async () => {
  const input = new Uint8Array(await Bun.file("tests/fixtures/contoh.jpeg").arrayBuffer());
  const result = await new SharpImageProcessor().process(input);

  expect(result.display.mimeType).toBe("image/webp");
  expect(result.display.width).toBe(1204);
  expect(result.display.height).toBe(540);
  expect(result.display.width).toBeLessThanOrEqual(1280);
  expect(result.thumbnail.width).toBe(320);
  expect(result.thumbnail.height).toBe(144);
  expect(result.thumbnail.width).toBeLessThanOrEqual(320);
  expect(result.thumbnail.bytes.byteLength).toBeLessThan(result.display.bytes.byteLength);
  expect((await sharp(result.display.bytes).metadata()).format).toBe("webp");
  expect((await sharp(result.thumbnail.bytes).metadata()).format).toBe("webp");
  expect(result.contentHash).toHaveLength(64);
});

test("rejects bytes that are not a supported decodable image", async () => {
  await expect(
    new SharpImageProcessor().process(new TextEncoder().encode("not-an-image")),
  ).rejects.toMatchObject({ code: "INVALID_IMAGE" });
});
