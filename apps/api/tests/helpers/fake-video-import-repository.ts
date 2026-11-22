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
    userId: null,
    sourceKind: "server_inbox",
    deviceName: null,
    clientRequestId: null,
    lastActivityAt: null,
    sourceFilename: "film.mkv",
    sourceSizeBytes: 1_000,
    sourceTitle: null,
    sourceUrl: null,
    sourceVideoId: null,
    sourceChannel: null,
    sourceDurationMs: null,
    playableInEmbed: null,
    videoHeight: null,
    downloadedAt: null,
    subtitleSource: "embedded",
    subtitleTrackIndex: 2,
    subtitleLanguage: "eng",
    subtitleFilename: null,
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

const ACTIVE_STATUSES = ["queued", "preparing", "processing"] as const;

function isActive(status: string): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

/**
 * In-memory stand-in for the HTTP tests. Only the operations used by the
 * service are implemented; the worker has its own integration test.
 */
export class FakeVideoImportRepository implements VideoImportRepository {
  readonly imports = new Map<string, VideoImportView>();
  readonly cues = new Map<string, VideoCueRecord[]>();
  readonly captureIds = new Map<string, string[]>();
  readonly captures = new Set<string>();

  seed(overrides: Partial<VideoImportView> = {}): VideoImportView {
    const record = recordView(overrides);
    this.imports.set(record.id, record);
    return record;
  }

  async create(input: CreateVideoImportInput): Promise<VideoImportView> {
    const record = recordView({
      id: input.id,
      captureSessionId: input.captureSessionId,
      userId: input.userId ?? null,
      sourceKind: input.sourceKind ?? "server_inbox",
      deviceName: input.deviceName ?? null,
      clientRequestId: input.clientRequestId ?? null,
      lastActivityAt: input.sourceKind === "device_remote" ? new Date() : null,
      uploadBatchId: input.cues && input.cues.length > 0 ? crypto.randomUUID() : null,
      sourceFilename: input.sourceFilename,
      sourceSizeBytes: input.sourceSizeBytes,
      sourceTitle: input.sourceTitle,
      sourceUrl: input.sourceUrl ?? null,
      sourceVideoId: input.sourceVideoId ?? null,
      sourceChannel: input.sourceChannel ?? null,
      sourceDurationMs: input.sourceDurationMs ?? null,
      playableInEmbed: input.playableInEmbed ?? null,
      videoHeight: input.videoHeight ?? null,
      subtitleSource: input.subtitleSource,
      subtitleTrackIndex: input.subtitleTrackIndex,
      subtitleLanguage: input.subtitleLanguage,
      subtitleFilename: input.subtitleFilename,
      subtitleOrigin: input.subtitleOrigin ?? null,
      subtitleTranslated: input.subtitleTranslated ?? false,
      offsetMs: input.offsetMs,
      burnSubtitle: input.burnSubtitle,
      captureFrames: input.captureFrames ?? true,
      totalCues: input.cues?.length ?? 0,
    });
    this.imports.set(record.id, record);
    if (input.cues) this.cues.set(record.id, input.cues.map((cue) => cueRecord(cue, record.id)));
    return record;
  }

  async findById(id: string): Promise<VideoImportView | null> {
    return this.imports.get(id) ?? null;
  }

  async findByClientRequestId(userId: string, clientRequestId: string): Promise<VideoImportView | null> {
    return [...this.imports.values()].find(
      (record) => record.userId === userId && record.clientRequestId === clientRequestId,
    ) ?? null;
  }

  async listActive(input?: { captureSessionId?: string; userId?: string }): Promise<VideoImportView[]> {
    return [...this.imports.values()].filter((record) =>
      isActive(record.status) &&
      (!input?.captureSessionId || record.captureSessionId === input.captureSessionId) &&
      (!input?.userId || record.userId === input.userId || record.userId === null),
    );
  }

