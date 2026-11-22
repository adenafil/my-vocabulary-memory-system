import { captureFrameObjectKey } from "../../infrastructure/storage/storage-keys";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type {
  CaptureRepository,
  ClaimedFrameRequest,
  FrameRequest,
} from "../captures/capture.repository";
import { deleteMediaObjectOrQueue } from "../captures/media-deletion";
import {
  extractFramePng,
  probeVideo,
  type VideoProbe,
} from "./video-frame-extractor";
import { renderVideoFrame, frameMaximumDimension } from "./video-frame-renderer";
import { sampleTimeMs } from "./video-subtitle";
import {
  parseYouTubeUrl,
  type ParsedYouTubeUrl,
} from "./youtube-url";
import {
  YouTubeError,
  type YouTubeFrameDownload,
  type YouTubeSource,
} from "./youtube-client";

const SECTION_PRE_ROLL_MS = 8_000;
const SECTION_POST_ROLL_MS = 8_000;
const MAX_SECTION_SPAN_MS = 10 * 60_000;
const MAX_SECTION_FRAMES = 25;
const MAX_FRAME_REQUESTS_PER_RUN = 500;
/**
 * A claimed row is only treated as interrupted after this lease expires. This
 * keeps an overlapping manual run from re-queueing work a live worker is still
 * downloading. The attempt id and per-attempt object key remain the final
 * safety net if a genuinely stuck worker wakes up later.
 */
const MIN_FRAME_LEASE_MS = 60 * 60_000;
const FRAME_LEASE_MARGIN_MS = 10 * 60_000;
/**
 * Long groups can render for hours (up to 500 frames) or spend tens of
 * minutes downloading. Refresh the claim timestamp periodically so an
 * overlapping run does not treat live work as abandoned.
 */
const FRAME_LEASE_RENEW_MS = 5 * 60_000;
const FRAME_CAPTURE_CHANGED =
  "FRAME_CAPTURE_CHANGED: The capture changed while its frame was being generated. Generate the frame again.";
const FRAME_STORE_FAILED =
  "FRAME_STORE_FAILED: The generated frame could not be attached to the capture.";
const FRAME_STORE_UNVERIFIED =
  "FRAME_STORE_UNVERIFIED: The frame was stored but its capture could not be checked. Clean up the stored object manually.";

export type VideoFrameWorkerDependencies = {
  repository: Pick<
    CaptureRepository,
    | "resetInterruptedFrameRequests"
    | "listFrameRequests"
    | "claimFrameRequests"
    | "renewFrameRequests"
    | "releaseFrameRequests"
    | "completeFrame"
    | "failFrame"
    | "createDeletionJobs"
  > & {
    /**
     * Used after a failed completion to tell whether the update committed
     * before the error. The full repository method satisfies this shape.
     */
    findById(id: string): Promise<{ kind: string; objectKey: string | null } | null>;
  };
  storage: Pick<ObjectStorage, "put" | "delete">;
  youtube: Pick<YouTubeSource, "downloadVideo">;
  probe?: typeof probeVideo;
  extractFrame?: typeof extractFramePng;
  renderFrame?: typeof renderVideoFrame;
};

export type VideoFrameWorkerOptions = {
  /** Maximum number of source videos to process in this run. */
  limit: number;
  maxRuntimeMs?: number;
  now?: () => number;
  onProgress?: (event: VideoFrameProgress) => void;
  onLog?: (message: string) => void;
};

export type VideoFrameProgress = {
  captureId: string;
  completed: boolean;
  videoId: string;
};

export type VideoFrameWorkerReport = {
  processedVideos: number;
  processedFrames: number;
  completedFrames: number;
  failedFrames: number;
  stoppedByRuntime: boolean;
};

type RenderedFrame = {
  objectKey: string;
  byteSize: number;
  width: number;
  height: number;
  sampleMs: number;
};

type FrameAttempt =
  | { status: "rendered"; frame: RenderedFrame }
  | { status: "failed"; message: string };

type RenderBatch = {
  attempts: Map<string, FrameAttempt>;
  /** Requests left untouched because the runtime deadline passed. */
  skipped: ClaimedFrameRequest[];
};

type FrameGroup = {
  videoId: string;
  /** Highest quality requested by the group; null means the server cap. */
  videoHeight: number | null;
  requests: FrameRequest[];
};

/**
 * Turns queued timestamp-only captures into images. It downloads one source
 * video per group, extracts each requested timestamp, burns the saved cue text,
 * and flips the capture from `moment` to `image` only after the object is
 * stored.
 */
