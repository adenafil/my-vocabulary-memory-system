import type {
  ImageProcessor,
  ProcessedImageSet,
  ResizedImageSet,
} from "../../src/infrastructure/image/image-processor";

export class FakeImageProcessor implements ImageProcessor {
  async createVariants(_input: Uint8Array): Promise<ResizedImageSet> {
    return {
      display: {
        bytes: new TextEncoder().encode("display-webp"),
        mimeType: "image/webp",
        width: 1204,
        height: 540,
      },
      thumbnail: {
        bytes: new TextEncoder().encode("thumbnail-webp"),
        mimeType: "image/webp",
        width: 320,
        height: 144,
      },
    };
  }

  async process(_input: Uint8Array): Promise<ProcessedImageSet> {
    return { ...(await this.createVariants(_input)), contentHash: "fixture-content-hash" };
  }
}