  async listRecent(input?: { captureSessionId?: string; userId?: string; hours?: number }): Promise<VideoImportView[]> {
    return [...this.imports.values()].filter((record) =>
      (!input?.captureSessionId || record.captureSessionId === input.captureSessionId) &&
      (!input?.userId || record.userId === input.userId || record.userId === null),
    );
  }

  async listCaptureIds(id: string): Promise<string[]> {
    return this.captureIds.get(id) ?? [];
  }

  async listStaleSources(olderThan: Date): Promise<VideoImportRecord[]> {
    return [...this.imports.values()].filter((record) =>
      ["completed", "failed", "canceled"].includes(record.status) &&
      record.sourceDeletedAt === null &&
      record.updatedAt < olderThan &&
      (record.sourceKind === "youtube_url" || (record.sourceKind === "server_inbox" && record.failedCues > 0)),
    );
  }

  async findNextActive(input?: { requestedOnly?: boolean }): Promise<VideoImportRecord | null> {
    const active = await this.listActive();
    const candidates = active
      .filter((record) => record.sourceKind === "server_inbox" || record.sourceKind === "youtube_url")
      .filter((record) => !input?.requestedOnly || record.runRequestedAt !== null);
    return candidates
      .sort((left, right) => {
        const requested = Number(left.runRequestedAt === null) - Number(right.runRequestedAt === null);
        return requested || left.createdAt.getTime() - right.createdAt.getTime();
      })[0] ?? null;
  }

