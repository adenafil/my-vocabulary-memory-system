import type {
  ImageProcessor,
  ProcessImageOptions,
  ProcessedImageSet,
  ResizedImageSet,
} from "../../src/infrastructure/image/image-processor";

export class FakeImageProcessor implements ImageProcessor {
  /** Bound requested by the most recent call, so tests can see PDF uploads pass theirs. */
  lastMaximumDimension: number | null = null;

  async createVariants(_input: Uint8Array, options?: ProcessImageOptions): Promise<ResizedImageSet> {
    this.lastMaximumDimension = options?.maximumDimension ?? null;
    return {
      display: {
        bytes: new TextEncoder().encode("display-webp"),
        mimeType: "image/webp",
        width: 1204,
        height: 540,
      },
    };
  }

  async process(input: Uint8Array, options?: ProcessImageOptions): Promise<ProcessedImageSet> {
    return { ...(await this.createVariants(input, options)), contentHash: "fixture-content-hash" };
  }
}
