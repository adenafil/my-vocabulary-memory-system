export const imagePolicy = {
  allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  maximumFileSizeBytes: 20 * 1024 * 1024,
  maximumPixelCount: 40_000_000,
  displayMaximumDimension: 1_920,
  thumbnailMaximumDimension: 640,
  displayFormat: "webp" as const,
};
