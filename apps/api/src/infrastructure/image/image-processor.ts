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

export type ProcessImageOptions = {
  /**
   * Longest-side bound for the display variant. Defaults to the screenshot
   * policy bound; PDF page renders pass their larger bound explicitly.
   */
  maximumDimension?: number;
};

export interface ImageProcessor {
  process(input: Uint8Array, options?: ProcessImageOptions): Promise<ProcessedImageSet>;
  /** Rebuilds the display variant without touching the content hash. */
  createVariants(input: Uint8Array, options?: ProcessImageOptions): Promise<ResizedImageSet>;
}
