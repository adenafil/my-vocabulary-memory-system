import type {
  CaptureCursor,
  CaptureRecord,
  CaptureRepository,
  CaptureStatus,
  CaptureWithCuration,
  DuplicateCapture,
  ListCapturesInput,
  MediaBatchRow,
  NewCapture,
  ReplacedMedia,
  ReplaceMediaInput,
  UpdateCapture,
} from "../../src/modules/captures/capture.repository";

export class FakeCaptureRepository implements CaptureRepository {
  readonly captures = new Map<string, CaptureWithCuration>();
  readonly deletionJobs: string[] = [];
  failOnCreate = false;
  private lookupBarrier: { remaining: number; promise: Promise<void>; release: () => void } | null = null;

  pauseContentHashLookups(count: number): void {
    let release = () => {};
    const promise = new Promise<void>((resolve) => { release = resolve; });
    this.lookupBarrier = { remaining: count, promise, release };
  }

  async create(input: NewCapture): Promise<CaptureRecord> {
    if (this.failOnCreate) throw new Error("Simulated database failure.");
    const capture: CaptureRecord = {
      ...input,
      kind: input.kind ?? "image",
      textContent: input.textContent ?? null,
      mediaVersion: input.mediaVersion ?? 1,
      thumbnailByteSize: input.thumbnailByteSize ?? null,
      status: "inbox",
      uploadedAt: new Date("2026-09-19T00:00:00Z"),
      updatedAt: new Date("2026-09-19T00:00:00Z"),
    };
    this.captures.set(capture.id, withEmptyCuration(capture, input));
    return capture;
  }

  async createImageIfAbsent(input: NewCapture & { contentHash: string }): Promise<CaptureRecord | null> {
    if ([...this.captures.values()].some(capture => capture.contentHash === input.contentHash)) return null;
    return this.create(input);
  }

  async list(input: ListCapturesInput): Promise<CaptureWithCuration[]> {
    return [...this.captures.values()]
      .filter((capture) => input.status === undefined || capture.status === input.status)
      .filter((capture) => input.captureSessionId === undefined || capture.captureSessionId === input.captureSessionId)
      .filter((capture) => !input.cursor || isAfterCursor(capture, input.cursor))
      .sort(compareCapturesDescending)
      .slice(0, input.limit);
  }

  async findById(id: string): Promise<CaptureWithCuration | null> {
    const capture = this.captures.get(id);
    return capture ?? null;
  }

  async findByContentHash(contentHash: string): Promise<DuplicateCapture | null> {
    const barrier = this.lookupBarrier;
    if (barrier) {
      barrier.remaining -= 1;
      if (barrier.remaining === 0) {
        this.lookupBarrier = null;
        barrier.release();
      }
      await barrier.promise;
    }
    const found = [...this.captures.values()].find(capture => capture.contentHash === contentHash);
    if (!found) return null;
    const { id, status, mimeType, byteSize, width, height, uploadedAt } = found;
    return { id, status, mimeType, byteSize, width, height, uploadedAt };
  }

  async countByStatus(input?: { captureSessionId?: string | null }): Promise<Record<CaptureStatus, number>> {
    const counts: Record<CaptureStatus, number> = { inbox: 0, in_progress: 0, curated: 0, archived: 0 };
    for (const capture of this.captures.values()) {
      if (input?.captureSessionId === null && capture.captureSessionId !== null) continue;
      if (input?.captureSessionId && capture.captureSessionId !== input.captureSessionId) continue;
      counts[capture.status] += 1;
    }
    return counts;
  }


