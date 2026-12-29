import { ApiError } from "@/lib/api-client";
import type { VideoImport } from "@/types/api";
import * as remoteApi from "./phone-import-api";
import { retryTimeMs } from "./frame-extractor";

const CLIENT_REQUEST_ID_LENGTH = 32;
const PAGE_SIZE = 50;
const DEFAULT_PACE_MS = 0;
const UPLOAD_CONCURRENCY = 3;

export type PhoneImportApi = {
  createRemoteImport: typeof remoteApi.createRemoteImport;
  getRemoteImport: typeof remoteApi.getRemoteImport;
  startRemoteImport: typeof remoteApi.startRemoteImport;
  listRemoteCues: typeof remoteApi.listRemoteCues;
  uploadRemoteFrame: typeof remoteApi.uploadRemoteFrame;
  failRemoteCue: typeof remoteApi.failRemoteCue;
  completeRemoteImport: typeof remoteApi.completeRemoteImport;
  cancelRemoteImport: typeof remoteApi.cancelRemoteImport;
  retryRemoteImport: typeof remoteApi.retryRemoteImport;
};

export type PhoneImportPlan = {
  file: File;
  srt: Blob;
  srtFilename: string;
  sourceTitle?: string | null;
  captureSessionId?: string | null;
  offsetMs?: number;
  burnSubtitle?: boolean;
  subtitleTrackIndex?: number | null;
  subtitleLanguage?: string | null;
  deviceName?: string;
  clientRequestId?: string;
};

export type PhoneImportPhase =
  | "creating"
  | "starting"
  | "preparing"
  | "processing"
  | "retrying"
  | "completing"
  | "completed";

export type PhoneImportProgress = {
  phase: PhoneImportPhase;
  import: VideoImport | null;
  processed: number;
  total: number;
  failed: number;
  message: string;
};

export type RunPhoneImportOptions = {
  plan: PhoneImportPlan;
  captureFrame: (timeMs: number, endMs: number) => Promise<Blob>;
  api?: PhoneImportApi;
  onProgress?: (progress: PhoneImportProgress) => void;
  signal?: AbortSignal;
  paceMs?: number;
  existingImportId?: string | null;
  retryFailed?: boolean;
};

/**
 * Drives the same remote protocol the Termux client uses. Frames are captured
 * locally and uploaded through a small pipeline; the film never leaves the phone.
 */