export class VideoFrameWorker {
  private readonly now: () => number;
  private readonly probe: typeof probeVideo;
  private readonly extractFrame: typeof extractFramePng;
  private readonly renderFrame: typeof renderVideoFrame;

  constructor(
    private readonly dependencies: VideoFrameWorkerDependencies,
    private readonly options: VideoFrameWorkerOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.probe = dependencies.probe ?? probeVideo;
    this.extractFrame = dependencies.extractFrame ?? extractFramePng;
    this.renderFrame = dependencies.renderFrame ?? renderVideoFrame;
  }

  async run(): Promise<VideoFrameWorkerReport> {
    const startedAt = this.now();
    const deadline = this.options.maxRuntimeMs === undefined
      ? null
      : startedAt + this.options.maxRuntimeMs;
    const leaseMs = Math.max(
      MIN_FRAME_LEASE_MS,
      (this.options.maxRuntimeMs ?? 0) + FRAME_LEASE_MARGIN_MS,
    );
    const repaired = await this.dependencies.repository.resetInterruptedFrameRequests(
      new Date(startedAt - leaseMs),
    );
    if (repaired > 0) {
      this.log(`Recovered ${repaired} interrupted frame request${repaired === 1 ? "" : "s"}.`);
    }

    const requests = await this.dependencies.repository.listFrameRequests(
      Math.min(MAX_FRAME_REQUESTS_PER_RUN, Math.max(100, this.options.limit * 100)),
    );
    const groups = await this.groupRequests(requests);

    let processedVideos = 0;
    let processedFrames = 0;
    let completedFrames = 0;
    let failedFrames = 0;
    let stoppedByRuntime = false;

    for (const group of groups.values()) {
      if (processedVideos >= this.options.limit) break;
      if (deadline !== null && this.now() >= deadline) {
        stoppedByRuntime = true;
        break;
      }

      const claimed = await this.dependencies.repository.claimFrameRequests(
        group.requests.map((request) => request.id),
      );
      if (claimed.length === 0) continue;

      processedVideos += 1;
      this.log(`Generating ${claimed.length} frame${claimed.length === 1 ? "" : "s"} from ${group.videoId}.`);
      const outcome = await this.processGroup(group.videoId, group.videoHeight, claimed, deadline);
      processedFrames += outcome.processed;
      completedFrames += outcome.completed;
      failedFrames += outcome.failed;
      if (outcome.stopped) {
        stoppedByRuntime = true;
        break;
      }
    }

    return {
      processedVideos,
      processedFrames,
      completedFrames,
      failedFrames,
      stoppedByRuntime,
    };
  }

  /**
   * Invalid source URLs are failed immediately instead of sitting in the queue
   * forever. Valid requests are grouped by video so one download serves all of
   * them.
   */
  private async groupRequests(requests: FrameRequest[]): Promise<Map<string, FrameGroup>> {
    const groups = new Map<string, FrameGroup>();
    const invalid: FrameRequest[] = [];

    for (const request of requests) {
      const parsed = this.parseSource(request.sourceUrl);
      if (!parsed) {
        invalid.push(request);
        continue;
      }
      const group = groups.get(parsed.videoId);
      if (!group) {
        groups.set(parsed.videoId, {
          videoId: parsed.videoId,
          videoHeight: request.videoHeight,
          requests: [request],
        });
        continue;
      }
      group.requests.push(request);
      // A null height means "use the server cap", so it wins over any number.
      group.videoHeight = group.videoHeight === null || request.videoHeight === null
        ? null
        : Math.max(group.videoHeight, request.videoHeight);
    }

    if (invalid.length > 0) {
      const claimed = await this.dependencies.repository.claimFrameRequests(
        invalid.map((request) => request.id),
      );
      for (const request of claimed) {
        await this.dependencies.repository.failFrame(
          request.id,
          request.frameAttemptId,
          "FRAME_SOURCE_INVALID: The capture does not have a usable YouTube source URL.",
        );
      }
    }
    return groups;
  }

  private parseSource(sourceUrl: string | null): ParsedYouTubeUrl | null {
    if (!sourceUrl?.trim()) return null;
    try {
      return parseYouTubeUrl(sourceUrl);
    } catch {
      return null;
    }
  }

