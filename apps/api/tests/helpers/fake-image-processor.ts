import type {
  ImageProcessor,
  ProcessedImageSet,
} from "../../src/infrastructure/image/image-processor";

export class FakeImageProcessor implements ImageProcessor {
  async process(_input: Uint8Array): Promise<ProcessedImageSet> {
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
        width: 640,
        height: 287,
      },
      contentHash: "fixture-content-hash",
    };
  }
}
