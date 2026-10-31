import type {
  ClaimedVideoCue,
  CreateVideoImportInput,
  NewVideoCue,
  RecordVideoCaptureInput,
  RecordVideoCueResult,
  VideoCueRecord,
  VideoImportRecord,
  VideoImportRepository,
  VideoImportView,
} from "../../src/modules/video-imports/video-import.repository";

function recordView(overrides: Partial<VideoImportView> = {}): VideoImportView {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    captureSessionId: null,
    uploadBatchId: null,
    sourceFilename: "film.mkv",
    sourceSizeBytes: 1_000,
    sourceTitle: null,
    subtitleSource: "embedded",
    subtitleTrackIndex: 2,
    subtitleLanguage: "eng",
    subtitleFilename: null,
    status: "queued",
    totalCues: 0,
    processedCues: 0,
    failedCues: 0,
    skippedCues: 0,
    offsetMs: 0,
    burnSubtitle: true,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    sourceDeletedAt: null,
    runRequestedAt: null,
    sessionName: null,
    ...overrides,
  };
}

function cueRecord(cue: NewVideoCue, importId: string): VideoCueRecord {
  const now = new Date();
  return {
    id: cue.id,
    videoImportId: importId,
    position: cue.position,
    startMs: cue.startMs,
    endMs: cue.endMs,
    text: cue.text,
    status: "pending",
    attempts: 0,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

/**
 * In-memory stand-in for the HTTP tests. Only the operations used by the
 * service are implemented; the worker has its own integration test.
 */
export class FakeVideoImportRepository implements VideoImportRepository {
  readonly imports = new Map<string, VideoImportView>();
  readonly cues = new Map<string, NewVideoCue[]>();
  readonly captureIds = new Map<string, string[]>();

  seed(overrides: Partial<VideoImportView> = {}): VideoImportView {
    const record = recordView(overrides);
    this.imports.set(record.id, record);
    return record;
  }

  async create(input: CreateVideoImportInput): Promise<VideoImportView> {
    const record = recordView({
      id: input.id,
      captureSessionId: input.captureSessionId,
      uploadBatchId: input.cues && input.cues.length > 0 ? crypto.randomUUID() : null,
      sourceFilename: input.sourceFilename,
      sourceSizeBytes: input.sourceSizeBytes,
      sourceTitle: input.sourceTitle,
      subtitleSource: input.subtitleSource,
      subtitleTrackIndex: input.subtitleTrackIndex,
      subtitleLanguage: input.subtitleLanguage,
      subtitleFilename: input.subtitleFilename,
      offsetMs: input.offsetMs,
      burnSubtitle: input.burnSubtitle,
      totalCues: input.cues?.length ?? 0,
    });
    this.imports.set(record.id, record);
    if (input.cues) this.cues.set(record.id, input.cues);
    return record;
  }

  async findById(id: string): Promise<VideoImportView | null> {
    return this.imports.get(id) ?? null;
  }

  async listActive(input?: { captureSessionId?: string }): Promise<VideoImportView[]> {
    return [...this.imports.values()].filter((record) =>
      ["queued", "preparing", "processing"].includes(record.status) &&
      (!input?.captureSessionId || record.captureSessionId === input.captureSessionId),
    );
  }

  async listRecent(input?: { captureSessionId?: string; hours?: number }): Promise<VideoImportView[]> {
    return [...this.imports.values()].filter(
      (record) => !input?.captureSessionId || record.captureSessionId === input.captureSessionId,
    );
  }

  async listCaptureIds(id: string): Promise<string[]> {
    return this.captureIds.get(id) ?? [];
  }

  async listStaleSources(olderThan: Date): Promise<VideoImportRecord[]> {
    return [...this.imports.values()].filter((record) =>
      ["completed", "failed", "canceled"].includes(record.status) &&
      record.failedCues > 0 &&
      record.sourceDeletedAt === null &&
      record.updatedAt < olderThan,
    );
  }

  async cancel(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || !["queued", "preparing", "processing"].includes(record.status)) return record ?? null;
    const updated = { ...record, status: "canceled" as const, updatedAt: new Date() };
    this.imports.set(id, updated);
    return updated;
  }

  async requestRun(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || !["queued", "preparing", "processing"].includes(record.status)) return null;
    const updated = { ...record, runRequestedAt: new Date(), updatedAt: new Date() };
    this.imports.set(id, updated);
    return updated;
  }

  async resetFailedCues(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record) return null;
    const updated = {
      ...record,
      status: "processing" as const,
      failedCues: 0,
      completedAt: null,
      runRequestedAt: new Date(),
      updatedAt: new Date(),
    };
    this.imports.set(id, updated);
    return updated;
  }

  async findNextActive(input?: { requestedOnly?: boolean }): Promise<VideoImportRecord | null> {
    const active = await this.listActive();
    const candidates = input?.requestedOnly
      ? active.filter((record) => record.runRequestedAt !== null)
      : active;
    return candidates
      .sort((left, right) => {
        const requested = Number(left.runRequestedAt === null) - Number(right.runRequestedAt === null);
        return requested || left.createdAt.getTime() - right.createdAt.getTime();
      })[0] ?? null;
  }

  async prepare(id: string, cues: NewVideoCue[]): Promise<{ status: "prepared"; totalCues: number } | { status: "inactive" }> {
    const record = this.imports.get(id);
    if (!record) return { status: "inactive" };
    this.cues.set(id, cues);
    this.imports.set(id, {
      ...record,
      status: "processing",
      totalCues: cues.length,
      uploadBatchId: crypto.randomUUID(),
    });
    return { status: "prepared", totalCues: cues.length };
  }

  async resetInterruptedCues(): Promise<number> {
    return 0;
  }

  async claimNextCue(_id: string): Promise<ClaimedVideoCue | "inactive" | "done"> {
    return "done";
  }

  async captureExists(_cueId: string): Promise<boolean> {
    return false;
  }

  async recordCapture(_input: RecordVideoCaptureInput): Promise<RecordVideoCueResult> {
    return { status: "inactive" };
  }

  async recordExistingCapture(_importId: string, _cueId: string): Promise<RecordVideoCueResult> {
    return { status: "inactive" };
  }

  async recordCueFailure(_importId: string, _cueId: string, _message: string): Promise<RecordVideoCueResult> {
    return { status: "inactive" };
  }

  async finalize(id: string): Promise<VideoImportRecord | null> {
    return this.imports.get(id) ?? null;
  }

  async markFailed(id: string, message: string): Promise<void> {
    const record = this.imports.get(id);
    if (record) this.imports.set(id, { ...record, status: "failed", errorMessage: message });
  }

  async markSourceDeleted(id: string): Promise<void> {
    const record = this.imports.get(id);
    if (record) this.imports.set(id, { ...record, sourceDeletedAt: new Date() });
  }
}

export function videoCue(index: number, text = `Cue ${index + 1}`): NewVideoCue {
  return {
    id: crypto.randomUUID(),
    position: index,
    startMs: 1_000 + index * 2_000,
    endMs: 2_000 + index * 2_000,
    text,
  };
}

export { cueRecord };