  private async processGroup(
    videoId: string,
    videoHeight: number | null,
    requests: ClaimedFrameRequest[],
    deadline: number | null,
  ): Promise<{ processed: number; completed: number; failed: number; stopped: boolean }> {
    const range = this.sectionRange(requests);
    let source: YouTubeFrameDownload | null = null;
    // Every object written to storage stays here until `completeFrame` attaches
    // it to a capture. Anything left at the end is deleted so a failed or
    // aborted completion cannot leave an orphan in the capture bucket.
    const pendingFrames = new Map<string, string>();

    try {
      if (range) {
        try {
          source = await this.downloadSection(videoId, range, videoHeight);
        } catch (error) {
          this.log(`Section download failed for ${videoId}; falling back to the full video: ${describeError(error)}`);
          await source?.cleanup().catch(() => {});
          source = null;
        }
      }
      if (!source) {
        source = await this.dependencies.youtube.downloadVideo({ videoId, maxHeight: videoHeight });
      }
      await this.renewClaims(requests);

      const firstBatch = await this.renderAll(source, requests, deadline, requests);
      const attempts = firstBatch.attempts;
      this.rememberRenderedFrames(attempts, pendingFrames);
      // A request skipped at the deadline keeps its processing claim until it
      // is released below, so no other run can race this one for it.
      const skipped = new Map(firstBatch.skipped.map((request) => [request.id, request]));
      const failedRequests = requests.filter((request) =>
        !skipped.has(request.id) && attempts.get(request.id)?.status !== "rendered"
      );

      // A section can miss a timestamp when the video ends early or the cut is
      // not frame-accurate. One full download per group is cheaper than one
      // download per failed frame. Do not download again once the deadline has
      // passed; the unprocessed requests go back to the queue instead.
      if (range && failedRequests.length > 0 && skipped.size === 0) {
        this.log(`Retrying ${failedRequests.length} frame${failedRequests.length === 1 ? "" : "s"} from the full video.`);
        await source.cleanup().catch(() => {});
        source = await this.dependencies.youtube.downloadVideo({ videoId, maxHeight: videoHeight });
        await this.renewClaims(requests);
        const retried = await this.renderAll(source, failedRequests, deadline, requests);
        for (const [id, attempt] of retried.attempts) attempts.set(id, attempt);
        for (const request of retried.skipped) skipped.set(request.id, request);
        this.rememberRenderedFrames(retried.attempts, pendingFrames);
      }

      let completed = 0;
      let failed = 0;
      let lastRenewedAt = this.now();
      for (const request of requests) {
        if (skipped.has(request.id)) continue;
        if (this.now() - lastRenewedAt >= FRAME_LEASE_RENEW_MS) {
          await this.renewClaims(requests);
          lastRenewedAt = this.now();
        }
        const attempt = attempts.get(request.id);
        if (!attempt || attempt.status === "failed") {
          const message = attempt?.status === "failed"
            ? attempt.message
            : "FRAME_RENDER_FAILED: The frame could not be rendered.";
          await this.dependencies.repository.failFrame(request.id, request.frameAttemptId, message);
          failed += 1;
          this.options.onProgress?.({ captureId: request.id, completed: false, videoId });
          continue;
        }

        const frame = attempt.frame;
        let stored = false;
        let failureMessage = FRAME_CAPTURE_CHANGED;
        let keepStoredObject = false;
        try {
          stored = await this.dependencies.repository.completeFrame(request.id, {
            frameAttemptId: request.frameAttemptId,
            sourceUrl: request.sourceUrl,
            contextText: request.contextText,
            subtitleStartMs: request.subtitleStartMs,
            subtitleEndMs: request.subtitleEndMs,
            objectKey: frame.objectKey,
            originalFilename: `${videoId}-${Math.round(frame.sampleMs / 1_000)}s.webp`,
            byteSize: frame.byteSize,
            width: frame.width,
            height: frame.height,
          });
        } catch (error) {
          failureMessage = `${FRAME_STORE_FAILED} ${describeError(error)}`;
          // The update may have committed before the connection failed. Check
          // the row before deleting the object so a completed image is not
          // broken. If the check also fails, leave the object alone: a leak is
          // safer than deleting an image a committed update points at.
          const attachment = await this.frameAttachment(request.id, frame.objectKey);
          if (attachment === "attached") {
            stored = true;
          } else if (attachment === "unknown") {
            keepStoredObject = true;
            failureMessage = `${FRAME_STORE_UNVERIFIED} ${describeError(error)}`;
          }
        }

        if (!stored) {
          pendingFrames.delete(request.id);
          if (!keepStoredObject) await this.deleteObjectQuietly(frame.objectKey);
          await this.dependencies.repository.failFrame(
            request.id,
            request.frameAttemptId,
            failureMessage,
          );
          failed += 1;
          this.options.onProgress?.({ captureId: request.id, completed: false, videoId });
          continue;
        }
        pendingFrames.delete(request.id);
        completed += 1;
        this.options.onProgress?.({ captureId: request.id, completed: true, videoId });
      }

      if (skipped.size > 0) {
        try {
          const released = await this.dependencies.repository.releaseFrameRequests(
            [...skipped.keys()],
            skipped.values().next().value!.frameAttemptId,
          );
          this.log(`Stopped at the runtime limit; returned ${released} frame request${released === 1 ? "" : "s"} to the queue.`);
        } catch (error) {
          // The lease reset at the start of the next run is the fallback if
          // this write fails, so the requests stay recoverable.
          this.log(`Could not return unprocessed frame requests to the queue: ${describeError(error)}`);
        }
      }

      return {
        processed: requests.length - skipped.size,
        completed,
        failed,
        stopped: skipped.size > 0,
      };
    } catch (error) {
      const message = describeError(error);
      this.log(`Frame generation for ${videoId} failed: ${message}`);
      for (const request of requests) {
        // failFrame only updates rows still owned by this attempt, so a capture
        // reclaimed or deleted mid-run is left alone.
        await this.dependencies.repository.failFrame(
          request.id,
          request.frameAttemptId,
          message,
        );
        this.options.onProgress?.({ captureId: request.id, completed: false, videoId });
      }
      return { processed: requests.length, completed: 0, failed: requests.length, stopped: false };
    } finally {
      for (const objectKey of pendingFrames.values()) {
        await this.deleteObjectQuietly(objectKey);
      }
      await source?.cleanup().catch(() => {});
    }
  }

