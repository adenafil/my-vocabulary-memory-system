import { describe, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import type { RemoteCue, RemoteFrameResult, VideoImport } from "@/types/api";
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function frameResult(processedCues: number, failedCues = 0, totalCues = processedCues): RemoteFrameResult {
  return {
    status: "recorded",
    import: makeImport({
      status: "processing",
      totalCues,
      processedCues,
      failedCues,
    }),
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
    expect(phases).toContain("preparing");
    expect(phases.indexOf("preparing")).toBeLessThan(phases.indexOf("processing"));
    expect(phases).toContain("completing");
    expect(phases.at(-1)).toBe("completed");
  });

  test("reports local preparation before the first capture settles", async () => {
    const captureGate = deferred<Blob>();
    const only = cue("cue-1", 1);
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 1 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 1 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues: [only], nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn().mockResolvedValue(frameResult(1, 0, 1)),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 1, processedCues: 1 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 1, processedCues: 1 }),
      }),
    });
    const progress: PhoneImportProgress[] = [];
    const captureFrame = vi.fn(() => captureGate.promise);

    const run = runPhoneImport({
      plan,
      api,
      captureFrame,
      paceMs: 0,
      onProgress: (next) => progress.push(next),
    });

    await vi.waitFor(() => expect(captureFrame).toHaveBeenCalledTimes(1));
    expect(progress.some((event) => event.phase === "preparing")).toBe(true);
    expect(progress.some((event) => event.phase === "processing")).toBe(false);
    expect(api.uploadRemoteFrame).not.toHaveBeenCalled();

    captureGate.resolve(new Blob(["webp"], { type: "image/webp" }));
    await expect(run).resolves.toMatchObject({ status: "completed" });
    expect(progress.some((event) => event.phase === "processing")).toBe(true);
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
    const captureFrame = vi.fn(async (timeMs: number) => {
      if (timeMs < 2_000) throw new Error("Decoder stalled");
      return new Blob(["webp"], { type: "image/webp" });
    });

    const result = await runPhoneImport({ plan, api, captureFrame, paceMs: 0 });

    expect(api.failRemoteCue).toHaveBeenCalledWith("import-1", "cue-1", expect.stringContaining("Decoder stalled"));
    expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(1);
    expect(api.uploadRemoteFrame).toHaveBeenCalledWith("import-1", "cue-2", expect.any(Blob));
    expect(result.failedCues).toBe(1);
  });

  test("captures up to three cues concurrently", async () => {
    const cues = [cue("cue-1", 1), cue("cue-2", 2), cue("cue-3", 3), cue("cue-4", 4)];
    const gates = new Map<number, ReturnType<typeof deferred<Blob>>>();
    for (const item of cues.slice(0, 3)) gates.set(item.sampleTimeMs, deferred<Blob>());
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 4 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 4 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues, nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn((_importId: string, _cueId: string, _frame: Blob) =>
        Promise.resolve(frameResult(4, 0, 4))),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 4, processedCues: 4 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 4, processedCues: 4 }),
      }),
    });
    const captureFrame = vi.fn(async (timeMs: number) => {
      const gate = gates.get(timeMs);
      if (gate) return gate.promise;
      return new Blob(["webp"], { type: "image/webp" });
    });

    const run = runPhoneImport({ plan, api, captureFrame, paceMs: 0 });

    await vi.waitFor(() => expect(captureFrame).toHaveBeenCalledTimes(3));
    expect(api.uploadRemoteFrame).not.toHaveBeenCalled();
    expect(captureFrame).toHaveBeenNthCalledWith(1, cues[0]!.sampleTimeMs, cues[0]!.endMs);
    expect(captureFrame).toHaveBeenNthCalledWith(2, cues[1]!.sampleTimeMs, cues[1]!.endMs);
    expect(captureFrame).toHaveBeenNthCalledWith(3, cues[2]!.sampleTimeMs, cues[2]!.endMs);

    gates.get(cues[0]!.sampleTimeMs)!.resolve(new Blob(["webp"], { type: "image/webp" }));
    await vi.waitFor(() => expect(captureFrame).toHaveBeenCalledTimes(4));
    expect(captureFrame).toHaveBeenNthCalledWith(4, cues[3]!.sampleTimeMs, cues[3]!.endMs);

    for (const item of cues.slice(1, 3)) {
      gates.get(item.sampleTimeMs)!.resolve(new Blob(["webp"], { type: "image/webp" }));
    }
    await expect(run).resolves.toMatchObject({ status: "completed" });
    expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(4);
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

  test("pipelines capture with at most three uploads in flight", async () => {
    const cues = [cue("cue-1", 1), cue("cue-2", 2), cue("cue-3", 3), cue("cue-4", 4)];
    const pending = new Map<string, ReturnType<typeof deferred<RemoteFrameResult>>>();
    let inFlight = 0;
    let maxInFlight = 0;
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 4 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 4 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues, nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn((_importId: string, cueId: string) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const gate = deferred<RemoteFrameResult>();
        pending.set(cueId, gate);
        return gate.promise.finally(() => {
          inFlight -= 1;
        });
      }),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 4, processedCues: 4 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 4, processedCues: 4 }),
      }),
    });
    const captureFrame = vi.fn(async () => new Blob(["webp"], { type: "image/webp" }));

    const run = runPhoneImport({ plan, api, captureFrame, paceMs: 0 });

    await vi.waitFor(() => expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(3));
    expect(captureFrame).toHaveBeenCalledTimes(3);
    expect(pending.has("cue-4")).toBe(false);

    pending.get("cue-1")!.resolve(frameResult(1, 0, 4));
    await vi.waitFor(() => expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(4));
    expect(captureFrame).toHaveBeenCalledTimes(4);
    expect(pending.has("cue-4")).toBe(true);

    pending.get("cue-2")!.resolve(frameResult(2, 0, 4));
    pending.get("cue-3")!.resolve(frameResult(3, 0, 4));
    pending.get("cue-4")!.resolve(frameResult(4, 0, 4));

    const result = await run;
    expect(result.status).toBe("completed");
    expect(maxInFlight).toBe(3);
    expect(captureFrame).toHaveBeenNthCalledWith(4, cues[3]!.sampleTimeMs, cues[3]!.endMs);
  });

  test("reports one failed upload without stopping the other queued uploads", async () => {
    const cues = [cue("cue-1", 1), cue("cue-2", 2)];
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 2 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues, nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn()
        .mockRejectedValueOnce(new ApiError(400, "VIDEO_FRAME_TYPE_UNSUPPORTED", "Frames must be WebP."))
        .mockResolvedValueOnce(frameResult(2, 1, 2)),
      failRemoteCue: vi.fn().mockResolvedValue({ import: makeImport({ status: "processing", totalCues: 2 }) }),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2, failedCues: 1 }),
      }),
    });
    const captureFrame = vi.fn(async () => new Blob(["webp"], { type: "image/webp" }));
    const progress: PhoneImportProgress[] = [];

    const result = await runPhoneImport({
      plan,
      api,
      captureFrame,
      paceMs: 0,
      onProgress: (next) => progress.push(next),
    });

    expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(2);
    expect(api.failRemoteCue).toHaveBeenCalledWith(
      "import-1",
      "cue-1",
      expect.stringContaining("Frames must be WebP."),
    );
    expect(result.failedCues).toBe(1);
    expect(progress.some((event) => event.phase === "processing" && event.failed === 1)).toBe(true);
  });

  test("aborts in-flight uploads and stops capturing new cues", async () => {
    const controller = new AbortController();
    const cues = [cue("cue-1", 1), cue("cue-2", 2), cue("cue-3", 3), cue("cue-4", 4)];
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 4 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 4 }),
      }),
      listRemoteCues: vi.fn().mockResolvedValueOnce({ cues, nextPosition: null }),
      uploadRemoteFrame: vi.fn((_importId: string, _cueId: string, _frame: Blob, signal?: AbortSignal) =>
        new Promise<RemoteFrameResult>((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Upload canceled.", "AbortError")),
            { once: true },
          );
        })),
      failRemoteCue: vi.fn(),
      completeRemoteImport: vi.fn(),
    });
    const captureFrame = vi.fn(async () => new Blob(["webp"], { type: "image/webp" }));

    const run = runPhoneImport({
      plan,
      api,
      captureFrame,
      paceMs: 0,
      signal: controller.signal,
    });

    await vi.waitFor(() => expect(api.uploadRemoteFrame).toHaveBeenCalledTimes(3));
    expect(captureFrame).toHaveBeenCalledTimes(3);

    controller.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });

    expect(captureFrame).toHaveBeenCalledTimes(3);
    expect(api.failRemoteCue).not.toHaveBeenCalled();
    expect(api.completeRemoteImport).not.toHaveBeenCalled();
  });

  test("does not add a fixed pause between cues by default", async () => {
    const cues = [cue("cue-1", 1), cue("cue-2", 2)];
    const api = createApi({
      createRemoteImport: vi.fn().mockResolvedValue({ import: makeImport({ totalCues: 2 }) }),
      startRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2 }),
      }),
      listRemoteCues: vi.fn()
        .mockResolvedValueOnce({ cues, nextPosition: null })
        .mockResolvedValue({ cues: [], nextPosition: null }),
      uploadRemoteFrame: vi.fn()
        .mockResolvedValueOnce(frameResult(1, 0, 2))
        .mockResolvedValueOnce(frameResult(2, 0, 2)),
      getRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "processing", totalCues: 2, processedCues: 2 }),
      }),
      completeRemoteImport: vi.fn().mockResolvedValue({
        import: makeImport({ status: "completed", totalCues: 2, processedCues: 2 }),
      }),
    });
    const timeoutSpy = vi.spyOn(window, "setTimeout");

    try {
      const result = await runPhoneImport({
        plan,
        api,
        captureFrame: async () => new Blob(["webp"], { type: "image/webp" }),
      });
      expect(result.status).toBe("completed");
    } finally {
      const timerCalls = timeoutSpy.mock.calls.length;
      timeoutSpy.mockRestore();
      expect(timerCalls).toBe(0);
    }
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
