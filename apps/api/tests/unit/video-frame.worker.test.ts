import { describe, expect, test } from "bun:test";
import { captureObjectKey } from "../../src/infrastructure/storage/storage-keys";
import type { ClaimedFrameRequest, CompleteFrameInput, FrameRequest } from "../../src/modules/captures/capture.repository";
import type { VideoProbe } from "../../src/modules/video-imports/video-frame-extractor";
import { frameMaximumDimension } from "../../src/modules/video-imports/video-frame-renderer";
import { VideoFrameWorker } from "../../src/modules/video-imports/video-frame.worker";
import {
  YouTubeError,
  type YouTubeFrameDownload,
  type YouTubeFrameDownloadInput,
} from "../../src/modules/video-imports/youtube-client";
import { FakeObjectStorage } from "../helpers/fake-object-storage";

const VIDEO_A = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const VIDEO_B = "https://www.youtube.com/watch?v=bbbbbbbbbbb";

type FakeFrameRow = FrameRequest & {
  frameStatus: "queued" | "processing" | "failed" | null;
  frameAttemptedAt: Date | null;
  kind: "moment" | "image";
  objectKey: string | null;
  frameError: string | null;
};

class FakeFrameRepository {
  readonly rows = new Map<string, FakeFrameRow>();
  readonly deletionJobs: string[] = [];
  readonly renewals: Array<{ ids: string[]; frameAttemptId: string }> = [];
  lastResetBefore: Date | null = null;
  readonly completeFailures = new Map<string, "throw" | "commit-then-throw">();
  failFindById = false;

  add(overrides: Partial<FakeFrameRow> & { id: string; sourceUrl: string }): void {
    this.rows.set(overrides.id, {
      sourceTitle: null,
      sourceDetail: null,
      contextText: overrides.contextText ?? null,
      subtitleStartMs: overrides.subtitleStartMs ?? null,
      subtitleEndMs: overrides.subtitleEndMs ?? null,
      videoHeight: overrides.videoHeight ?? null,
      frameRequestedAt: overrides.frameRequestedAt ?? new Date("2026-11-06T00:00:00Z"),
      frameAttemptId: overrides.frameAttemptId ?? null,
      frameAttemptedAt: overrides.frameAttemptedAt ?? null,
      frameStatus: overrides.frameStatus ?? "queued",
      kind: overrides.kind ?? "moment",
      objectKey: overrides.objectKey ?? null,
      frameError: overrides.frameError ?? null,
      ...overrides,
    });
  }

  private request(row: FakeFrameRow): FrameRequest {
    return {
      id: row.id,
      sourceUrl: row.sourceUrl,
      sourceTitle: row.sourceTitle,
      sourceDetail: row.sourceDetail,
      contextText: row.contextText,
      subtitleStartMs: row.subtitleStartMs,
      subtitleEndMs: row.subtitleEndMs,
      videoHeight: row.videoHeight,
      frameRequestedAt: row.frameRequestedAt,
      frameAttemptId: row.frameAttemptId,
    };
  }

  async resetInterruptedFrameRequests(staleBefore: Date): Promise<number> {
    this.lastResetBefore = staleBefore;
    let count = 0;
    for (const row of this.rows.values()) {
      if (row.frameStatus !== "processing") continue;
      if (row.frameAttemptedAt !== null && row.frameAttemptedAt >= staleBefore) continue;
      row.frameStatus = "queued";
      row.frameAttemptId = null;
      count += 1;
    }
    return count;
  }

  async listFrameRequests(limit: number): Promise<FrameRequest[]> {
    return [...this.rows.values()]
      .filter((row) => row.frameStatus === "queued")
      .sort((first, second) => first.id.localeCompare(second.id))
      .slice(0, limit)
      .map((row) => this.request(row));
  }

