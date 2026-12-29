import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { captureLocalFrame, openLocalFrameSource, type LocalVideo } from "./frame-extractor";

const rasterizerState = vi.hoisted(() => ({
  constructors: [] as Array<{ width: number; height: number }>,
  draws: [] as unknown[],
  blankQueue: [] as boolean[],
}));

const webCodecsState = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("./frame-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./frame-utils")>();
  class FakeFrameRasterizer {
    constructor(readonly width: number, readonly height: number) {
      rasterizerState.constructors.push({ width, height });
    }

    draw(source: unknown) {
      rasterizerState.draws.push(source);
    }

    isBlank() {
      return rasterizerState.blankQueue.shift() ?? false;
    }

    async encode() {
      const blob = new Blob(["video"], { type: "image/webp" });
      return marked(blob, "video");
    }
  }
  return { ...actual, FrameRasterizer: FakeFrameRasterizer };
});

vi.mock("./webcodecs-frame-extractor", () => ({
  createWebCodecsMkvFrameSource: (...args: unknown[]) => webCodecsState.create(...args),
  isFrameUnavailableError: (error: unknown) =>
    error instanceof Error && error.name === "FrameUnavailableError",
  isFrameCaptureTimeoutError: (error: unknown) =>
    error instanceof Error && error.name === "FrameCaptureTimeoutError",
}));

type MarkedBlob = Blob & { origin?: string };

function marked(blob: Blob, origin: string): Blob {
  Object.defineProperty(blob, "origin", { value: origin });
  return blob;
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

function fakeVideo(): LocalVideo {
  const element = Object.assign(new EventTarget(), {
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    load: vi.fn(),
    remove: vi.fn(),
  });
  let currentTime = 0;
  Object.defineProperty(element, "currentTime", {
    configurable: true,
    get: () => currentTime,
    set: (value: number) => {
      currentTime = value;
      queueMicrotask(() => element.dispatchEvent(new Event("seeked")));
    },
  });
  Object.defineProperty(element, "requestVideoFrameCallback", {
    configurable: true,
    value: (callback: () => void) => {
      queueMicrotask(() => callback());
      return 1;
    },
  });
  return {
    element: element as unknown as HTMLVideoElement,
    objectUrl: "blob:film",
    durationMs: 120_000,
    width: 1_920,
    height: 1_080,
  };
}

function gatedVideo() {
  const element = Object.assign(new EventTarget(), {
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    load: vi.fn(),
    remove: vi.fn(),
  });
  let currentTime = 0;
  let startedSeeks = 0;
  const waiters: Array<{ count: number; resolve: () => void }> = [];
  const pendingReleases: Array<() => void> = [];
  Object.defineProperty(element, "currentTime", {
    configurable: true,
    get: () => currentTime,
    set: (value: number) => {
      currentTime = value;
      startedSeeks += 1;
      pendingReleases.push(() => element.dispatchEvent(new Event("seeked")));
      for (const waiter of [...waiters]) {
        if (startedSeeks >= waiter.count) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve();
        }
      }
    },
  });
  Object.defineProperty(element, "requestVideoFrameCallback", {
    configurable: true,
    value: (callback: () => void) => {
      queueMicrotask(() => callback());
      return 1;
    },
  });
  return {
    video: {
      element: element as unknown as HTMLVideoElement,
      objectUrl: "blob:gated",
      durationMs: 120_000,
      width: 1_920,
      height: 1_080,
    } satisfies LocalVideo,
    element,
    waitForSeek(count: number): Promise<void> {
      if (startedSeeks >= count) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push({ count, resolve });
      });
    },
    release(): void {
      for (const dispatch of pendingReleases.splice(0)) dispatch();
    },
  };
}

function failingVideo() {
  const element = Object.assign(new EventTarget(), {
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    load: vi.fn(),
    remove: vi.fn(),
  });
  const attempted = deferred<void>();
  Object.defineProperty(element, "currentTime", {
    configurable: true,
    get: () => 0,
    set: () => {
      attempted.resolve();
      throw new Error("This device cannot seek a second video decoder.");
    },
  });
  return {
    video: {
      element: element as unknown as HTMLVideoElement,
      objectUrl: "blob:failing",
      durationMs: 120_000,
      width: 1_920,
      height: 1_080,
    } satisfies LocalVideo,
    element,
    attempted: attempted.promise,
  };
}

const film = new File(["film"], "film.mkv", { type: "video/x-matroska" });

