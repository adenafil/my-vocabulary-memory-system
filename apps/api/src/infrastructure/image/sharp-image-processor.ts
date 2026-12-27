import sharp from "sharp";
import { AppError } from "../../http/errors";
import type { ImageProcessor, ProcessImageOptions, ProcessedImage, ResizedImageSet } from "./image-processor";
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

function resolveMaximumDimension(requested: number | undefined): number {
  if (requested === undefined) return imagePolicy.display.maximumDimension;
  if (!Number.isInteger(requested) || requested <= 0 || requested > imagePolicy.pdfDisplay.maximumDimension) {
    throw new AppError("INVALID_IMAGE", "The requested image size is not supported.", 400);
  }
  return requested;
}

export class SharpImageProcessor implements ImageProcessor {
  async process(input: Uint8Array, options?: ProcessImageOptions) {
    const [variants, digest] = await Promise.all([
      this.createVariants(input, options),
      crypto.subtle.digest("SHA-256", Buffer.from(input)),
    ]);
    return { ...variants, contentHash: Buffer.from(digest).toString("hex") };
  }

  async createVariants(input: Uint8Array, options?: ProcessImageOptions): Promise<ResizedImageSet> {
    const maximumDimension = resolveMaximumDimension(options?.maximumDimension);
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

      const display = await source
        .clone()
        .autoOrient()
        .resize({
          width: maximumDimension,
          height: maximumDimension,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: imagePolicy.display.quality, effort: 4 })
        .toBuffer({ resolveWithObject: true });

      return {
        display: toProcessedImage(display),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("INVALID_IMAGE", "The uploaded file is not a valid supported image.", 400);
    }
  }
}
