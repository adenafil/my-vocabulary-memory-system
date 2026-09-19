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

export interface ImageProcessor {
  process(input: Uint8Array): Promise<ProcessedImageSet>;
}