beforeEach(() => {
  rasterizerState.constructors.length = 0;
  rasterizerState.draws.length = 0;
  rasterizerState.blankQueue.length = 0;
  webCodecsState.create.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("openLocalFrameSource", () => {
  test("serializes captures through the WebCodecs source", async () => {
    const first = deferred<Blob>();
    const second = deferred<Blob>();
    const capture = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });

    const video = fakeVideo();
    const plannedCaptures = [{ sampleTimeMs: 1_000, endMs: 2_000 }];
    const source = await openLocalFrameSource(film, video, { plannedCaptures });

    expect(webCodecsState.create).toHaveBeenCalledWith(film, video, { plannedCaptures });

    const blobOne = marked(new Blob(["one"], { type: "image/webp" }), "webcodecs");
    const blobTwo = marked(new Blob(["two"], { type: "image/webp" }), "webcodecs");
    const firstCapture = source.capture(1_000, 2_000);
    const secondCapture = source.capture(2_000, 3_000);
    await Promise.resolve();
    await Promise.resolve();

    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenNthCalledWith(1, 1_000, 2_000);

    first.resolve(blobOne);
    await expect(firstCapture).resolves.toBe(blobOne);
    await vi.waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
    expect(capture).toHaveBeenNthCalledWith(2, 2_000, 3_000);

    second.resolve(blobTwo);
    await expect(secondCapture).resolves.toBe(blobTwo);
    source.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("falls back to the video element permanently after two runtime failures", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const capture = vi.fn().mockRejectedValue(new Error("decoder crashed"));
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });

    const source = await openLocalFrameSource(film, fakeVideo(), { videoPoolSize: 1 });
    const first = await source.capture(0, 1_000);
    const second = await source.capture(0, 1_000);

    expect((first as MarkedBlob).origin).toBe("video");
    expect((second as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);

    const third = await source.capture(1_000, 2_000);
    expect((third as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(2);
    expect(rasterizerState.draws).toHaveLength(3);
  });

  test("falls back to <video> for a timed-out GOP while keeping WebCodecs for other cues", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("Decoder timed out"), { name: "FrameCaptureTimeoutError" });
    const webCodecsBlob = marked(new Blob(["webcodecs"], { type: "image/webp" }), "webcodecs");
    const capture = vi.fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(webCodecsBlob);
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });

    const source = await openLocalFrameSource(film, fakeVideo(), { videoPoolSize: 1 });
    const first = await source.capture(1_000, 2_000);
    expect((first as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();

    const second = await source.capture(2_000, 3_000);
    expect(second).toBe(webCodecsBlob);
    expect(capture).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();

    source.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("disables WebCodecs after three timeouts within the window even when healthy captures succeed between them", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("Decoder timed out"), { name: "FrameCaptureTimeoutError" });
    const webCodecsBlob = marked(new Blob(["webcodecs"], { type: "image/webp" }), "webcodecs");
    const capture = vi.fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(webCodecsBlob)
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(webCodecsBlob)
      .mockRejectedValueOnce(timeout);
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });
    let now = 0;

    const source = await openLocalFrameSource(film, fakeVideo(), {
      videoPoolSize: 1,
      now: () => now,
    });

    const first = await source.capture(0, 1_000);
    expect((first as MarkedBlob).origin).toBe("video");
    now = 20_000;
    const second = await source.capture(1_000, 2_000);
    expect(second).toBe(webCodecsBlob);
    now = 40_000;
    const third = await source.capture(2_000, 3_000);
    expect((third as MarkedBlob).origin).toBe("video");
    now = 60_000;
    const fourth = await source.capture(3_000, 4_000);
    expect(fourth).toBe(webCodecsBlob);
    expect(close).not.toHaveBeenCalled();

    now = 80_000;
    const fifth = await source.capture(4_000, 5_000);
    expect((fifth as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(5);
    expect(close).toHaveBeenCalledTimes(1);

    const sixth = await source.capture(5_000, 6_000);
    expect((sixth as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(5);
    source.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("forgets WebCodecs timeouts older than the circuit breaker window", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("Decoder timed out"), { name: "FrameCaptureTimeoutError" });
    const capture = vi.fn().mockRejectedValue(timeout);
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });
    let now = 0;

    const source = await openLocalFrameSource(film, fakeVideo(), {
      videoPoolSize: 1,
      now: () => now,
    });
    await source.capture(0, 1_000);
    now = 60_000;
    await source.capture(1_000, 2_000);
    expect(close).not.toHaveBeenCalled();

    now = 180_000;
    const third = await source.capture(2_000, 3_000);
    expect((third as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(3);
    expect(close).not.toHaveBeenCalled();

    const fourth = await source.capture(3_000, 4_000);
    expect((fourth as MarkedBlob).origin).toBe("video");
    expect(capture).toHaveBeenCalledTimes(4);
    expect(close).not.toHaveBeenCalled();
    source.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("keeps WebCodecs active when a cue frame is merely unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unavailable = Object.assign(new Error("No frame"), { name: "FrameUnavailableError" });
    const webCodecsBlob = marked(new Blob(["webcodecs"], { type: "image/webp" }), "webcodecs");
    const capture = vi.fn()
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce(webCodecsBlob);
    const close = vi.fn();
    webCodecsState.create.mockResolvedValue({ capture, close });

    const source = await openLocalFrameSource(film, fakeVideo(), { videoPoolSize: 1 });
    const first = await source.capture(0, 1_000);
    const second = await source.capture(0, 1_000);
    const third = await source.capture(0, 1_000);

    expect((first as MarkedBlob).origin).toBe("video");
    expect((second as MarkedBlob).origin).toBe("video");
    expect(third).toBe(webCodecsBlob);
    expect(capture).toHaveBeenCalledTimes(3);
    expect(close).not.toHaveBeenCalled();
  });

  test("falls back when the WebCodecs source cannot be created", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    webCodecsState.create.mockRejectedValue(new Error("unsupported codec"));

    const source = await openLocalFrameSource(film, fakeVideo(), { videoPoolSize: 1 });
    const blob = await source.capture(0, 1_000);

    expect(webCodecsState.create).toHaveBeenCalledTimes(1);
    expect((blob as MarkedBlob).origin).toBe("video");
  });

  test("captures concurrently across the video fallback pool", async () => {
    webCodecsState.create.mockResolvedValue(null);
    const primary = gatedVideo();
    const second = gatedVideo();
    const third = gatedVideo();
    const openVideoWorker = vi.fn()
      .mockResolvedValueOnce(second.video)
      .mockResolvedValueOnce(third.video);

    const source = await openLocalFrameSource(film, primary.video, {
      videoPoolSize: 3,
      openVideoWorker,
    });
    const captures = [
      source.capture(1_000, 2_000),
      source.capture(2_000, 3_000),
      source.capture(3_000, 4_000),
    ];

    await Promise.all([primary.waitForSeek(1), second.waitForSeek(1), third.waitForSeek(1)]);
    expect(openVideoWorker).toHaveBeenCalledTimes(2);
    primary.release();
    second.release();
    third.release();

    const blobs = await Promise.all(captures);
    expect(blobs.map((blob) => (blob as MarkedBlob).origin)).toEqual(["video", "video", "video"]);
    expect(rasterizerState.draws).toHaveLength(3);
    expect(new Set(rasterizerState.draws).size).toBe(3);
    source.close();
    expect(second.element.remove).toHaveBeenCalledTimes(1);
    expect(third.element.remove).toHaveBeenCalledTimes(1);
  });

  test("degrades to the primary video when extra workers cannot open", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    webCodecsState.create.mockResolvedValue(null);
    const openVideoWorker = vi.fn().mockRejectedValue(new Error("second decoder unsupported"));

    const source = await openLocalFrameSource(film, fakeVideo(), {
      videoPoolSize: 3,
      openVideoWorker,
    });
    const first = await source.capture(0, 1_000);
    const second = await source.capture(1_000, 2_000);

    expect((first as MarkedBlob).origin).toBe("video");
    expect((second as MarkedBlob).origin).toBe("video");
    expect(openVideoWorker).toHaveBeenCalledTimes(2);
    expect(rasterizerState.draws).toHaveLength(2);
    source.close();
  });

  test("drops a failing extra video worker and retries on the primary", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    webCodecsState.create.mockResolvedValue(null);
    const primary = gatedVideo();
    const failed = failingVideo();
    const openVideoWorker = vi.fn().mockResolvedValue(failed.video);

    const source = await openLocalFrameSource(film, primary.video, {
      videoPoolSize: 2,
      openVideoWorker,
    });
    const first = source.capture(1_000, 2_000);
    await primary.waitForSeek(1);
    const second = source.capture(2_000, 3_000);
    await failed.attempted;
    primary.release();
    await primary.waitForSeek(2);
    primary.release();

    const blobs = await Promise.all([first, second]);
    expect(blobs.map((blob) => (blob as MarkedBlob).origin)).toEqual(["video", "video"]);
    expect(openVideoWorker).toHaveBeenCalledTimes(1);
    expect(failed.element.remove).toHaveBeenCalledTimes(1);
    expect(rasterizerState.draws).toHaveLength(2);
    source.close();
  });
});

describe("captureLocalFrame", () => {
  test("retries a blank seek and reuses the cached canvas", async () => {
    rasterizerState.blankQueue.push(true, false);
    const video = fakeVideo();

    const first = await captureLocalFrame(video, 1_000, 3_000);

    expect(first).toBeInstanceOf(Blob);
    expect(rasterizerState.constructors).toEqual([{ width: 1_280, height: 720 }]);
    expect(rasterizerState.draws).toEqual([video.element, video.element]);
    expect(video.element.currentTime).toBeCloseTo(1.15);

    rasterizerState.blankQueue.push(false);
    await captureLocalFrame(video, 2_000, 3_000);

    expect(rasterizerState.constructors).toHaveLength(1);
    expect(rasterizerState.draws).toHaveLength(3);
    expect(video.element.currentTime).toBeCloseTo(2);
  });
});