export async function runPhoneImport(options: RunPhoneImportOptions): Promise<VideoImport> {
  const api = options.api ?? remoteApi;
  const retryFailed = options.retryFailed ?? true;
  let current: VideoImport;

  if (options.existingImportId) {
    const fetched = options.signal
      ? await api.getRemoteImport(options.existingImportId, options.signal)
      : await api.getRemoteImport(options.existingImportId);
    current = fetched.import;

    if (current.status === "canceled") {
      throw new Error("This import was canceled. Start a new import instead.");
    }
    if (current.status === "completed" && current.failedCues === 0) {
      report(options, "completed", current, current.processedCues, current.totalCues, current.failedCues);
      return current;
    }
    if (current.status === "failed" && current.failedCues === 0) {
      throw new Error("This import failed before any cue ran. Start a new import instead.");
    }
    if ((current.status === "failed" || (current.status === "completed" && current.failedCues > 0))
      && retryFailed && current.failedCues > 0) {
      report(options, "retrying", current, current.processedCues, current.totalCues, current.failedCues);
      const retried = options.signal
        ? await api.retryRemoteImport(current.id, options.signal)
        : await api.retryRemoteImport(current.id);
      current = retried.import;
    }
  } else {
    report(options, "creating", null, 0, 0, 0);
    const deviceName = deviceNameFor(options.plan);
    const clientRequestId = options.plan.clientRequestId
      ?? await clientRequestIdFor(options.plan.file, deviceName);
    const created = await withRetry(
      () => {
        const input = {
          clientRequestId,
          filename: options.plan.file.name,
          sourceSizeBytes: options.plan.file.size,
          deviceName,
          sourceTitle: options.plan.sourceTitle ?? null,
          captureSessionId: options.plan.captureSessionId ?? null,
          offsetMs: options.plan.offsetMs ?? 0,
          burnSubtitle: options.plan.burnSubtitle ?? true,
          subtitleTrackIndex: options.plan.subtitleTrackIndex ?? null,
          subtitleLanguage: options.plan.subtitleLanguage ?? null,
          srt: options.plan.srt,
          srtFilename: options.plan.srtFilename,
        };
        return options.signal
          ? api.createRemoteImport(input, options.signal)
          : api.createRemoteImport(input);
      },
      3,
      options.signal,
    );
    current = created.import;
    // Report the created record even when it is already completed or canceled:
    // the dialog uses this event to save the resume state and release the
    // pending idempotency key.
    report(options, "starting", current, current.processedCues, current.totalCues, current.failedCues);
  }

  if (current.status === "queued" || current.status === "preparing") {
    report(options, "starting", current, current.processedCues, current.totalCues, current.failedCues);
    const started = await withRetry(
      () => options.signal
        ? api.startRemoteImport(current.id, options.signal)
        : api.startRemoteImport(current.id),
      3,
      options.signal,
    );
    current = started.import;
  }
  if (current.status !== "processing" && current.status !== "completed") {
    throw new Error(`This import is ${current.status}; it cannot be processed.`);
  }

  let processed = current.processedCues;
  let failed = current.failedCues;
  report(options, "preparing", current, processed, current.totalCues, failed);
  // Move forward through the fixed cue positions. Re-listing from -1 after a
  // failed status report would otherwise keep returning the same stuck cue and
  // could hide later pending cues behind a full page of retries.
  let afterPosition = -1;
  const attemptedCueIds = new Set<string>();

  while (true) {
    throwIfAborted(options.signal);
    const query = {
      status: "pending" as const,
      afterPosition,
      limit: PAGE_SIZE,
    };
    const page = options.signal
      ? await api.listRemoteCues(current.id, query, options.signal)
      : await api.listRemoteCues(current.id, query);
    if (page.cues.length === 0) break;
    afterPosition = Math.max(afterPosition, page.cues[page.cues.length - 1]?.position ?? afterPosition);
    const cues = page.cues.filter((cue) => !attemptedCueIds.has(cue.id));
    if (cues.length === 0) break;

    const counters = { processed, failed };
    await processCuePage(
      options,
      api,
      current,
      cues,
      attemptedCueIds,
      counters,
    );
    processed = counters.processed;
    failed = counters.failed;

    const latest = options.signal
      ? await api.getRemoteImport(current.id, options.signal)
      : await api.getRemoteImport(current.id);
    current = latest.import;
    if (current.status === "canceled") {
      throw new Error("This import was canceled. Start a new import instead.");
    }
    if (current.status === "failed") {
      throw new Error(current.errorMessage ?? "This import failed on the server.");
    }
    processed = current.processedCues;
    failed = current.failedCues;
    report(options, "processing", current, processed, current.totalCues, failed);
  }

  report(options, "completing", current, processed, current.totalCues, failed);
  const completed = options.signal
    ? await api.completeRemoteImport(current.id, options.signal)
    : await api.completeRemoteImport(current.id);
  current = completed.import;
  if (current.status === "processing") {
    throw new Error(
      "Some cues are still pending on the server. Reopen this dialog to continue the import.",
    );
  }
  if (current.status === "canceled") {
    throw new Error("This import was canceled. Start a new import instead.");
  }
  if (current.status === "failed") {
    throw new Error(current.errorMessage ?? "This import failed on the server.");
  }
  report(options, "completed", current, current.processedCues, current.totalCues, current.failedCues);
  return current;
}

async function processCuePage(
  options: RunPhoneImportOptions,
  api: PhoneImportApi,
  current: VideoImport,
  cues: readonly {
    id: string;
    sampleTimeMs: number;
    endMs: number;
  }[],
  attemptedCueIds: Set<string>,
  counters: { processed: number; failed: number },
): Promise<void> {
  const paceMs = options.paceMs ?? DEFAULT_PACE_MS;
  // At most three cues are between capture and upload, so capture overlaps
  // slow uploads without buffering a whole page of frames.
  const slots = new PipelineSlots(UPLOAD_CONCURRENCY);
  let pipelineError: unknown = null;
  const uploadPromises: Promise<void>[] = [];

  const reportProgress = () => {
    report(
      options,
      "processing",
      current,
      counters.processed,
      Math.max(current.totalCues, counters.processed + counters.failed),
      counters.failed,
    );
  };

  const uploadCue = async (cue: { id: string }, frame: Blob) => {
    try {
      const uploaded = await withRetry(
        () => options.signal
          ? api.uploadRemoteFrame(current.id, cue.id, frame, options.signal)
          : api.uploadRemoteFrame(current.id, cue.id, frame),
        3,
        options.signal,
      );
      counters.processed = Math.max(counters.processed, uploaded.import.processedCues);
      counters.failed = Math.max(counters.failed, uploaded.import.failedCues);
    } catch (error) {
      throwIfAborted(options.signal);
      if (isAbortError(error)) throw error;
      counters.failed += 1;
      counters.processed += 1;
      const failure = options.signal
        ? api.failRemoteCue(current.id, cue.id, errorMessage(error), options.signal)
        : api.failRemoteCue(current.id, cue.id, errorMessage(error));
      await failure.catch(() => undefined);
      throwIfAborted(options.signal);
    }
    throwIfAborted(options.signal);
    reportProgress();
  };

  try {
    for (const cue of cues) {
      throwIfAborted(options.signal);
      if (pipelineError !== null) break;
      attemptedCueIds.add(cue.id);
      await slots.acquire(options.signal);
      if (pipelineError !== null) {
        slots.release();
        break;
      }
      try {
        throwIfAborted(options.signal);
      } catch (error) {
        slots.release();
        throw error;
      }

      let frame: Blob;
      try {
        frame = await captureWithRetry(options.captureFrame, cue.sampleTimeMs, cue.endMs);
        throwIfAborted(options.signal);
      } catch (error) {
        slots.release();
        if (isAbortError(error)) throw error;
        throwIfAborted(options.signal);
        counters.failed += 1;
        counters.processed += 1;
        const failure = options.signal
          ? api.failRemoteCue(current.id, cue.id, errorMessage(error), options.signal)
          : api.failRemoteCue(current.id, cue.id, errorMessage(error));
        await failure.catch(() => undefined);
        throwIfAborted(options.signal);
        reportProgress();
        if (paceMs > 0) await sleep(paceMs, options.signal);
        continue;
      }

      const uploadTask = uploadCue(cue, frame)
        .catch((error: unknown) => {
          if (pipelineError === null) pipelineError = error;
        })
        .finally(() => {
          slots.release();
        });
      uploadPromises.push(uploadTask);
      if (paceMs > 0) await sleep(paceMs, options.signal);
    }
  } catch (error) {
    if (pipelineError === null) pipelineError = error;
  } finally {
    await Promise.allSettled(uploadPromises);
  }

  if (pipelineError !== null) throw pipelineError;
  throwIfAborted(options.signal);
}

