import sharp from "sharp";
import { AppError } from "../../http/errors";
import type { ImageProcessor, ProcessedImage, ResizedImageSet } from "./image-processor";
import { imagePolicy } from "./image-policy";

function toProcessedImage(
  output: { data: Buffer; info: { width: number; height: number } },
): ProcessedImage {
  return {
    bytes: new Uint8Array(output.data),
    mimeType: "image/webp",
    width: output.info.width,
    height: output.info.height,
  };
}

export class SharpImageProcessor implements ImageProcessor {
  async process(input: Uint8Array) {
    const [variants, digest] = await Promise.all([
      this.createVariants(input),
      crypto.subtle.digest("SHA-256", Buffer.from(input)),
    ]);
    return { ...variants, contentHash: Buffer.from(digest).toString("hex") };
  }

  async createVariants(input: Uint8Array): Promise<ResizedImageSet> {
    try {
      const source = sharp(input, {
        failOn: "warning",
        limitInputPixels: imagePolicy.maximumPixelCount,
        animated: false,
      });
      const metadata = await source.metadata();
      if (!metadata.width || !metadata.height) {
        throw new AppError("INVALID_IMAGE", "The uploaded file is not a valid image.", 400);
      }

      const makeVariant = async (maximumDimension: number, quality: number) =>
        source
          .clone()
          .autoOrient()
          .resize({
            width: maximumDimension,
            height: maximumDimension,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality, effort: 4 })
          .toBuffer({ resolveWithObject: true });

      const [display, thumbnail] = await Promise.all([
        makeVariant(imagePolicy.display.maximumDimension, imagePolicy.display.quality),
        makeVariant(imagePolicy.thumbnail.maximumDimension, imagePolicy.thumbnail.quality),
      ]);

      return {
        display: toProcessedImage(display),
        thumbnail: toProcessedImage(thumbnail),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("INVALID_IMAGE", "The uploaded file is not a valid supported image.", 400);
    }
  }
}