  async claimFrameRequests(ids: string[]): Promise<ClaimedFrameRequest[]> {
    const claimed: ClaimedFrameRequest[] = [];
    // One claim call is one attempt, matching the single UUID the SQL update writes.
    const frameAttemptId = crypto.randomUUID();
    for (const id of ids) {
      const row = this.rows.get(id);
      if (!row || row.frameStatus !== "queued") continue;
      row.frameStatus = "processing";
      row.frameAttemptedAt = new Date();
      row.frameAttemptId = frameAttemptId;
      claimed.push({ ...this.request(row), frameAttemptId });
    }
    return claimed;
  }

  async renewFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    this.renewals.push({ ids: [...ids], frameAttemptId });
    let count = 0;
    for (const id of ids) {
      const row = this.rows.get(id);
      if (
        !row
        || row.kind !== "moment"
        || row.frameStatus !== "processing"
        || row.frameAttemptId !== frameAttemptId
      ) continue;
      row.frameAttemptedAt = new Date();
      count += 1;
    }
    return count;
  }

  async releaseFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    let count = 0;    for (const id of ids) {
      const row = this.rows.get(id);
      if (!row || row.frameStatus !== "processing" || row.frameAttemptId !== frameAttemptId) continue;
      row.frameStatus = "queued";
      row.frameAttemptId = null;
      row.frameAttemptedAt = null;
      count += 1;
    }
    return count;
  }

  async completeFrame(id: string, input: CompleteFrameInput): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row) return false;
    const failure = this.completeFailures.get(id);
    if (failure === "throw") throw new Error("Synthetic database failure.");
    if (
      row.frameStatus !== "processing"
      || row.frameAttemptId !== input.frameAttemptId
      || row.sourceUrl !== input.sourceUrl
      || row.contextText !== input.contextText
      || row.subtitleStartMs !== input.subtitleStartMs
      || row.subtitleEndMs !== input.subtitleEndMs
    ) return false;
    row.kind = "image";
    row.frameStatus = null;
    row.frameAttemptId = null;
    row.frameError = null;
    row.objectKey = input.objectKey;
    if (failure === "commit-then-throw") throw new Error("Synthetic lost acknowledgement.");
    return true;
  }

  async findById(id: string): Promise<{ kind: "moment" | "image"; objectKey: string | null } | null> {
    if (this.failFindById) throw new Error("Synthetic database failure.");
    const row = this.rows.get(id);
    return row ? { kind: row.kind, objectKey: row.objectKey } : null;
  }

  async failFrame(id: string, frameAttemptId: string, message: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.frameStatus !== "processing" || row.frameAttemptId !== frameAttemptId) return false;
    row.frameStatus = "failed";
    row.frameAttemptId = null;
    row.frameError = message;
    return true;
  }

  async createDeletionJobs(objectKeys: string[]): Promise<void> {
    this.deletionJobs.push(...objectKeys);
  }
}

type FakeYouTube = {
  downloads: YouTubeFrameDownloadInput[];
  cleaned: string[];
  downloadVideo(input: YouTubeFrameDownloadInput): Promise<YouTubeFrameDownload>;
};

function fakeYouTube(options: {
  failSections?: boolean;
} = {}): FakeYouTube {
  const downloads: YouTubeFrameDownloadInput[] = [];
  const cleaned: string[] = [];
  return {
    downloads,
    cleaned,
    async downloadVideo(input) {
      downloads.push(input);
      const section = input.startMs !== undefined && input.endMs !== undefined;
      if (section && options.failSections) {
        throw new YouTubeError("YOUTUBE_DOWNLOAD_FAILED", "Synthetic section failure.");
      }
      const path = `${input.videoId}-${section ? "section" : "full"}-${downloads.length}.mp4`;
      return {
        path,
        filename: path,
        sizeBytes: 1_024,
        offsetMs: section ? input.startMs! : 0,
        cleanup: async () => { cleaned.push(path); },
      };
    },
  };
}

