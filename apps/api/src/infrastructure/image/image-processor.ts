export type ProcessedImage = {
  bytes: Uint8Array;
  mimeType: "image/webp";
  width: number;
  height: number;
};

export type ProcessedImageSet = {
  display: ProcessedImage;
  thumbnail: ProcessedImage;
  contentHash: string;
};

export type ResizedImageSet = {
  display: ProcessedImage;
  thumbnail: ProcessedImage;
};

export interface ImageProcessor {
  process(input: Uint8Array): Promise<ProcessedImageSet>;
  /** Rebuilds display/thumbnail variants without touching the content hash. */
  createVariants(input: Uint8Array): Promise<ResizedImageSet>;
}
