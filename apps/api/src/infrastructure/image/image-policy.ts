export const imagePolicy = {
  allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  maximumFileSizeBytes: 20 * 1024 * 1024,
  maximumPixelCount: 40_000_000,
  /** Version stamped on captures processed with the current display size. */
  mediaVersion: 2,
  display: {
    maximumDimension: 1_280,
    quality: 80,
  },
  /**
   * PDF pages render in the browser at this size so dense page text stays
   * readable and selectable-overlay coordinates line up with the stored
   * image. Screenshots keep the smaller display bound above.
   */
  pdfDisplay: {
    maximumDimension: 2_000,
  },
  displayFormat: "webp" as const,
};
