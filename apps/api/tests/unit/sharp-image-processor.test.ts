import { expect, test } from "bun:test";
import sharp from "sharp";
import { SharpImageProcessor } from "../../src/infrastructure/image/sharp-image-processor";

test("converts the screenshot fixture to a bounded WebP display image", async () => {
  const input = new Uint8Array(await Bun.file("tests/fixtures/contoh.jpeg").arrayBuffer());
  const result = await new SharpImageProcessor().process(input);

  expect(result.display.mimeType).toBe("image/webp");
  expect(result.display.width).toBe(1204);
  expect(result.display.height).toBe(540);
  expect(result.display.width).toBeLessThanOrEqual(1280);
  expect((await sharp(result.display.bytes).metadata()).format).toBe("webp");
  expect(result.contentHash).toHaveLength(64);
});

test("bounds PDF page renders at the requested larger dimension, screenshots at 1280", async () => {
  const input = new Uint8Array(await sharp({
    create: { width: 2400, height: 1800, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).png().toBuffer());
  const processor = new SharpImageProcessor();

  const screenshot = await processor.process(input);
  expect(Math.max(screenshot.display.width, screenshot.display.height)).toBe(1280);

  const pdfPage = await processor.process(input, { maximumDimension: 2000 });
  expect(pdfPage.display.width).toBe(2000);
  expect(pdfPage.display.height).toBe(1500);
});

test("rejects bytes that are not a supported decodable image", async () => {
  await expect(
    new SharpImageProcessor().process(new TextEncoder().encode("not-an-image")),
  ).rejects.toMatchObject({ code: "INVALID_IMAGE" });
});