function runWorker(
  repository: FakeFrameRepository,
  youtube: FakeYouTube,
  options: {
    limit?: number;
    maxRuntimeMs?: number;
    now?: () => number;
    storage?: FakeObjectStorage;
    extractFrame?: (path: string, timeMs: number) => Promise<Uint8Array>;
  } = {},
) {
  const storage = options.storage ?? new FakeObjectStorage();
  const renderedTexts: Array<string | null | undefined> = [];
  const renderedDimensions: Array<number | undefined> = [];
  const extracted: Array<{ path: string; timeMs: number }> = [];
  const worker = new VideoFrameWorker(
    {
      repository,
      storage,
      youtube,
      probe: async (): Promise<VideoProbe> => ({
        durationMs: 600_000,
        width: 1_280,
        height: 720,
        videoCodec: "h264",
        pixFmt: "yuv420p",
        colorTransfer: null,
        colorPrimaries: null,
        isHdr: false,
        hasAudio: true,
        subtitleTracks: [],
      }),
      extractFrame: async (path, timeMs) => {
        extracted.push({ path, timeMs });
        if (options.extractFrame) return options.extractFrame(path, timeMs);
        return new Uint8Array([1, 2, 3]);
      },
      renderFrame: async (_png, renderOptions) => {
        renderedTexts.push(renderOptions?.subtitleText);
        renderedDimensions.push(renderOptions?.maximumDimension);
        return {
          bytes: new Uint8Array([9, 8, 7, 6]),
          mimeType: "image/webp",
          width: 640,
          height: 360,
        };
      },
    },
    {
      limit: options.limit ?? 10,
      ...(options.maxRuntimeMs !== undefined ? { maxRuntimeMs: options.maxRuntimeMs } : {}),
      ...(options.now ? { now: options.now } : {}),
    },
  );
  return { worker, storage, renderedTexts, renderedDimensions, extracted };
}

