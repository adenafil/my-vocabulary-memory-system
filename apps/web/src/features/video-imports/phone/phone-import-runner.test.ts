import { describe, expect, test, vi } from "vitest";
import type { RemoteCue, VideoImport } from "@/types/api";
import {
  clientRequestIdFor,
  defaultDeviceName,
  newClientRequestIdFor,
  runPhoneImport,
  type PhoneImportApi,
  type PhoneImportProgress,
} from "./phone-import-runner";

function makeImport(overrides: Partial<VideoImport> = {}): VideoImport {
  return {
    id: "import-1",
    captureSessionId: null,
    uploadBatchId: null,
    sourceKind: "device_remote",
    sourceFilename: "film.mkv",
    sourceSizeBytes: 123,
    sourceTitle: "Film",
    sourceUrl: null,
    sourceVideoId: null,
    sourceChannel: null,
    sourceDurationMs: null,
    videoHeight: null,
    downloadedAt: null,
    subtitleSource: "embedded",
    subtitleTrackIndex: null,
    subtitleLanguage: null,
    subtitleFilename: "film.srt",
    subtitleOrigin: null,
    subtitleTranslated: false,
    status: "queued",
    totalCues: 0,
    processedCues: 0,
    failedCues: 0,
    skippedCues: 0,
    offsetMs: 0,
    burnSubtitle: true,
    captureFrames: true,
    errorMessage: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    startedAt: null,
    completedAt: null,
    sourceDeletedAt: null,
    runRequestedAt: null,
    sessionName: null,
    ...overrides,
  };
}

function cue(id: string, position: number): RemoteCue {
  return {
    id,
    position,
    startMs: position * 1_000,
    endMs: position * 1_000 + 900,
    sampleTimeMs: position * 1_000 + 200,
    text: `Cue ${position}`,
    status: "pending",
    errorMessage: null,
  };
}

function createApi(overrides: Partial<PhoneImportApi>): PhoneImportApi {
  return {
    createRemoteImport: vi.fn(),
    getRemoteImport: vi.fn(),
    startRemoteImport: vi.fn(),
    listRemoteCues: vi.fn(),
    uploadRemoteFrame: vi.fn(),
    failRemoteCue: vi.fn(),
    completeRemoteImport: vi.fn(),
    cancelRemoteImport: vi.fn(),
    retryRemoteImport: vi.fn(),
    ...overrides,
  } as PhoneImportApi;
}

const plan = {
  file: new File(["film"], "film.mkv", { type: "video/x-matroska" }),
  srt: new Blob(["1\n00:00:01,000 --> 00:00:02,000\nHello\n"], { type: "application/x-subrip" }),
  srtFilename: "film.srt",
  sourceTitle: "Film",
  captureSessionId: "session-1",
  offsetMs: 250,
  burnSubtitle: false,
  subtitleTrackIndex: 3,
  subtitleLanguage: "eng",
  deviceName: "Pixel 7",
  clientRequestId: "abc12345",
};