class PipelineSlots {
  private available: number;
  private readonly waiters: Array<{
    resolve: () => void;
    signal?: AbortSignal;
    onAbort?: () => void;
  }> = [];

  constructor(capacity: number) {
    this.available = capacity;
  }

  acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.available > 0) {
      this.available -= 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const waiter: (typeof this.waiters)[number] = { resolve, ...(signal ? { signal } : {}) };
      if (signal) {
        const onAbort = () => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0) this.waiters.splice(index, 1);
          reject(abortError());
        };
        waiter.onAbort = onAbort;
        signal.addEventListener("abort", onAbort, { once: true });
      }
      this.waiters.push(waiter);
    });
  }

  release(): void {
    const waiter = this.waiters.shift();
    if (!waiter) {
      this.available += 1;
      return;
    }
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener("abort", waiter.onAbort);
    }
    waiter.resolve();
  }
}

export async function clientRequestIdFor(file: File, deviceName: string): Promise<string> {
  const input = `${file.name}\0${file.size}\0${file.lastModified}\0${deviceName}`;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, CLIENT_REQUEST_ID_LENGTH);
  } catch {
    return randomRequestId();
  }
}

/**
 * A new import of the same film needs a new idempotency key. Without the
 * nonce, a completed or canceled import would be returned forever and the
 * user could never import that film again.
 */
export async function newClientRequestIdFor(file: File, deviceName: string): Promise<string> {
  let nonce: string;
  try {
    nonce = crypto.randomUUID();
  } catch {
    nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
  return clientRequestIdFor(file, `${deviceName}\0${nonce}`);
}

function randomRequestId(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "").slice(0, CLIENT_REQUEST_ID_LENGTH);
  } catch {
    const fallback = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
    return fallback.padEnd(CLIENT_REQUEST_ID_LENGTH, "0").slice(0, CLIENT_REQUEST_ID_LENGTH);
  }
}

export function defaultDeviceName(): string {
  if (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent)) {
    return "Android PWA";
  }
  return "Browser PWA";
}

function deviceNameFor(plan: PhoneImportPlan): string {
  return plan.deviceName?.trim() || defaultDeviceName();
}

function report(
  options: RunPhoneImportOptions,
  phase: PhoneImportPhase,
  record: VideoImport | null,
  processed: number,
  total: number,
  failed: number,
  message = "",
): void {
  options.onProgress?.({
    phase,
    import: record,
    processed,
    total,
    failed,
    message,
  });
}

async function captureWithRetry(
  captureFrame: (timeMs: number, endMs: number) => Promise<Blob>,
  sampleTimeMs: number,
  endMs: number,
): Promise<Blob> {
  try {
    return await captureFrame(sampleTimeMs, endMs);
  } catch (error) {
    const retryAt = retryTimeMs(sampleTimeMs, endMs);
    if (retryAt === null) throw error;
    return await captureFrame(retryAt, endMs);
  }
}

async function withRetry<T>(
  action: () => Promise<T>,
  attempts: number,
  signal?: AbortSignal,
): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      if (isAbortError(error) || !isRetryable(error) || attempt === attempts) throw error;
      await sleep(attempt * 1_000, signal);
    }
  }
  throw lastError;
}

function isRetryable(error: unknown): boolean {
  return error instanceof ApiError ? error.status >= 500 : true;
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2_000) || "Frame extraction failed.";
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function abortError(): DOMException {
  return new DOMException("The import was canceled.", "AbortError");
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
