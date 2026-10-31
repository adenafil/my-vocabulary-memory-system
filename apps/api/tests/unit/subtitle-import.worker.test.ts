import { expect, test } from "bun:test";
import { SubtitleImportWorker } from "../../src/modules/subtitle-imports/subtitle-import.worker";
import { FakeSubtitleImportRepository } from "../helpers/fake-subtitle-import-repository";

function cues(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    position: index,
    startMs: index * 1_000,
    endMs: index * 1_000 + 900,
    text: `Cue ${index + 1}`,
  }));
}

test("worker imports cues in order and respects the per-run limit", async () => {
  const repository = new FakeSubtitleImportRepository();
  const created = await repository.create({
    id: "10000000-0000-4000-8000-000000000001",
    captureSessionId: null,
    uploadBatchId: "20000000-0000-4000-8000-000000000001",
    originalFilename: "film.srt",
    cues: cues(3),
  });
  const progress: number[] = [];
  const worker = new SubtitleImportWorker(repository, {
    limit: 2,
    paceMs: 2_000,
    sleep: async () => {},
    onProgress: (event) => progress.push(event.importedCues),
  });

  const report = await worker.run();

  expect(report.imported).toBe(2);
  expect(report.completedImports).toBe(0);
  expect(progress).toEqual([1, 2]);
  expect(repository.cues(created.id).map((cue) => cue.status)).toEqual(["imported", "imported", "pending"]);
});

test("worker continues a processing import after restart and completes it", async () => {
  const repository = new FakeSubtitleImportRepository();
  const created = await repository.create({
    id: "10000000-0000-4000-8000-000000000002",
    captureSessionId: null,
    uploadBatchId: "20000000-0000-4000-8000-000000000002",
    originalFilename: "film.srt",
    cues: cues(2),
  });
  repository.setStatus(created.id, "processing");

  const report = await new SubtitleImportWorker(repository, {
    limit: 10,
    paceMs: 0,
    sleep: async () => {},
  }).run();

  expect(report.imported).toBe(2);
  expect(report.completedImports).toBe(1);
  expect(repository.imports.get(created.id)?.status).toBe("completed");
  expect(repository.imports.get(created.id)?.importedCues).toBe(2);
});

test("worker stops at its runtime limit before importing another cue", async () => {
  const repository = new FakeSubtitleImportRepository();
  const created = await repository.create({
    id: "10000000-0000-4000-8000-000000000003",
    captureSessionId: null,
    uploadBatchId: "20000000-0000-4000-8000-000000000003",
    originalFilename: "film.srt",
    cues: cues(3),
  });
  let now = 0;
  const report = await new SubtitleImportWorker(repository, {
    limit: 10,
    paceMs: 2_000,
    maxRuntimeMs: 2_500,
    now: () => now,
    sleep: async (milliseconds) => { now += milliseconds; },
  }).run();

  expect(report.imported).toBe(2);
  expect(report.stoppedByRuntime).toBe(true);
  expect(repository.cues(created.id).filter((cue) => cue.status === "pending")).toHaveLength(1);
});
