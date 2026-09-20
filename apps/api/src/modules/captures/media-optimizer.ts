import { imagePolicy } from "../../infrastructure/image/image-policy";
import type { ImageProcessor, ResizedImageSet } from "../../infrastructure/image/image-processor";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { versionedObjectKey } from "../../infrastructure/storage/storage-keys";
import type { CaptureRepository, MediaBatchRow } from "./capture.repository";

export type MediaOptimizeOptions = {
  targetVersion?: number;
  batchSize?: number;
  concurrency?: number;
  captureId?: string;
  dryRun?: boolean;
  maxFailures?: number;
  onProgress?: (event: { captureId: string; status: "migrated" | "skipped" | "failed"; message?: string }) => void;
};

export type MediaOptimizeFailure = { captureId: string; error: string };

export type MediaOptimizeReport = {
  analyzed: number;
  migrated: number;
  skipped: number;
  failed: number;
  oldBytes: number;
  newBytes: number;
  failures: MediaOptimizeFailure[];
};

type OptimizerDeps = {
  repository: Pick<CaptureRepository, "listMediaBatch" | "replaceMedia" | "findById">;
  storage: ObjectStorage;
  processor: ImageProcessor;
};

const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_CONCURRENCY = 2;
const DEFAULT_MAX_FAILURES = 10;

function thumbnailKeyFor(displayKey: string, thumbnailKey: string | null, version: number): string {
  if (thumbnailKey) return versionedObjectKey(thumbnailKey, version);
  if (displayKey.endsWith("/display.webp")) {
    return displayKey.slice(0, -"/display.webp".length) + `/thumbnail-v${version}.webp`;
  }
  const slash = displayKey.lastIndexOf("/");
  const directory = slash >= 0 ? displayKey.slice(0, slash) : "";
  return `${directory}/thumbnail-v${version}.webp`;
}

function validateVariants(variants: ResizedImageSet): string | null {
  for (const [name, image] of [["display", variants.display], ["thumbnail", variants.thumbnail]] as const) {
    if (image.mimeType !== "image/webp") return `${name} is not WebP.`;
    if (image.width <= 0 || image.height <= 0) return `${name} has invalid dimensions.`;
    if (image.bytes.byteLength === 0) return `${name} is empty.`;
  }
  if (variants.display.width > imagePolicy.display.maximumDimension || variants.display.height > imagePolicy.display.maximumDimension) {
    return "Display variant exceeds the policy bounds.";
  }
  if (variants.thumbnail.width > imagePolicy.thumbnail.maximumDimension || variants.thumbnail.height > imagePolicy.thumbnail.maximumDimension) {
    return "Thumbnail variant exceeds the policy bounds.";
  }
  return null;
}

export class MediaOptimizer {
  constructor(private readonly deps: OptimizerDeps) {}

  async run(rawOptions: MediaOptimizeOptions = {}): Promise<MediaOptimizeReport> {
    const targetVersion = rawOptions.targetVersion ?? imagePolicy.mediaVersion;
    const batchSize = Math.max(1, rawOptions.batchSize ?? DEFAULT_BATCH_SIZE);
    const concurrency = Math.max(1, rawOptions.concurrency ?? DEFAULT_CONCURRENCY);
    const dryRun = rawOptions.dryRun ?? true;
    const maxFailures = rawOptions.maxFailures ?? DEFAULT_MAX_FAILURES;
    const report: MediaOptimizeReport = { analyzed: 0, migrated: 0, skipped: 0, failed: 0, oldBytes: 0, newBytes: 0, failures: [] };

    if (rawOptions.captureId) {
      await this.optimizeOne(rawOptions.captureId, { targetVersion, dryRun, report, onProgress: rawOptions.onProgress });
      return report;
    }

    let afterId: string | undefined;
    let aborted = false;
    while (!aborted) {
      const rows = await this.deps.repository.listMediaBatch({ maxMediaVersion: targetVersion - 1, limit: batchSize, ...(afterId ? { afterId } : {}) });
      if (rows.length === 0) break;
      for (let index = 0; index < rows.length; index += concurrency) {
        const chunk = rows.slice(index, index + concurrency);
        await Promise.all(chunk.map((row) => this.optimizeRow(row, { targetVersion, dryRun, report, onProgress: rawOptions.onProgress })));
        if (report.failures.length > maxFailures) {
          aborted = true;
          break;
        }
      }
      afterId = rows.at(-1)?.id;
    }
    return report;
  }

