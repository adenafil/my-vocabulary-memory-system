export type ProcessedImage = {
  bytes: Uint8Array;
  mimeType: "image/webp";
  width: number;
  height: number;
};

export type ProcessedImageSet = {
  display: ProcessedImage;
  contentHash: string;
};

export type ResizedImageSet = {
  display: ProcessedImage;
};

export interface ImageProcessor {
  process(input: Uint8Array): Promise<ProcessedImageSet>;
  /** Rebuilds the display variant without touching the content hash. */
  createVariants(input: Uint8Array): Promise<ResizedImageSet>;
}