describe("VideoFrameWorker", () => {
  test("maps YouTube quality to the longest still side and keeps the legacy cap", () => {
    expect(frameMaximumDimension(480)).toBe(854);
    expect(frameMaximumDimension(720)).toBe(1_280);
    expect(frameMaximumDimension(null)).toBe(1_280);
  });

  test("groups captures by video and downloads one section for the whole group", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Premier texte",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    repository.add({
      id: "cap-a2",
      sourceUrl: VIDEO_A,
      contextText: "Deuxième texte",
      subtitleStartMs: 20_000,
      subtitleEndMs: 22_000,
    });
    repository.add({
      id: "cap-b1",
      sourceUrl: VIDEO_B,
      contextText: "Third text",
      subtitleStartMs: 30_000,
      subtitleEndMs: 32_000,
    });
    const youtube = fakeYouTube();
    const { worker, storage, renderedTexts } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report).toEqual({
      processedVideos: 2,
      processedFrames: 3,
      completedFrames: 3,
      failedFrames: 0,
      stoppedByRuntime: false,
    });
    expect(youtube.downloads.filter((call) => call.videoId === "aaaaaaaaaaa")).toHaveLength(1);
    expect(youtube.downloads.find((call) => call.videoId === "aaaaaaaaaaa")).toMatchObject({
      startMs: 2_000,
      endMs: 30_000,
    });
    expect(youtube.downloads.filter((call) => call.videoId === "bbbbbbbbbbb")).toHaveLength(1);
    expect(renderedTexts).toEqual(["Premier texte", "Deuxième texte", "Third text"]);
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "image",
      frameStatus: null,
      objectKey: expect.stringContaining("cap-a1"),
    });
    expect(repository.rows.get("cap-b1")?.kind).toBe("image");
    expect([...storage.objects.keys()].sort()).toHaveLength(3);
    expect(youtube.cleaned).toHaveLength(2);
  });

  test("downloads the group at its highest quality and renders each frame at its own cap", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Small",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
      videoHeight: 480,
    });
    repository.add({
      id: "cap-a2",
      sourceUrl: VIDEO_A,
      contextText: "Large",
      subtitleStartMs: 20_000,
      subtitleEndMs: 22_000,
      videoHeight: 720,
    });
    const youtube = fakeYouTube();
    const { worker, renderedDimensions } = runWorker(repository, youtube);

    await worker.run();

    expect(youtube.downloads).toHaveLength(1);
    expect(youtube.downloads[0]).toMatchObject({ videoId: "aaaaaaaaaaa", maxHeight: 720 });
    expect(renderedDimensions).toEqual([854, 1_280]);
  });

  test("falls back to the full video when the section download fails", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Section fallback",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    const youtube = fakeYouTube({ failSections: true });
    const { worker } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report.completedFrames).toBe(1);
    expect(youtube.downloads.map((call) => ({ startMs: call.startMs, endMs: call.endMs }))).toEqual([
      { startMs: 2_000, endMs: 20_000 },
      { startMs: undefined, endMs: undefined },
    ]);
    expect(repository.rows.get("cap-a1")?.kind).toBe("image");
  });

  test("retries failed section timestamps from one full download", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Full fallback",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    const youtube = fakeYouTube();
    const { worker, storage } = runWorker(repository, youtube, {
      extractFrame: async (path) => {
        if (path.includes("section")) throw new Error("Synthetic seek failure.");
        return new Uint8Array([1, 2, 3]);
      },
    });

    const report = await worker.run();

    expect(report.completedFrames).toBe(1);
    expect(youtube.downloads).toHaveLength(2);
    expect(youtube.downloads[0]).toMatchObject({ videoId: "aaaaaaaaaaa", startMs: 2_000, endMs: 20_000 });
    expect(youtube.downloads[1]).toEqual({ videoId: "aaaaaaaaaaa", maxHeight: null });
    expect(youtube.cleaned).toHaveLength(2);
    expect(storage.objects.size).toBe(1);
    expect(repository.rows.get("cap-a1")?.kind).toBe("image");
  });

  test("fails captures with an unusable source without downloading", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-bad",
      sourceUrl: "https://example.com/not-a-video",
      contextText: "No source",
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
    });
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report.processedVideos).toBe(0);
    expect(youtube.downloads).toHaveLength(0);
    expect(repository.rows.get("cap-bad")).toMatchObject({
      kind: "moment",
      frameStatus: "failed",
    });
    expect(repository.rows.get("cap-bad")?.frameError).toContain("FRAME_SOURCE_INVALID");
  });

  test("stops after the source-video limit", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
    });
    repository.add({
      id: "cap-b1",
      sourceUrl: VIDEO_B,
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
    });
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube, { limit: 1 });

    const report = await worker.run();

    expect(report.processedVideos).toBe(1);
    expect(youtube.downloads).toHaveLength(1);
    expect(repository.rows.get("cap-a1")?.kind).toBe("image");
    expect(repository.rows.get("cap-b1")).toMatchObject({ kind: "moment", frameStatus: "queued" });
  });

  test("returns unprocessed requests to the queue when the runtime limit is reached mid-group", async () => {
    const repository = new FakeFrameRepository();
    for (let index = 0; index < 3; index += 1) {
      repository.add({
        id: `cap-a${index + 1}`,
        sourceUrl: VIDEO_A,
        contextText: `Frame ${index + 1}`,
        subtitleStartMs: 10_000 + index * 10_000,
        subtitleEndMs: 12_000 + index * 10_000,
      });
    }
    let clock = 0;
    const youtube = fakeYouTube();
    const { worker, storage } = runWorker(repository, youtube, {
      maxRuntimeMs: 1_000,
      now: () => clock,
      extractFrame: async () => {
        clock += 600;
        return new Uint8Array([1, 2, 3]);
      },
    });

    const report = await worker.run();

    expect(report).toMatchObject({
      processedFrames: 2,
      completedFrames: 2,
      failedFrames: 0,
      stoppedByRuntime: true,
    });
    expect(repository.rows.get("cap-a1")).toMatchObject({ kind: "image" });
    expect(repository.rows.get("cap-a2")).toMatchObject({ kind: "image" });
    expect(repository.rows.get("cap-a3")).toMatchObject({
      kind: "moment",
      frameStatus: "queued",
      frameAttemptId: null,
      frameAttemptedAt: null,
    });
    expect(storage.objects.size).toBe(2);
    expect(youtube.cleaned).toHaveLength(1);
  });

  test("renews the processing lease while a long render batch runs", async () => {
    const repository = new FakeFrameRepository();
    for (let index = 0; index < 20; index += 1) {
      repository.add({
        id: `cap-${index}`,
        sourceUrl: VIDEO_A,
        contextText: `Frame ${index}`,
        subtitleStartMs: 10_000 + index * 1_000,
        subtitleEndMs: 11_000 + index * 1_000,
      });
    }
    let clock = 0;
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube, {
      now: () => clock,
      extractFrame: async () => {
        // Twenty frames at six minutes each exceeds the one-hour lease.
        clock += 6 * 60_000;
        return new Uint8Array([1, 2, 3]);
      },
    });

    const report = await worker.run();

    expect(report.completedFrames).toBe(20);
    // One renewal follows the download, and the render loop renews every five
    // minutes of worker time.
    expect(repository.renewals.length).toBeGreaterThan(1);
    expect(repository.renewals.every((renewal) => renewal.ids.length === 20)).toBe(true);
  });

  test("leaves a freshly claimed request to the live worker that owns it", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Live attempt",
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
      frameStatus: "processing",
      frameAttemptedAt: new Date(),
      frameAttemptId: crypto.randomUUID(),
    });
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(repository.lastResetBefore).not.toBeNull();
    const leaseMs = Date.now() - repository.lastResetBefore!.getTime();
    expect(leaseMs).toBeGreaterThanOrEqual(59 * 60_000);
    expect(leaseMs).toBeLessThan(61 * 60_000);
    expect(youtube.downloads).toHaveLength(0);
    expect(report.processedFrames).toBe(0);
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "moment",
      frameStatus: "processing",
    });
  });

  test("recovers a request whose processing lease has expired", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Interrupted attempt",
      subtitleStartMs: 1_000,
      subtitleEndMs: 2_000,
      frameStatus: "processing",
      frameAttemptedAt: new Date(Date.now() - 2 * 60 * 60_000),
      frameAttemptId: crypto.randomUUID(),
    });
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report.completedFrames).toBe(1);
    expect(repository.rows.get("cap-a1")?.kind).toBe("image");
  });

  test("a late completion cannot delete an image another attempt already stored", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Overlapping attempt",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    const youtube = fakeYouTube();
    const storage = new FakeObjectStorage();
    const completedKey = captureObjectKey("cap-a1");
    const { worker } = runWorker(repository, youtube, {
      storage,
      extractFrame: async () => {
        // Another worker finishes this capture while this attempt renders.
        const row = repository.rows.get("cap-a1")!;
        row.kind = "image";
        row.frameStatus = null;
        row.frameAttemptId = null;
        row.objectKey = completedKey;
        storage.objects.set(completedKey, {
          bytes: new Uint8Array([7, 7, 7]),
          metadata: { contentType: "image/webp" },
        });
        return new Uint8Array([1, 2, 3]);
      },
    });

    const report = await worker.run();

    expect(report.completedFrames).toBe(0);
    expect(report.failedFrames).toBe(1);
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "image",
      objectKey: completedKey,
    });
    expect(storage.objects.has(completedKey)).toBe(true);
  });

  const renderFieldChanges: Array<{
    label: string;
    mutate: (row: FakeFrameRow) => void;
  }> = [
    {
      label: "context text",
      mutate: (row) => { row.contextText = "Edited while rendering"; },
    },
    {
      label: "source URL",
      mutate: (row) => { row.sourceUrl = VIDEO_B; },
    },
    {
      label: "subtitle timing",
      mutate: (row) => {
        row.subtitleStartMs = 11_000;
        row.subtitleEndMs = 13_000;
      },
    },
  ];

  for (const { label, mutate } of renderFieldChanges) {
    test(`rejects a frame when the ${label} changes during rendering`, async () => {
      const repository = new FakeFrameRepository();
      repository.add({
        id: "cap-a1",
        sourceUrl: VIDEO_A,
        contextText: "Original context",
        subtitleStartMs: 10_000,
        subtitleEndMs: 12_000,
      });
      const youtube = fakeYouTube();
      const storage = new FakeObjectStorage();
      const { worker } = runWorker(repository, youtube, {
        storage,
        extractFrame: async () => {
          mutate(repository.rows.get("cap-a1")!);
          return new Uint8Array([1, 2, 3]);
        },
      });

      const report = await worker.run();

      expect(report.completedFrames).toBe(0);
      expect(report.failedFrames).toBe(1);
      expect(repository.rows.get("cap-a1")).toMatchObject({
        kind: "moment",
        frameStatus: "failed",
      });
      expect(repository.rows.get("cap-a1")?.frameError).toContain("FRAME_CAPTURE_CHANGED");
      expect(storage.objects.size).toBe(0);
    });
  }

  test("cleans up an uploaded frame and keeps processing the group when completion fails", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "First",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    repository.add({
      id: "cap-a2",
      sourceUrl: VIDEO_A,
      contextText: "Second",
      subtitleStartMs: 20_000,
      subtitleEndMs: 22_000,
    });
    repository.completeFailures.set("cap-a1", "throw");
    const youtube = fakeYouTube();
    const { worker, storage } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report).toMatchObject({ processedFrames: 2, completedFrames: 1, failedFrames: 1 });
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "moment",
      frameStatus: "failed",
      objectKey: null,
    });
    expect(repository.rows.get("cap-a1")?.frameError).toContain("FRAME_STORE_FAILED");
    expect(repository.rows.get("cap-a2")).toMatchObject({ kind: "image" });
    expect(storage.objects.size).toBe(1);
    expect([...storage.objects.keys()][0]).toContain("cap-a2");
    expect(repository.deletionJobs).toHaveLength(0);
  });

  test("keeps the stored frame when the completion committed before the error", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Committed",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    repository.completeFailures.set("cap-a1", "commit-then-throw");
    const youtube = fakeYouTube();
    const { worker, storage } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report).toMatchObject({ completedFrames: 1, failedFrames: 0 });
    const row = repository.rows.get("cap-a1");
    expect(row?.kind).toBe("image");
    expect(row?.objectKey).not.toBeNull();
    expect(storage.objects.has(row!.objectKey!)).toBe(true);
  });

  test("leaves the stored object in place when the attachment cannot be verified", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Unverified",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    repository.completeFailures.set("cap-a1", "throw");
    repository.failFindById = true;
    const youtube = fakeYouTube();
    const { worker, storage } = runWorker(repository, youtube);

    const report = await worker.run();

    expect(report).toMatchObject({ completedFrames: 0, failedFrames: 1 });
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "moment",
      frameStatus: "failed",
    });
    expect(repository.rows.get("cap-a1")?.frameError).toContain("FRAME_STORE_UNVERIFIED");
    expect(storage.objects.size).toBe(1);
    expect(repository.deletionJobs).toHaveLength(0);
  });

  test("a stale failure cannot mark a reclaimed request as failed", async () => {
    const repository = new FakeFrameRepository();
    repository.add({
      id: "cap-a1",
      sourceUrl: VIDEO_A,
      contextText: "Stale failure",
      subtitleStartMs: 10_000,
      subtitleEndMs: 12_000,
    });
    const youtube = fakeYouTube();
    const { worker } = runWorker(repository, youtube, {
      extractFrame: async () => {
        // Another run reclaimed the row while this attempt was downloading.
        const row = repository.rows.get("cap-a1")!;
        row.frameStatus = "processing";
        row.frameAttemptId = "newer-attempt";
        throw new Error("Synthetic extraction failure.");
      },
    });

    const report = await worker.run();

    expect(report.failedFrames).toBe(1);
    expect(repository.rows.get("cap-a1")).toMatchObject({
      kind: "moment",
      frameStatus: "processing",
      frameAttemptId: "newer-attempt",
    });
    expect(repository.rows.get("cap-a1")?.frameError).toBeNull();
  });
});