  private rememberRenderedFrames(
    attempts: Map<string, FrameAttempt>,
    pendingFrames: Map<string, string>,
  ): void {
    for (const [id, attempt] of attempts) {
      if (attempt.status === "rendered") pendingFrames.set(id, attempt.frame.objectKey);
    }
  }

  private async frameAttachment(
    id: string,
    objectKey: string,
  ): Promise<"attached" | "detached" | "unknown"> {
    try {
      const capture = await this.dependencies.repository.findById(id);
      if (!capture) return "detached";
      return capture.kind === "image" && capture.objectKey === objectKey
        ? "attached"
        : "detached";
    } catch (error) {
      this.log(`Could not verify whether ${objectKey} is attached to ${id}: ${describeError(error)}`);
      return "unknown";
    }
  }

  private async downloadSection(
    videoId: string,
    range: { startMs: number; endMs: number },
    videoHeight: number | null,
  ): Promise<YouTubeFrameDownload> {
    const source = await this.dependencies.youtube.downloadVideo({
      videoId,
      startMs: range.startMs,
      endMs: range.endMs,
      maxHeight: videoHeight,
    });
    try {
      const probe = await this.probe(source.path);
      this.assertSectionCovers(probe, range);
      return source;
    } catch (error) {
      await source.cleanup().catch(() => {});
      throw error;
    }
  }

  private assertSectionCovers(
    probe: VideoProbe,
    range: { startMs: number; endMs: number },
  ): void {
    const expectedMs = range.endMs - range.startMs;
    // Allow encoder padding, but a file that is dramatically shorter than the
    // requested section usually means yt-dlp ignored the range.
    if (probe.durationMs + 5_000 < Math.min(expectedMs, 30_000)) {
      throw new Error("FRAME_SECTION_INCOMPLETE: The downloaded section is shorter than requested.");
    }
  }

  private sectionRange(requests: FrameRequest[]): { startMs: number; endMs: number } | null {
    if (requests.length > MAX_SECTION_FRAMES) return null;
    const ranges = requests
      .map((request) => {
        if (
          request.subtitleStartMs === null
          || request.subtitleEndMs === null
          || request.subtitleEndMs <= request.subtitleStartMs
        ) {
          return null;
        }
        return { startMs: request.subtitleStartMs, endMs: request.subtitleEndMs };
      })
      .filter((range): range is { startMs: number; endMs: number } => range !== null);
    if (ranges.length !== requests.length) return null;

    const minStart = Math.min(...ranges.map((range) => range.startMs));
    const maxEnd = Math.max(...ranges.map((range) => range.endMs));
    if (maxEnd - minStart > MAX_SECTION_SPAN_MS) return null;

    const startMs = Math.max(0, minStart - SECTION_PRE_ROLL_MS);
    const endMs = maxEnd + SECTION_POST_ROLL_MS;
    if (endMs <= startMs) return null;
    return { startMs, endMs };
  }

