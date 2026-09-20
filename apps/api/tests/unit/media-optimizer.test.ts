import { expect, test } from "bun:test";
import { MediaOptimizer } from "../../src/modules/captures/media-optimizer";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const DISPLAY_KEY = "captures/2026/09/capture-1/display.webp";
const THUMBNAIL_KEY = "captures/2026/09/capture-1/thumbnail.webp";

async function seed() {
  const repository = new FakeCaptureRepository();
  const storage = new FakeObjectStorage();
  const processor = new FakeImageProcessor();
  await repository.create({
    id: "capture-1",
    kind: "image",
    textContent: null,
    objectKey: DISPLAY_KEY,
    thumbnailObjectKey: THUMBNAIL_KEY,
    originalFilename: null,
    mimeType: "image/jpeg",
    byteSize: 1_000,
    width: 1920,
    height: 1080,
    contentHash: "hash-1",
  });
  await storage.put(DISPLAY_KEY, new TextEncoder().encode("old-display-bytes"), { contentType: "image/jpeg" });
  await storage.put(THUMBNAIL_KEY, new TextEncoder().encode("old-thumbnail-bytes"), { contentType: "image/jpeg" });
  return { repository, storage, processor };
}

test("dry run rebuilds variants in memory without writing anything", async () => {
  const { repository, storage, processor } = await seed();
  const report = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: true });

  expect(report).toMatchObject({ analyzed: 1, migrated: 1, skipped: 0, failed: 0 });
  expect(report.oldBytes).toBeGreaterThan(report.newBytes);
  expect([...storage.objects.keys()].sort()).toEqual([DISPLAY_KEY, THUMBNAIL_KEY]);
  expect((await repository.findById("capture-1"))?.mediaVersion).toBe(1);
});

test("apply switches keys to versioned objects and preserves identity", async () => {
  const { repository, storage, processor } = await seed();
  const report = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: false });

  expect(report).toMatchObject({ analyzed: 1, migrated: 1, failed: 0 });
  const updated = await repository.findById("capture-1");
  expect(updated?.objectKey).toBe("captures/2026/09/capture-1/display-v2.webp");
  expect(updated?.thumbnailObjectKey).toBe("captures/2026/09/capture-1/thumbnail-v2.webp");
  expect(updated?.mediaVersion).toBe(2);
  expect(updated?.thumbnailByteSize).toBe(new TextEncoder().encode("thumbnail-webp").byteLength);
  expect(updated?.contentHash).toBe("hash-1");
  expect(updated?.status).toBe("inbox");
  expect(await storage.exists("captures/2026/09/capture-1/display-v2.webp")).toBeTrue();
  expect(await storage.exists("captures/2026/09/capture-1/thumbnail-v2.webp")).toBeTrue();
  expect(await storage.exists(DISPLAY_KEY)).toBeTrue();
  expect(await storage.exists(THUMBNAIL_KEY)).toBeTrue();
});

test("skips captures already at the target version", async () => {
  const { repository, storage, processor } = await seed();
  await repository.replaceMedia("capture-1", {
    expectedMediaVersion: 1,
    objectKey: "captures/2026/09/capture-1/display-v2.webp",
    thumbnailObjectKey: "captures/2026/09/capture-1/thumbnail-v2.webp",
    byteSize: 10,
    thumbnailByteSize: 5,
    width: 1204,
    height: 540,
    mediaVersion: 2,
  });
  const batchReport = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: false });
  expect(batchReport).toMatchObject({ analyzed: 0, migrated: 0, skipped: 0, failed: 0 });

  const singleReport = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: false, captureId: "capture-1" });
  expect(singleReport).toMatchObject({ analyzed: 1, migrated: 0, skipped: 1, failed: 0 });
});

test("records a failure without touching the database when the source is missing", async () => {
  const { repository, storage, processor } = await seed();
  await storage.delete(DISPLAY_KEY);
  const report = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: false });

  expect(report).toMatchObject({ analyzed: 1, migrated: 0, failed: 1 });
  expect(report.failures[0]?.captureId).toBe("capture-1");
  expect((await repository.findById("capture-1"))?.mediaVersion).toBe(1);
  expect((await repository.findById("capture-1"))?.objectKey).toBe(DISPLAY_KEY);
});

test("leaves the database untouched when uploading the rebuilt variants fails", async () => {
  const { repository, storage, processor } = await seed();
  storage.failPutAt = 3;
  const report = await new MediaOptimizer({ repository, storage, processor }).run({ dryRun: false });

  expect(report).toMatchObject({ analyzed: 1, migrated: 0, failed: 1 });
  expect((await repository.findById("capture-1"))?.mediaVersion).toBe(1);
  expect((await repository.findById("capture-1"))?.objectKey).toBe(DISPLAY_KEY);
});