describe("runPhoneImport", () => {
  test("creates, starts, streams frames, and completes a new import", async () => {
    const first = cue("cue-1", 1);
    const second = cue("cue-2", 2);
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 2 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 2 }) }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues: [first, second], nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn()
        .mockResolvedValueOnce({ status: "recorded", import: makeImport({ status: "processing", totalCues: 2, processedCues: 1 }) })
        .mockResolvedValueOnce({ status: "duplicate", import: makeImport({ status: "processing", totalCues: 2, processedCues: 2 }) }),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2 }),
      }),
    });
    const captureFrame = vi.fn(async () => new Blob(["webp"], { type: "image/webp" }));
    const phases: PhoneImportProgress["phase"][] = [];

    const result = await runPhoneImport({
      plan,
      api,
      captureFrame,
      paceMs: 0,
      onProgress: (next) => phases.push(next.phase),
    });

    expect(result.status).toBe("completed");
    expect(api.createRemoteImport).toHaveBeenCalledWith(expect.objectContaining({
      filename: "film.mkv",
      deviceName: "Pixel 7",
      captureSessionId: "session-1",
      offsetMs: 250,
      burnSubtitle: false,
      subtitleTrackIndex: 3,
      subtitleLanguage: "eng",
      clientRequestId: "abc12345",
      srtFilename: "film.srt",
    }));
    expect(api.startRemoteImport).toHaveBeenCalledWith("import-1");
    expect(captureFrame).toHaveBeenNthCalledWith(1, first.sampleTimeMs, first.endMs);
    expect(api.uploadRemoteFrame).toHaveBeenNthCalledWith(2, "import-1", "cue-2", expect.any(Blob));
    expect(api.getRemoteImport).toHaveBeenCalledWith("import-1");
    expect(api.completeRemoteImport).toHaveBeenCalledTimes(1);
    expect(phases[0]).toBe("creating");
    expect(phases).toContain("starting");
    expect(phases).toContain("completing");
    expect(phases.at(-1)).toBe("completed");
  });

  test("reports a failed cue and keeps going", async () => {
    const first = cue("cue-1", 1);
    const second = cue("cue-2", 2);
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 2 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 2 }) }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues: [first, second], nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn().mockResolvedValue({
        status: "recorded",
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
      failRemoteCue: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 2 }) }),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
    });
    const captureFrame = vi.fn()
      .mockRejectedValueOnce(new Error("Decoder stalled"))
      .mockRejectedValueOnce(new Error("Decoder stalled again"))
      .mockResolvedValueOnce(new Blob(["webp"], { type: "image/webp" }));

    const result = await runPhoneImport({ plan, api, captureFrame, paceMs: 0 });

    expect(api.failRemoteCue).toHaveBeenCalledWith("import-1", "cue-1", expect.stringContaining("Decoder stalled"));
    expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(1);
    expect(result.failedCues).toBe(1);
  });

  test("does not loop forever when reporting a failed cue also fails", async () => {
    const only = cue("cue-1", 1);
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 1 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 1 }) }),
      listRemoteCues: vi.fn().mockResolvedValue({ cues: [only], nextPosition: null }),
      failRemoteCue: vi.fn().mockRejectedValue(new Error("Network down")),
      getRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 1 }) }),
      completeRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 1 }) }),
    });
    const captureFrame = vi.fn().mockRejectedValue(new Error("No frame"));

    await expect(runPhoneImport({ plan, api, captureFrame, paceMs: 0 })).rejects.toThrow(
      /still pending on the server/i,
    );
    expect(api.listRemoteCues).toHaveBeenCalledTimes(2);
  });

  test("stops immediately when the run is aborted", async () => {
    const controller = new AbortController();
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 1 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 1 }) }),
      listRemoteCues: vi.fn().mockResolvedValue({ cues: [cue("cue-1", 1)], nextPosition: null }),
      failRemoteCue: vi.fn(),
      completeRemoteImport: vi.fn(),
    });
    const captureFrame = vi.fn(async () => {
      controller.abort();
      return new Blob(["webp"], { type: "image/webp" });
    });

    await expect(runPhoneImport({
      plan,
      api,
      captureFrame,
      paceMs: 0,
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });

    expect(api.uploadRemoteFrame).not.toHaveBeenCalled();
    expect(api.failRemoteCue).not.toHaveBeenCalled();
    expect(api.completeRemoteImport).not.toHaveBeenCalled();
  });

  test("resumes an existing import from its pending cues", async () => {
    const remaining = cue("cue-2", 2);
    const api = createApi({
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 1 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues: [remaining], nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn().mockResolvedValue({
        status: "recorded",
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2 }),
      }),
    });

    const result = await runPhoneImport({
      plan,
      api,
      existingImportId: "import-1",
      captureFrame: async () => new Blob(["webp"], { type: "image/webp" }),
      paceMs: 0,
    });

    expect(api.createRemoteImport).not.toHaveBeenCalled();
    expect(api.startRemoteImport).not.toHaveBeenCalled();
    expect(api.uploadRemoteFrame).toHaveBeenCalledWith("import-1", "cue-2", expect.any(Blob));
    expect(result.status).toBe("completed");
  });

  test("retries failed cues before resuming", async () => {
    const remaining = cue("cue-2", 2);
    const api = createApi({
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
      retryRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "queued", totalCues: 2, processedCues: 1 }),
      }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 1 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues: [remaining], nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn().mockResolvedValue({
        status: "recorded",
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2 }),
      }),
    });
    const phases: PhoneImportProgress["phase"][] = [];

    await runPhoneImport({
      plan,
      api,
      existingImportId: "import-1",
      captureFrame: async () => new Blob(["webp"], { type: "image/webp" }),
      paceMs: 0,
      onProgress: (next) => phases.push(next.phase),
    });

    expect(api.retryRemoteImport).toHaveBeenCalledWith("import-1");
    expect(api.startRemoteImport).toHaveBeenCalledWith("import-1");
    expect(phases).toContain("retrying");
  });

  test("returns a completed import without extra work", async () => {
    const completed = makeImport({ status: "completed", totalCues: 2, processedCues: 2 });
    const api = createApi({
      getRemoteImport: vi.fn().mockResolvedValue({ import: completed }),
    });

    const result = await runPhoneImport({
      plan,
      api,
      existingImportId: "import-1",
      captureFrame: vi.fn(),
    });

    expect(result).toBe(completed);
    expect(api.listRemoteCues).not.toHaveBeenCalled();
    expect(api.completeRemoteImport).not.toHaveBeenCalled();
  });
});

describe("helpers", () => {
  test("builds a stable client request id inside the schema limit", async () => {
    const file = new File(["film"], "film.mkv", { type: "video/x-matroska" });
    const id = await clientRequestIdFor(file, "Android PWA");
    expect(id).toMatch(/^[a-f0-9]{32}$/);
    expect(id).toHaveLength(32);
  });

  test("gives a new import of the same file a fresh request id", async () => {
    const file = new File(["film"], "film.mkv", { type: "video/x-matroska" });
    const first = await newClientRequestIdFor(file, "Android PWA");
    const second = await newClientRequestIdFor(file, "Android PWA");
    expect(first).toMatch(/^[a-f0-9]{32}$/);
    expect(second).toMatch(/^[a-f0-9]{32}$/);
    expect(second).not.toBe(first);
  });

  test("names the device for the server", () => {
    expect(defaultDeviceName()).toBe("Browser PWA");
  });
});