  async update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null> {
    const current = this.captures.get(id);
    if (!current) return null;
    const updated = {
      ...current,
      ...input,
      curatedAt: input.status === "curated" ? new Date() : input.status ? null : current.curatedAt,
      updatedAt: new Date(),
    };
    this.captures.set(id, updated);
    return updated;
  }
  async setSession(ids: string[], captureSessionId: string | null): Promise<number> {
    let count = 0;
    for (const id of ids) {
      const current = this.captures.get(id);
      if (current) { this.captures.set(id, { ...current, captureSessionId }); count += 1; }
    }
    return count;
  }
  async listMediaBatch(input: { maxMediaVersion: number; limit: number; afterId?: string }): Promise<MediaBatchRow[]> {
    return [...this.captures.values()]
      .filter(capture => capture.kind === "image")
      .filter(capture => capture.mediaVersion <= input.maxMediaVersion)
      .filter(capture => !input.afterId || capture.id > input.afterId!)
      .sort((first, second) => first.id.localeCompare(second.id))
      .slice(0, input.limit)
      .flatMap(({ id, objectKey, thumbnailObjectKey, byteSize, mediaVersion }) => objectKey === null || byteSize === null
        ? []
        : [{ id, objectKey, thumbnailObjectKey, byteSize, mediaVersion }]);
  }

  async replaceMedia(id: string, input: ReplaceMediaInput): Promise<ReplacedMedia | null> {
    const current = this.captures.get(id);
    if (!current || current.mediaVersion !== input.expectedMediaVersion) return null;
    const updated: CaptureWithCuration = {
      ...current,
      objectKey: input.objectKey,
      thumbnailObjectKey: input.thumbnailObjectKey,
      byteSize: input.byteSize,
      thumbnailByteSize: input.thumbnailByteSize,
      width: input.width,
      height: input.height,
      mediaVersion: input.mediaVersion,
      updatedAt: new Date(),
    };
    this.captures.set(id, updated);
    return {
      id,
      objectKey: input.objectKey,
      thumbnailObjectKey: input.thumbnailObjectKey,
      byteSize: input.byteSize,
      thumbnailByteSize: input.thumbnailByteSize,
      width: input.width,
      height: input.height,
      mediaVersion: input.mediaVersion,
    };
  }

  async deleteMany(ids: string[]): Promise<Array<{ jobId: string; objectKey: string }>> {    const jobs: Array<{ jobId: string; objectKey: string }> = [];
    for (const id of ids) {
      const current = this.captures.get(id);
      if (!current) continue;
      if (current.objectKey) jobs.push({ jobId: `${id}-display`, objectKey: current.objectKey });
      if (current.thumbnailObjectKey) jobs.push({ jobId: `${id}-thumbnail`, objectKey: current.thumbnailObjectKey });
      this.captures.delete(id);
    }
    return jobs;
  }
  async createDeletionJobs(objectKeys: string[]): Promise<void> { this.deletionJobs.push(...objectKeys); }
  async completeDeletionJobs(): Promise<void> {}
  async failDeletionJob(): Promise<void> {}
}

function compareCapturesDescending(first: CaptureWithCuration, second: CaptureWithCuration): number {
  const timeDifference = second.uploadedAt.getTime() - first.uploadedAt.getTime();
  return timeDifference || second.id.localeCompare(first.id);
}

function isAfterCursor(capture: CaptureWithCuration, cursor: CaptureCursor): boolean {
  return capture.uploadedAt < cursor.uploadedAt ||
    (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id < cursor.id);
}

function withEmptyCuration(capture: CaptureRecord, input: NewCapture): CaptureWithCuration {
  return {
    ...capture,
    contextText: null,
    translation: null,
    personalNote: null,
    sourceType: input.sourceType ?? null,
    sourceTitle: input.sourceTitle ?? null,
    sourceDetail: null,
    sourceUrl: input.sourceUrl ?? null,
    encounteredAt: null,
    curatedAt: null,
    captureSessionId: capture.captureSessionId ?? null,
    sessionName: null,
    batchCreatedAt: null,
    batchPosition: capture.batchPosition ?? null,
    sourceOverrides: { sourceType: input.sourceType ?? null, sourceTitle: input.sourceTitle ?? null, sourceDetail: null, sourceUrl: input.sourceUrl ?? null, encounteredAt: null },
  };
}