  private async loadRow(captureId: string): Promise<MediaBatchRow | null> {
    const found = await this.deps.repository.findById(captureId);
    if (!found || found.kind !== "image" || !found.objectKey || found.byteSize === null) return null;
    return { id: found.id, objectKey: found.objectKey, thumbnailObjectKey: found.thumbnailObjectKey, byteSize: found.byteSize, mediaVersion: found.mediaVersion };
  }

  private async optimizeRow(row: MediaBatchRow, context: { targetVersion: number; dryRun: boolean; report: MediaOptimizeReport; onProgress?: MediaOptimizeOptions["onProgress"] }): Promise<void> {
    await this.optimizeOne(row.id, context, row);
  }

  private async optimizeOne(
    captureId: string,
    context: { targetVersion: number; dryRun: boolean; report: MediaOptimizeReport; onProgress?: MediaOptimizeOptions["onProgress"] },
    knownRow?: MediaBatchRow,
  ): Promise<void> {
    const { report, onProgress } = context;
    const fail = (error: string) => {
      report.analyzed += 1;
      report.failed += 1;
      report.failures.push({ captureId, error });
      onProgress?.({ captureId, status: "failed", message: error });
    };

    const row = knownRow ?? await this.loadRow(captureId);
    if (!row) return fail("Capture was not found.");
    if (row.mediaVersion >= context.targetVersion) {
      report.analyzed += 1;
      report.skipped += 1;
      onProgress?.({ captureId, status: "skipped", message: "Already at the target media version." });
      return;
    }

    let source: { bytes: Uint8Array };
    try {
      source = await this.deps.storage.get(row.objectKey);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Could not read the display object.");
    }

    let oldThumbnailBytes = 0;
    if (row.thumbnailObjectKey) {
      try {
        const thumbnail = await this.deps.storage.get(row.thumbnailObjectKey);
        oldThumbnailBytes = thumbnail.bytes.byteLength;
      } catch {
        oldThumbnailBytes = 0;
      }
    }

    let variants: ResizedImageSet;
    try {
      variants = await this.deps.processor.createVariants(source.bytes);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Could not rebuild the image variants.");
    }
    const invalid = validateVariants(variants);
    if (invalid) return fail(invalid);

    const newDisplayKey = versionedObjectKey(row.objectKey, context.targetVersion);
    const newThumbnailKey = thumbnailKeyFor(row.objectKey, row.thumbnailObjectKey, context.targetVersion);
    const oldBytes = source.bytes.byteLength + oldThumbnailBytes;
    const newBytes = variants.display.bytes.byteLength + variants.thumbnail.bytes.byteLength;

    if (context.dryRun) {
      report.analyzed += 1;
      report.migrated += 1;
      report.oldBytes += oldBytes;
      report.newBytes += newBytes;
      onProgress?.({ captureId, status: "migrated", message: "Dry run: variants rebuilt in memory." });
      return;
    }

    try {
      await this.deps.storage.put(newDisplayKey, variants.display.bytes, { contentType: variants.display.mimeType });
      await this.deps.storage.put(newThumbnailKey, variants.thumbnail.bytes, { contentType: variants.thumbnail.mimeType });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Could not upload the rebuilt variants.");
    }

    try {
      const displayExists = await this.deps.storage.exists(newDisplayKey);
      const thumbnailExists = await this.deps.storage.exists(newThumbnailKey);
      if (!displayExists || !thumbnailExists) return fail("Rebuilt variants failed verification.");
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Could not verify the rebuilt variants.");
    }

    const replaced = await this.deps.repository.replaceMedia(row.id, {
      expectedMediaVersion: row.mediaVersion,
      objectKey: newDisplayKey,
      thumbnailObjectKey: newThumbnailKey,
      byteSize: variants.display.bytes.byteLength,
      thumbnailByteSize: variants.thumbnail.bytes.byteLength,
      width: variants.display.width,
      height: variants.display.height,
      mediaVersion: context.targetVersion,
    });
    if (!replaced) {
      report.analyzed += 1;
      report.skipped += 1;
      onProgress?.({ captureId, status: "skipped", message: "Media version changed concurrently; left untouched." });
      return;
    }

    report.analyzed += 1;
    report.migrated += 1;
    report.oldBytes += oldBytes;
    report.newBytes += newBytes;
    onProgress?.({ captureId, status: "migrated" });
  }
}
