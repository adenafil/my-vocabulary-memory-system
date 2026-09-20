export const imagePolicy = {
  allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  maximumFileSizeBytes: 20 * 1024 * 1024,
  maximumPixelCount: 40_000_000,
  /** Version stamped on captures processed with the current display/thumbnail sizes. */
  mediaVersion: 2,
  display: {
    maximumDimension: 1_280,
    quality: 80,
  },
  thumbnail: {
    maximumDimension: 320,
    quality: 65,
  },
  displayFormat: "webp" as const,
};
