import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureRepository } from "./capture.repository";

/**
 * A large fan-out of `DeleteObject` calls makes RustFS time out on its
 * metadata locks, so deletions run through a small worker pool instead.
 */
export const MEDIA_DELETION_CONCURRENCY = 8;

export type MediaDeletionJob = { jobId: string; objectKey: string };

export type MediaDeletionResult = { deletedCount: number; failedCount: number };

export type MediaDeletionDependencies = {
  storage: Pick<ObjectStorage, "delete">;
  repository: Pick<CaptureRepository, "completeDeletionJobs" | "failDeletionJob">;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown storage error";
}

/**
 * Deletes queued objects with a bounded worker pool and clears the jobs that
 * succeeded. Failed deletes stay in `media_deletion_jobs`, with their attempt
 * count and last error updated, for the scheduled `media:cleanup` retry.
 */
export async function deleteMediaObjects(
  jobs: readonly MediaDeletionJob[],
  dependencies: MediaDeletionDependencies,
  concurrency: number = MEDIA_DELETION_CONCURRENCY,
): Promise<MediaDeletionResult> {
  if (jobs.length === 0) return { deletedCount: 0, failedCount: 0 };

  const workers = Math.max(1, Math.min(Math.floor(concurrency), jobs.length));
  const completed: string[] = [];
  let failedCount = 0;
  let nextIndex = 0;

  async function drain(): Promise<void> {
    while (nextIndex < jobs.length) {
      const job = jobs[nextIndex];
      nextIndex += 1;
      if (!job) return;
      try {
        await dependencies.storage.delete(job.objectKey);
        completed.push(job.jobId);
      } catch (error) {
        failedCount += 1;
        await dependencies.repository.failDeletionJob(job.jobId, errorMessage(error));
      }
    }
  }

  await Promise.all(Array.from({ length: workers }, drain));
  await dependencies.repository.completeDeletionJobs(completed);
  return { deletedCount: completed.length, failedCount };
}

/**
 * Deletes an object written outside a deletion transaction. When the delete
 * fails, the key is queued so `media:cleanup` retries it instead of leaving an
 * orphan behind. Returns whether the object was deleted immediately.
 */
export async function deleteMediaObjectOrQueue(
  objectKey: string,
  dependencies: {
    storage: Pick<ObjectStorage, "delete">;
    deletionJobs: Pick<CaptureRepository, "createDeletionJobs">;
  },
): Promise<boolean> {
  try {
    await dependencies.storage.delete(objectKey);
    return true;
  } catch {
    await dependencies.deletionJobs.createDeletionJobs([objectKey]);
    return false;
  }
}