  async cancel(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || !isActive(record.status)) return record ?? null;
    const updated = { ...record, status: "canceled" as const, updatedAt: new Date() };
    this.imports.set(id, updated);
    return updated;
  }

  async requestRun(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || !isActive(record.status)) return null;
    const updated = { ...record, runRequestedAt: new Date(), updatedAt: new Date() };
    this.imports.set(id, updated);
    return updated;
  }

  async resetFailedCues(id: string, mode: "server" | "remote" = "server"): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record) return null;
    const cues = this.cues.get(id) ?? [];
    for (const cue of cues) {
      if (cue.status === "failed") {
        cue.status = "pending";
        cue.attempts = 0;
        cue.errorMessage = null;
        cue.completedAt = null;
        cue.updatedAt = new Date();
      }
    }
    const updated = {
      ...record,
      status: mode === "remote" ? "queued" as const : "processing" as const,
      processedCues: cues.filter((cue) => cue.status === "completed" || cue.status === "skipped").length,
      failedCues: 0,
      skippedCues: cues.filter((cue) => cue.status === "skipped").length,
      completedAt: null,
      runRequestedAt: mode === "remote" ? null : new Date(),
      updatedAt: new Date(),
    };
    this.imports.set(id, updated);
    return updated;
  }

  async markDownloaded(
    id: string,
    input: { filename: string; sizeBytes: number; downloadedAt?: Date },
  ): Promise<boolean> {
    const record = this.imports.get(id);
    if (!record || !isActive(record.status)) return false;
    const now = input.downloadedAt ?? new Date();
    this.imports.set(id, {
      ...record,
      sourceFilename: input.filename,
      sourceSizeBytes: input.sizeBytes,
      downloadedAt: now,
      updatedAt: now,
    });
    return true;
  }

  async retryYouTube(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || record.sourceKind !== "youtube_url") return null;
    if (record.status !== "completed" && record.status !== "failed") return null;
    const cues = this.cues.get(id) ?? [];
    for (const cue of cues) {
      if (cue.status === "failed") {
        cue.status = "pending";
        cue.attempts = 0;
        cue.errorMessage = null;
        cue.completedAt = null;
        cue.updatedAt = new Date();
      }
    }
    const updated = {
      ...record,
      status: "queued" as const,
      failedCues: 0,
      processedCues: cues.filter((cue) => cue.status === "completed" || cue.status === "skipped").length,
      skippedCues: cues.filter((cue) => cue.status === "skipped").length,
      completedAt: null,
      sourceDeletedAt: null,
      runRequestedAt: new Date(),
      updatedAt: new Date(),
    };
    this.imports.set(id, updated);
    return updated;
  }

  async prepare(id: string, cues: NewVideoCue[]): Promise<{ status: "prepared"; totalCues: number } | { status: "inactive" }> {
    const record = this.imports.get(id);
    if (!record) return { status: "inactive" };
    this.cues.set(id, cues.map((cue) => cueRecord(cue, id)));
    this.imports.set(id, {
      ...record,
      status: "processing",
      totalCues: cues.length,
      uploadBatchId: crypto.randomUUID(),
    });
    return { status: "prepared", totalCues: cues.length };
  }

  async completeMomentImport(
    id: string,
  ): Promise<{ status: "completed"; totalCues: number; createdCount: number } | { status: "inactive" }> {
    const record = this.imports.get(id);
    if (!record) return { status: "inactive" };
    if (record.status === "completed") {
      return { status: "completed", totalCues: record.totalCues, createdCount: 0 };
    }
    if (!isActive(record.status) || record.sourceKind !== "youtube_url" || record.captureFrames) {
      return { status: "inactive" };
    }
    const cues = this.cues.get(id) ?? [];
    if (cues.length === 0) return { status: "inactive" };
    let createdCount = 0;
    const now = new Date();
    for (const cue of cues) {
      if (!this.captures.has(cue.id)) {
        this.captures.add(cue.id);
        createdCount += 1;
      }
      cue.status = "completed";
      cue.errorMessage = null;
      cue.completedAt = now;
      cue.updatedAt = now;
    }
    this.imports.set(id, {
      ...record,
      status: "completed",
      totalCues: cues.length,
      processedCues: cues.length,
      failedCues: 0,
      skippedCues: 0,
      completedAt: now,
      updatedAt: now,
    });
    return { status: "completed", totalCues: cues.length, createdCount };
  }

  async resetInterruptedCues(): Promise<number> {
    return 0;
  }

  async claimNextCue(_id: string): Promise<ClaimedVideoCue | "inactive" | "done"> {
    return "done";
  }

  async captureExists(cueId: string): Promise<boolean> {
    return this.captures.has(cueId);
  }

  async findCue(importId: string, cueId: string): Promise<VideoCueRecord | null> {
    return this.cues.get(importId)?.find((cue) => cue.id === cueId) ?? null;
  }

  async listCues(input: {
    importId: string;
    status: "pending" | "failed" | "all";
    afterPosition: number;
    limit: number;
  }): Promise<{ cues: VideoCueRecord[]; nextPosition: number | null }> {
    const rows = (this.cues.get(input.importId) ?? [])
      .filter((cue) => cue.position > input.afterPosition)
      .filter((cue) => input.status === "all" || cue.status === input.status)
      .sort((left, right) => left.position - right.position);
    const page = rows.slice(0, input.limit);
    return {
      cues: page,
      nextPosition: rows.length > input.limit ? (page[page.length - 1]?.position ?? null) : null,
    };
  }

  async markProcessing(id: string): Promise<VideoImportView | null> {
    const record = this.imports.get(id);
    if (!record || record.sourceKind !== "device_remote" || !isActive(record.status)) return null;
    const now = new Date();
    const updated = {
      ...record,
      status: "processing" as const,
      startedAt: record.startedAt ?? now,
      lastActivityAt: now,
      updatedAt: now,
    };
    this.imports.set(id, updated);
    return updated;
  }

  async touchActivity(id: string): Promise<void> {
    const record = this.imports.get(id);
    if (!record) return;
    const now = new Date();
    this.imports.set(id, { ...record, lastActivityAt: now, updatedAt: now });
  }

  async recordCapture(input: RecordVideoCaptureInput): Promise<RecordVideoCueResult> {
    const record = this.imports.get(input.importId);
    const cue = this.cues.get(input.importId)?.find((item) => item.id === input.cueId);
    if (!record || !cue) return { status: "inactive" };
    if (cue.status === "completed") {
      return {
        status: "duplicate",
        importCompleted: record.status === "completed",
        processedCues: record.processedCues,
        totalCues: record.totalCues,
      };
    }
    if (record.status !== "processing") return { status: "inactive" };

    this.captures.add(cue.id);
    return this.finishCue(record, cue, "completed");
  }

  async recordExistingCapture(importId: string, cueId: string): Promise<RecordVideoCueResult> {
    const record = this.imports.get(importId);
    const cue = this.cues.get(importId)?.find((item) => item.id === cueId);
    if (!record || !cue) return { status: "inactive" };
    if (cue.status === "completed") {
      return {
        status: "duplicate",
        importCompleted: record.status === "completed",
        processedCues: record.processedCues,
        totalCues: record.totalCues,
      };
    }
    if (record.status !== "processing") return { status: "inactive" };
    return this.finishCue(record, cue, "completed");
  }

  async recordCueFailure(importId: string, cueId: string, message: string): Promise<RecordVideoCueResult> {
    const record = this.imports.get(importId);
    const cue = this.cues.get(importId)?.find((item) => item.id === cueId);
    if (!record || !cue) return { status: "inactive" };
    if (cue.status === "completed" || cue.status === "failed") {
      return {
        status: "duplicate",
        importCompleted: record.status === "completed",
        processedCues: record.processedCues,
        totalCues: record.totalCues,
      };
    }
    if (record.status !== "processing") return { status: "inactive" };

    const now = new Date();
    cue.status = "failed";
    cue.errorMessage = message;
    cue.updatedAt = now;
    const processedCues = record.processedCues + 1;
    const importCompleted = processedCues >= record.totalCues;
    this.imports.set(importId, {
      ...record,
      processedCues,
      failedCues: record.failedCues + 1,
      status: importCompleted ? "completed" : "processing",
      completedAt: importCompleted ? now : null,
      updatedAt: now,
    });
    return { status: "recorded", importCompleted, processedCues, totalCues: record.totalCues };
  }

  async finalize(id: string): Promise<VideoImportRecord | null> {
    const record = this.imports.get(id);
    if (!record) return null;
    if (record.status !== "processing" && record.status !== "queued") return record;
    const remaining = (this.cues.get(id) ?? []).filter(
      (cue) => cue.status === "pending" || cue.status === "processing",
    );
    if (remaining.length > 0) return record;
    const updated = {
      ...record,
      status: "completed" as const,
      completedAt: record.completedAt ?? new Date(),
      updatedAt: new Date(),
    };
    this.imports.set(id, updated);
    return updated;
  }

  async markFailed(id: string, message: string): Promise<void> {
    const record = this.imports.get(id);
    if (record) this.imports.set(id, { ...record, status: "failed", errorMessage: message });
  }

  async markSourceDeleted(id: string): Promise<void> {
    const record = this.imports.get(id);
    if (record) this.imports.set(id, { ...record, sourceDeletedAt: new Date() });
  }

  private finishCue(
    record: VideoImportView,
    cue: VideoCueRecord,
    status: "completed" | "skipped",
  ): RecordVideoCueResult {
    const now = new Date();
    cue.status = status;
    cue.errorMessage = null;
    cue.completedAt = now;
    cue.updatedAt = now;
    const processedCues = record.processedCues + 1;
    const importCompleted = processedCues >= record.totalCues;
    this.imports.set(record.id, {
      ...record,
      processedCues,
      skippedCues: status === "skipped" ? record.skippedCues + 1 : record.skippedCues,
      status: importCompleted ? "completed" : "processing",
      completedAt: importCompleted ? now : null,
      updatedAt: now,
    });
    return { status: "recorded", importCompleted, processedCues, totalCues: record.totalCues };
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
