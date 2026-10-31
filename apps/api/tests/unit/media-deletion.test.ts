import { describe, expect, test } from "bun:test";
import {
  deleteMediaObjectOrQueue,
  deleteMediaObjects,
  MEDIA_DELETION_CONCURRENCY,
  type MediaDeletionJob,
} from "../../src/modules/captures/media-deletion";

function makeJobs(count: number): MediaDeletionJob[] {
  return Array.from({ length: count }, (_, index) => ({
    jobId: `job-${index}`,
    objectKey: `captures/${index}/display.webp`,
  }));
}

function makeTracker() {
  const completed: string[] = [];
  const failed: Array<{ id: string; message: string }> = [];
  return {
    completed,
    failed,
    repository: {
      completeDeletionJobs: async (ids: string[]) => {
        completed.push(...ids);
      },
      failDeletionJob: async (id: string, message: string) => {
        failed.push({ id, message });
      },
    },
  };
}

describe("deleteMediaObjects", () => {
  test("deletes with a bounded pool and clears every successful job", async () => {
    const jobs = makeJobs(24);
    const tracker = makeTracker();
    const deletedKeys: string[] = [];
    let active = 0;
    let peakActive = 0;

    const result = await deleteMediaObjects(jobs, {
      storage: {
        delete: async (objectKey: string) => {
          active += 1;
          peakActive = Math.max(peakActive, active);
          await Bun.sleep(1);
          deletedKeys.push(objectKey);
          active -= 1;
        },
      },
      repository: tracker.repository,
    });

    expect(result).toEqual({ deletedCount: 24, failedCount: 0 });
    expect(peakActive).toBe(MEDIA_DELETION_CONCURRENCY);
    expect(new Set(deletedKeys)).toEqual(new Set(jobs.map((job) => job.objectKey)));
    expect(tracker.failed).toEqual([]);
    expect(new Set(tracker.completed)).toEqual(new Set(jobs.map((job) => job.jobId)));
  });

  test("honors a custom concurrency cap", async () => {
    let active = 0;
    let peakActive = 0;

    await deleteMediaObjects(
      makeJobs(10),
      {
        storage: {
          delete: async () => {
            active += 1;
            peakActive = Math.max(peakActive, active);
            await Bun.sleep(1);
            active -= 1;
          },
        },
        repository: makeTracker().repository,
      },
      3,
    );

    expect(peakActive).toBe(3);
  });

  test("keeps failed jobs for retry and still clears the rest", async () => {
    const jobs = makeJobs(3);
    const tracker = makeTracker();
    const failingKey = jobs[1]!.objectKey;

    const result = await deleteMediaObjects(jobs, {
      storage: {
        delete: async (objectKey: string) => {
          if (objectKey === failingKey) throw new Error("RustFS lock timeout");
        },
      },
      repository: tracker.repository,
    });

    expect(result).toEqual({ deletedCount: 2, failedCount: 1 });
    expect(tracker.failed).toEqual([{ id: jobs[1]!.jobId, message: "RustFS lock timeout" }]);
    expect(new Set(tracker.completed)).toEqual(new Set([jobs[0]!.jobId, jobs[2]!.jobId]));
  });

  test("does not touch the repository when there is nothing to delete", async () => {
    const tracker = makeTracker();
    const result = await deleteMediaObjects([], {
      storage: { delete: async () => {} },
      repository: tracker.repository,
    });

    expect(result).toEqual({ deletedCount: 0, failedCount: 0 });
    expect(tracker.completed).toEqual([]);
    expect(tracker.failed).toEqual([]);
  });
});

describe("deleteMediaObjectOrQueue", () => {
  test("queues a failed delete so media cleanup can retry it", async () => {
    const queued: string[] = [];

    const deleted = await deleteMediaObjectOrQueue("captures/orphan/display.webp", {
      storage: {
        delete: async () => {
          throw new Error("RustFS lock timeout");
        },
      },
      deletionJobs: {
        createDeletionJobs: async (objectKeys: string[]) => {
          queued.push(...objectKeys);
        },
      },
    });

    expect(deleted).toBe(false);
    expect(queued).toEqual(["captures/orphan/display.webp"]);
  });

  test("does not queue an object that was deleted", async () => {
    const queued: string[] = [];

    const deleted = await deleteMediaObjectOrQueue("captures/clean/display.webp", {
      storage: { delete: async () => {} },
      deletionJobs: {
        createDeletionJobs: async (objectKeys: string[]) => {
          queued.push(...objectKeys);
        },
      },
    });

    expect(deleted).toBe(true);
    expect(queued).toEqual([]);
  });
});