  private async renderAll(
    source: YouTubeFrameDownload,
    requests: ClaimedFrameRequest[],
    deadline: number | null,
    /** The full group, so rows waiting for a section retry keep their lease too. */
    leaseRequests: ClaimedFrameRequest[] = requests,
  ): Promise<RenderBatch> {
    const attempts = new Map<string, FrameAttempt>();
    let probe: VideoProbe | null = null;
    try {
      probe = await this.probe(source.path);
    } catch (error) {
      const message = describeError(error);
      for (const request of requests) {
        attempts.set(request.id, { status: "failed", message });
      }
      return { attempts, skipped: [] };
    }

    let lastRenewedAt = this.now();
    for (let index = 0; index < requests.length; index += 1) {
      if (deadline !== null && this.now() >= deadline) {
        return { attempts, skipped: requests.slice(index) };
      }
      const request = requests[index]!;
      try {
        attempts.set(request.id, {
          status: "rendered",
          frame: await this.renderOne(source, probe, request),
        });
      } catch (error) {
        attempts.set(request.id, { status: "failed", message: describeError(error) });
      }
      if (this.now() - lastRenewedAt >= FRAME_LEASE_RENEW_MS) {
        await this.renewClaims(leaseRequests);
        lastRenewedAt = this.now();
      }
    }
    return { attempts, skipped: [] };
  }

  /**
   * Best effort: the original claim timestamp stays valid if this write fails,
   * so a transient database error must not turn a render batch into a failure.
   */
  private async renewClaims(requests: ClaimedFrameRequest[]): Promise<void> {
    if (requests.length === 0) return;
    try {
      const renewed = await this.dependencies.repository.renewFrameRequests(
        requests.map((request) => request.id),
        requests[0]!.frameAttemptId,
      );
      if (renewed < requests.length) {
        this.log(`Renewed ${renewed} of ${requests.length} frame lease${requests.length === 1 ? "" : "s"}; the rest are no longer owned by this run.`);
      }
    } catch (error) {
      this.log(`Could not renew frame leases: ${describeError(error)}`);
    }
  }

  private async renderOne(
    source: YouTubeFrameDownload,
    probe: VideoProbe,
    request: ClaimedFrameRequest,
  ): Promise<RenderedFrame> {
    if (
      request.subtitleStartMs === null
      || request.subtitleEndMs === null
      || request.subtitleStartMs < 0
      || request.subtitleEndMs <= request.subtitleStartMs
    ) {
      throw new Error("FRAME_TIMING_MISSING: This moment has no usable subtitle timing.");
    }

    const sampleMs = sampleTimeMs(request.subtitleStartMs, request.subtitleEndMs);
    const localMs = sampleMs - source.offsetMs;
    if (localMs < 0 || localMs >= probe.durationMs) {
      throw new Error("FRAME_TIMESTAMP_OUT_OF_RANGE: The timestamp is outside the downloaded video.");
    }

    const png = await this.extractFrameWithRetry(
      source.path,
      localMs,
      request.subtitleEndMs - source.offsetMs,
    );
    const rendered = await this.renderFrame(png, {
      subtitleText: request.contextText,
      maximumDimension: frameMaximumDimension(request.videoHeight),
    });
    const objectKey = captureFrameObjectKey(request.id, request.frameAttemptId);
    await this.dependencies.storage.put(objectKey, rendered.bytes, {
      contentType: rendered.mimeType,
    });
    return {
      objectKey,
      byteSize: rendered.bytes.byteLength,
      width: rendered.width,
      height: rendered.height,
      sampleMs,
    };
  }

  private async extractFrameWithRetry(
    path: string,
    sampleMs: number,
    cueEndMs: number,
  ): Promise<Uint8Array> {
    try {
      return await this.extractFrame(path, sampleMs);
    } catch (error) {
      const retryMs = Math.min(cueEndMs - 50, sampleMs + 150);
      if (retryMs <= sampleMs) throw error;
      return this.extractFrame(path, retryMs);
    }
  }

  private async deleteObjectQuietly(objectKey: string): Promise<void> {
    try {
      const deleted = await deleteMediaObjectOrQueue(objectKey, {
        storage: this.dependencies.storage,
        deletionJobs: this.dependencies.repository,
      });
      if (!deleted) this.log(`Could not delete ${objectKey}; queued it for media cleanup.`);
    } catch (error) {
      this.log(`Could not delete or queue ${objectKey}: ${describeError(error)}`);
    }
  }

  private log(message: string): void {
    this.options.onLog?.(message);
  }
}

function describeError(error: unknown): string {
  if (error instanceof YouTubeError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return error.message.slice(0, 4_000);
  return String(error).slice(0, 4_000);
}
