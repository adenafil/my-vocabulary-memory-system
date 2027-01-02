import type {
  CaptureCursor,
  CaptureFrameRecord,
  CaptureRecord,
  CaptureRepository,
  CaptureStatus,
  CaptureThreadItemRecord,
  CaptureWithCuration,
  ClaimedFrameRequest,
  ClearCaptureContentResult,
  CompleteFrameInput,
  CreateTextBatchInput,
  CreateTextBatchResult,
  DuplicateCapture,
  FrameRequest,
  ListCapturesInput,
  ListOcrCandidatesInput,
  MediaBatchRow,
  MergeFramesInput,
  MergedFrames,
  NewCapture,
  OcrCandidate,
  PdfPageDuplicateLookup,
  RecordedOcrResult,
  RecordOcrResultInput,
  ReplacedMedia,
  ReplaceCaptureImageInput,
  ReplaceCaptureImageResult,
  ReplaceMediaInput,
  SaveThreadItemInput,
  SubtitleContext,
  UpdateCapture,
  VideoCueFrame,
} from "../../src/modules/captures/capture.repository";
import { DEFAULT_SUBTITLE_CONTEXT_LIMIT } from "../../src/modules/captures/capture-merge";
import { captureSearchTokens } from "../../src/modules/captures/capture-search";

export class FakeCaptureRepository implements CaptureRepository {
  readonly captures = new Map<string, CaptureWithCuration>();
  readonly subtitleContexts = new Map<string, SubtitleContext>();
  readonly videoCues = new Map<string, VideoCueFrame>();
  readonly frames = new Map<string, CaptureFrameRecord[]>();
  readonly threadItems = new Map<string, CaptureThreadItemRecord[]>();
  private readonly threadItemDeleteHooks: Array<(itemId: string) => void> = [];
  readonly mergeSnapshots = new Map<string, { target: CaptureWithCuration; sources: CaptureWithCuration[] }>();
  readonly deletionJobs: string[] = [];
  readonly batches = new Map<string, Date>();
  readonly frameAttemptIds = new Map<string, string>();
  encounterCaptureIds: Set<string> | undefined;
  lastSubtitleContextLimit: number | undefined;
  failOnCreate = false;
  private lookupBarrier: { remaining: number; promise: Promise<void>; release: () => void } | null = null;

  /** Register a batch creation time so service-uploaded rows share one story time like the real join. */
  registerUploadBatch(id: string, createdAt: Date = new Date("2026-09-19T00:00:00Z")): void {
    if (!this.batches.has(id)) this.batches.set(id, createdAt);
  }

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
      status: "inbox",
      uploadedAt: new Date("2026-09-19T00:00:00Z"),
      updatedAt: new Date("2026-09-19T00:00:00Z"),
    };
    const curation = withEmptyCuration(capture, input);
    // Mimic the real join: rows sharing an upload batch share one batch time.
    // The first upload for a batch pins its time; later uploads reuse it so
    // inbox default orders by story, not by completion order.
    if (curation.uploadBatchId) {
      let batchAt = this.batches.get(curation.uploadBatchId);
      if (!batchAt) {
        batchAt = capture.uploadedAt;
        this.batches.set(curation.uploadBatchId, batchAt);
      }
      curation.batchCreatedAt = batchAt;
    }
    this.captures.set(capture.id, curation);
    return capture;
  }

  async createTextBatch(input: CreateTextBatchInput): Promise<CreateTextBatchResult> {
    if (this.failOnCreate) throw new Error("Simulated database failure.");
    let createdCount = 0;

    // Like the real repository, an existing batch never accepts new cards.
    if (!this.batches.has(input.batchId)) {
      const batchAt = new Date("2026-09-19T00:00:00Z");
      this.batches.set(input.batchId, batchAt);

      for (const chunk of input.chunks) {
        if (this.captures.has(chunk.id)) continue;
        const capture: CaptureRecord = {
          id: chunk.id,
          kind: "text",
          textContent: chunk.textContent,
          objectKey: null,
          originalFilename: null,
          mimeType: null,
          byteSize: null,
          width: null,
          height: null,
          mediaVersion: 1,
          contentHash: null,
          captureSessionId: input.captureSessionId,
          uploadBatchId: input.batchId,
          batchPosition: chunk.position,
          ...(input.sourceType !== undefined ? { sourceType: input.sourceType } : {}),
          ...(input.sourceTitle !== undefined ? { sourceTitle: input.sourceTitle } : {}),
          ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
          status: "inbox",
          uploadedAt: new Date(batchAt.getTime() + chunk.position),
          updatedAt: new Date(batchAt.getTime() + chunk.position),
        };
        const curation = withEmptyCuration(capture, capture);
        curation.batchCreatedAt = batchAt;
        this.captures.set(chunk.id, curation);
        createdCount += 1;
      }
    }

    return {
      captures: [...this.captures.values()]
        .filter((capture) => capture.uploadBatchId === input.batchId)
        .sort((first, second) => (first.batchPosition ?? -1) - (second.batchPosition ?? -1)),
      createdCount,
    };
  }

  async createImageIfAbsent(input: NewCapture & { contentHash: string }): Promise<CaptureRecord | null> {
    if ([...this.captures.values()].some(capture => capture.contentHash === input.contentHash)) return null;
    return this.create(input);
  }

  async list(input: ListCapturesInput): Promise<CaptureWithCuration[]> {
    const sort = input.sort ?? "default";
    const seed = input.seed;
    const sorted = [...this.captures.values()]
      .filter((capture) => input.status === undefined || capture.status === input.status)
      .filter((capture) => input.statuses === undefined || input.statuses.includes(capture.status))
      .filter((capture) => input.captureSessionId === undefined || capture.captureSessionId === input.captureSessionId)
      .filter((capture) => !input.hasEncounters || this.encounterCaptureIds?.has(capture.id))
      .filter((capture) => matchesContextSearch(capture, input.query))
      .sort((first, second) => compareCaptures(first, second, sort, seed, Boolean(input.captureSessionId)));
    const start = !input.cursor ? 0 : sorted.findIndex((capture) => isAfterCursor(capture, input.cursor!, sort, Boolean(input.captureSessionId), seed));
    return sorted.slice(start < 0 ? sorted.length : start, (start < 0 ? sorted.length : start) + input.limit).map((capture) => this.withVideoCue(capture));
  }

  async findById(id: string): Promise<CaptureWithCuration | null> {
    const capture = this.captures.get(id);
    return capture ? this.withVideoCue(capture) : null;
  }

  /** Mimics the FK's `on delete set null` for fake encounter tables. */
  onThreadItemDeleted(hook: (itemId: string) => void): void {
    this.threadItemDeleteHooks.push(hook);
  }

  private notifyThreadItemDeleted(itemId: string): void {
    for (const hook of this.threadItemDeleteHooks) hook(itemId);
  }

  async listThreadItems(captureId: string): Promise<CaptureThreadItemRecord[]> {
    return [...(this.threadItems.get(captureId) ?? [])]
      .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  }

  async findThreadItem(captureId: string, itemId: string): Promise<CaptureThreadItemRecord | null> {
    return (this.threadItems.get(captureId) ?? []).find((item) => item.id === itemId) ?? null;
  }

  async saveThreadItems(captureId: string, items: SaveThreadItemInput[]): Promise<CaptureThreadItemRecord[] | null> {
    if (!this.captures.has(captureId)) return null;
    const existing = this.threadItems.get(captureId) ?? [];
    const existingById = new Map(existing.map((item) => [item.id, item]));
    const retained = new Set(items.flatMap((item) => item.id && existingById.has(item.id) ? [item.id] : []));
    for (const item of existing) {
      if (!retained.has(item.id)) this.notifyThreadItemDeleted(item.id);
    }
    const now = new Date();
    const saved = items.map((item, index): CaptureThreadItemRecord => {
      const current = item.id ? existingById.get(item.id) : undefined;
      if (current) {
        return {
          ...current,
          position: index + 1,
          text: item.text,
          translation: item.translation === undefined ? current.translation : item.translation,
          startOffset: item.startOffset ?? null,
          endOffset: item.endOffset ?? null,
          updatedAt: now,
        };
      }
      return {
        id: crypto.randomUUID(),
        captureId,
        position: index + 1,
        text: item.text,
        translation: item.translation ?? null,
        startOffset: item.startOffset ?? null,
        endOffset: item.endOffset ?? null,
        createdAt: now,
        updatedAt: now,
      };
    });
    this.threadItems.set(captureId, saved);
    const capture = this.captures.get(captureId);
    if (capture) this.captures.set(captureId, { ...capture, updatedAt: now });
    return saved;
  }

  async deleteThreadItem(captureId: string, itemId: string): Promise<boolean> {
    const existing = this.threadItems.get(captureId) ?? [];
    if (!existing.some((item) => item.id === itemId)) return false;
    this.notifyThreadItemDeleted(itemId);
    const now = new Date();
    const remaining = existing
      .filter((item) => item.id !== itemId)
      .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
      .map((item, index) => ({ ...item, position: index + 1, updatedAt: now }));
    this.threadItems.set(captureId, remaining);
    const capture = this.captures.get(captureId);
    if (capture) this.captures.set(captureId, { ...capture, updatedAt: now });
    return true;
  }

  /** Mirrors the video-cue subqueries in DrizzleCaptureRepository's selection. */
  private withVideoCue(capture: CaptureWithCuration): CaptureWithCuration {
    const cue = this.videoCues.get(capture.id);
    return cue ? { ...capture, videoImportId: cue.videoImportId, videoCuePosition: cue.position } : capture;
  }

  async findSubtitleContext(captureId: string, limit = DEFAULT_SUBTITLE_CONTEXT_LIMIT): Promise<SubtitleContext | null> {
    this.lastSubtitleContextLimit = limit;
    const context = this.subtitleContexts.get(captureId);
    if (!context) return null;
    return {
      ...context,
      previous: context.previous.slice(0, limit),
      next: context.next.slice(0, limit),
    };
  }

  async findVideoCue(captureId: string): Promise<VideoCueFrame | null> {
    return this.videoCues.get(captureId) ?? null;
  }

  async listFrames(captureId: string): Promise<CaptureFrameRecord[]> {
    return [...(this.frames.get(captureId) ?? [])].sort((left, right) => {
      const leftStart = left.subtitleStartMs ?? Number.MAX_SAFE_INTEGER;
      const rightStart = right.subtitleStartMs ?? Number.MAX_SAFE_INTEGER;
      return leftStart - rightStart || left.id.localeCompare(right.id);
    });
  }

  async listFramesByCaptureIds(captureIds: string[]): Promise<Map<string, CaptureFrameRecord[]>> {
    const grouped = new Map<string, CaptureFrameRecord[]>();
    for (const captureId of captureIds) {
      const frames = await this.listFrames(captureId);
      if (frames.length > 0) grouped.set(captureId, frames);
    }
    return grouped;
  }

  async findFrame(captureId: string, frameId: string): Promise<CaptureFrameRecord | null> {
    return (this.frames.get(captureId) ?? []).find((frame) => frame.id === frameId) ?? null;
  }

  async mergeFrames(input: MergeFramesInput): Promise<MergedFrames | null> {
    const target = this.captures.get(input.targetId);
    if (!target || (this.frames.get(input.targetId)?.length ?? 0) > 0) return null;
    if (target.kind !== "image" && target.kind !== "moment") return null;
    const sources = input.sourceIds.map((id) => this.captures.get(id));
    if (sources.some((source) => !source || source.kind !== target.kind || (this.frames.get(source.id)?.length ?? 0) > 0)) return null;
    this.mergeSnapshots.set(input.targetId, { target: { ...target }, sources: sources.map((source) => ({ ...source! })) });
    this.frames.set(input.targetId, [
      {
        id: crypto.randomUUID(),
        isPrimary: true,
        sourceCaptureId: target.id,
        objectKey: target.objectKey,
        originalFilename: target.originalFilename,
        mimeType: target.mimeType,
        byteSize: target.byteSize,
        width: target.width,
        height: target.height,
        mediaVersion: target.mediaVersion,
        subtitleStartMs: target.subtitleStartMs ?? null,
        subtitleEndMs: target.subtitleEndMs ?? null,
        contextText: target.contextText,
        sourceUrl: target.sourceUrl ?? null,
      },
      ...sources.map((source) => ({
        id: crypto.randomUUID(),
        isPrimary: false,
        sourceCaptureId: source!.id,
        objectKey: source!.objectKey,
        originalFilename: source!.originalFilename,
        mimeType: source!.mimeType,
        byteSize: source!.byteSize,
        width: source!.width,
        height: source!.height,
        mediaVersion: source!.mediaVersion,
        subtitleStartMs: source!.subtitleStartMs ?? null,
        subtitleEndMs: source!.subtitleEndMs ?? null,
        contextText: source!.contextText,
        sourceUrl: source!.sourceUrl ?? null,
      })),
    ]);
    for (const source of sources) this.captures.delete(source!.id);
    this.captures.set(input.targetId, {
      ...target,
      status: input.status,
      subtitleStartMs: input.subtitleStartMs,
      subtitleEndMs: input.subtitleEndMs,
      contextText: input.contextText,
      contextSource: input.contextSource,
      translation: input.translation,
      personalNote: input.personalNote,
      sourceUrl: input.sourceUrl,
      frameCount: sources.length + 1,
      updatedAt: new Date(),
    });
    return { targetId: input.targetId, frameCount: sources.length + 1, movedEncounterCount: 0 };
  }

  async splitFrames(captureId: string): Promise<{ restoredFrameCount: number } | null> {
    const snapshot = this.mergeSnapshots.get(captureId);
    const frames = this.frames.get(captureId);
    if (!snapshot || !frames?.length) return null;
    const current = this.captures.get(captureId);
    const restoredKeys = new Set(
      [snapshot.target.objectKey, ...snapshot.sources.map((source) => source.objectKey)]
        .filter((objectKey): objectKey is string => Boolean(objectKey)),
    );
    const orphanKeys = [...new Set(
      [current?.objectKey, ...frames.map((frame) => frame.objectKey)]
        .filter((objectKey): objectKey is string =>
          typeof objectKey === "string" && !restoredKeys.has(objectKey)
        ),
    )];
    this.deletionJobs.push(...orphanKeys);
    for (const source of snapshot.sources) this.captures.set(source.id, { ...source });
    this.captures.set(captureId, { ...snapshot.target, frameCount: 0, updatedAt: new Date() });
    this.frames.delete(captureId);
    this.mergeSnapshots.delete(captureId);
    return { restoredFrameCount: frames.length };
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

  async findPdfPageByContentHash(input: PdfPageDuplicateLookup): Promise<DuplicateCapture | null> {
    const found = [...this.captures.values()].find(capture =>
      capture.contentHash === input.contentHash
      && capture.pdfDocumentName === input.documentName
      && capture.pdfPageNumber === input.pageNumber
      && capture.pdfPageCount === input.pageCount
    );
    if (!found) return null;
    const { id, status, mimeType, byteSize, width, height, uploadedAt } = found;
    return { id, status, mimeType, byteSize, width, height, uploadedAt };
  }

  async countByStatus(input?: { captureSessionId?: string | null; query?: string }): Promise<Record<CaptureStatus, number>> {
    const counts: Record<CaptureStatus, number> = { inbox: 0, in_progress: 0, curated: 0, archived: 0 };
    for (const capture of this.captures.values()) {
      if (input?.captureSessionId === null && capture.captureSessionId !== null) continue;
      if (input?.captureSessionId && capture.captureSessionId !== input.captureSessionId) continue;
      if (!matchesContextSearch(capture, input?.query)) continue;
      counts[capture.status] += 1;
    }
    return counts;
  }


  async update(id: string, input: UpdateCapture): Promise<CaptureWithCuration | null> {
    const current = this.captures.get(id);
    if (!current) return null;
    if (input.textContent !== undefined && input.textContent !== current.textContent) {
      for (const item of this.threadItems.get(id) ?? []) this.notifyThreadItemDeleted(item.id);
      this.threadItems.delete(id);
    }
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
      .filter(capture => capture.kind === "image" && capture.pdfPageNumber == null)
      .filter(capture => capture.mediaVersion <= input.maxMediaVersion)
      .filter(capture => !input.afterId || capture.id > input.afterId!)
      .sort((first, second) => first.id.localeCompare(second.id))
      .slice(0, input.limit)
      .flatMap(({ id, objectKey, byteSize, mediaVersion }) => objectKey === null || byteSize === null
        ? []
        : [{ id, objectKey, byteSize, mediaVersion }]);
  }

  async replaceMedia(id: string, input: ReplaceMediaInput): Promise<ReplacedMedia | null> {
    const current = this.captures.get(id);
    if (!current || current.mediaVersion !== input.expectedMediaVersion) return null;
    const updated: CaptureWithCuration = {
      ...current,
      objectKey: input.objectKey,
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      mediaVersion: input.mediaVersion,
      updatedAt: new Date(),
    };
    this.captures.set(id, updated);
    return {
      id,
      objectKey: input.objectKey,
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      mediaVersion: input.mediaVersion,
    };
  }

  async replaceCaptureImage(id: string, input: ReplaceCaptureImageInput): Promise<ReplaceCaptureImageResult> {
    const current = this.captures.get(id);
    if (!current) return { kind: "not_found" };
    if (current.kind !== "image") return { kind: "unsupported" };
    if ((this.frames.get(id)?.length ?? 0) > 0) return { kind: "merged" };
    const found = [...this.captures.values()].find(capture => capture.id !== id && capture.contentHash === input.contentHash);
    if (found) {
      const { id: duplicateId, status, mimeType, byteSize, width, height, uploadedAt } = found;
      return { kind: "duplicate", duplicate: { id: duplicateId, status, mimeType, byteSize, width, height, uploadedAt } };
    }
    const updated: CaptureWithCuration = {
      ...current,
      status: current.status === "inbox" ? "in_progress" : current.status,
      objectKey: input.objectKey,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      pdfPageNumber: input.pdfPageNumber,
      pdfPageCount: input.pdfPageCount,
      pdfDocumentName: input.pdfDocumentName,
      pdfPageText: input.pdfPageText,
      pdfTextSpans: input.pdfTextSpans,
      mediaVersion: Math.max(input.mediaVersion, (current.mediaVersion ?? 1) + 1),
      contentHash: input.contentHash,
      ocrStatus: input.ocrStatus,
      ocrText: null,
      ocrConfidence: null,
      ocrWeakWords: null,
      ocrAttemptedAt: null,
      updatedAt: new Date(),
    };
    this.captures.set(id, updated);
    for (const item of this.threadItems.get(id) ?? []) this.notifyThreadItemDeleted(item.id);
    this.threadItems.delete(id);
    const deletionJobs = current.objectKey && current.objectKey !== input.objectKey
      ? [{ jobId: `${id}-old-${crypto.randomUUID()}`, objectKey: current.objectKey }]
      : [];
    return {
      kind: "replaced",
      capture: {
        id,
        status: updated.status,
        mimeType: updated.mimeType,
        byteSize: updated.byteSize,
        width: updated.width,
        height: updated.height,
        uploadedAt: updated.uploadedAt,
      },
      deletionJobs,
    };
  }

  async clearCaptureContent(id: string): Promise<ClearCaptureContentResult> {
    const current = this.captures.get(id);
    if (!current) return { kind: "not_found" };
    if (current.kind === "moment") return { kind: "unsupported" };
    if (current.kind === "image" && (this.frames.get(id)?.length ?? 0) > 0) return { kind: "merged" };
    const nextStatus = current.status === "inbox" ? "in_progress" : current.status;
    for (const item of this.threadItems.get(id) ?? []) this.notifyThreadItemDeleted(item.id);
    this.threadItems.delete(id);
    if (current.kind === "text") {
      this.captures.set(id, { ...current, status: nextStatus, textContent: null, updatedAt: new Date() });
      return { kind: "cleared", deletionJobs: [] };
    }
    const deletionJobs = current.objectKey
      ? [{ jobId: `${id}-clear-${crypto.randomUUID()}`, objectKey: current.objectKey }]
      : [];
    this.captures.set(id, {
      ...current,
      status: nextStatus,
      objectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      pdfPageNumber: null,
      pdfPageCount: null,
      pdfDocumentName: null,
      pdfPageText: null,
      pdfTextSpans: null,
      contentHash: null,
      ocrStatus: "pending",
      ocrText: null,
      ocrConfidence: null,
      ocrWeakWords: null,
      ocrAttemptedAt: null,
      updatedAt: new Date(),
    });
    return { kind: "cleared", deletionJobs };
  }

  async listOcrCandidates(input: ListOcrCandidatesInput): Promise<OcrCandidate[]> {
    const statuses = ["pending"] as Array<"pending" | "failed" | "suggested">;
    if (input.retryFailed) statuses.push("failed");
    if (input.retrySuggested) statuses.push("suggested");
    return [...this.captures.values()]
      .filter((capture) => capture.kind === "image" && capture.objectKey !== null && capture.pdfPageNumber == null)
      .filter((capture) => statuses.includes(capture.ocrStatus as "pending" | "failed" | "suggested"))
      .filter((capture) => !capture.contextText?.trim())
      .filter((capture) => !input.captureId || capture.id === input.captureId)
      .sort((first, second) => first.uploadedAt.getTime() - second.uploadedAt.getTime() || first.id.localeCompare(second.id))
      .slice(0, input.limit)
      .flatMap((capture) => capture.objectKey === null
        ? []
        : [{
            id: capture.id,
            objectKey: capture.objectKey,
            width: capture.width,
            height: capture.height,
            ocrStatus: capture.ocrStatus as "pending" | "failed" | "suggested",
          }]);
  }

  async recordOcrResult(id: string, input: RecordOcrResultInput): Promise<RecordedOcrResult | null> {
    const current = this.captures.get(id);
    const allowedStatuses = input.allowSuggested
      ? ["pending", "failed", "suggested"]
      : ["pending", "failed"];
    if (!current || current.kind !== "image" || current.pdfPageNumber != null || !allowedStatuses.includes(current.ocrStatus)) return null;
    const contextEmpty = !current.contextText?.trim();
    const contextApplied = input.applyToContext && input.text !== null && contextEmpty;
    const nextStatus = contextApplied
      ? "applied" as const
      : input.applyToContext
        ? "suggested" as const
        : input.status;
    const updated = {
      ...current,
      ocrStatus: nextStatus,
      ocrText: input.text,
      ocrConfidence: input.confidence,
      ocrWeakWords: input.weakWords,
      ocrAttemptedAt: input.attemptedAt,
      contextText: contextApplied ? input.text : current.contextText,
      contextSource: contextApplied ? "ocr" as const : current.contextSource,
    };
    this.captures.set(id, updated);
    return { id, ocrStatus: nextStatus, contextApplied };
  }

  async deleteMany(ids: string[]): Promise<Array<{ jobId: string; objectKey: string }>> {    const jobs: Array<{ jobId: string; objectKey: string }> = [];
    for (const id of ids) {
      const current = this.captures.get(id);
      if (!current) continue;
      if (current.objectKey) jobs.push({ jobId: `${id}-display`, objectKey: current.objectKey });
      for (const frame of this.frames.get(id) ?? []) {
        if (frame.objectKey) jobs.push({ jobId: `${id}-${frame.id}`, objectKey: frame.objectKey });
      }
      this.frames.delete(id);
      this.mergeSnapshots.delete(id);
      this.threadItems.delete(id);
      this.captures.delete(id);
    }
    return jobs;
  }
  async createDeletionJobs(objectKeys: string[]): Promise<void> { this.deletionJobs.push(...objectKeys); }
  async completeDeletionJobs(): Promise<void> {}
  async failDeletionJob(): Promise<void> {}

  async requestFrames(ids: string[]): Promise<number> {
    let count = 0;
    for (const id of ids) {
      const current = this.captures.get(id);
      if (!current || current.kind !== "moment") continue;
      if (current.frameStatus !== null && current.frameStatus !== "failed") continue;
      this.frameAttemptIds.delete(id);
      this.captures.set(id, {
        ...current,
        frameStatus: "queued",
        frameRequestedAt: new Date(),
        frameAttemptedAt: null,
        frameError: null,
      });
      count += 1;
    }
    return count;
  }

  async resetInterruptedFrameRequests(staleBefore: Date): Promise<number> {
    let count = 0;
    for (const [id, current] of this.captures) {
      if (current.kind !== "moment" || current.frameStatus !== "processing") continue;
      if (current.frameAttemptedAt !== null && current.frameAttemptedAt >= staleBefore) continue;
      this.frameAttemptIds.delete(id);
      this.captures.set(id, { ...current, frameStatus: "queued", updatedAt: new Date() });
      count += 1;
    }
    return count;
  }

  async listFrameRequests(limit: number): Promise<FrameRequest[]> {
    return [...this.captures.values()]
      .filter((capture) => capture.kind === "moment" && capture.frameStatus === "queued")
      .sort((first, second) =>
        (first.frameRequestedAt?.getTime() ?? 0) - (second.frameRequestedAt?.getTime() ?? 0)
        || first.id.localeCompare(second.id)
      )
      .slice(0, Math.max(1, Math.min(500, Math.floor(limit))))
      .map((capture) => toFrameRequest(capture, this.frameAttemptIds.get(capture.id) ?? null));
  }

  async claimFrameRequests(ids: string[]): Promise<ClaimedFrameRequest[]> {
    const claimed: ClaimedFrameRequest[] = [];
    // One claim call is one attempt, matching the single UUID the SQL update writes.
    const frameAttemptId = crypto.randomUUID();
    for (const id of ids) {
      const current = this.captures.get(id);
      if (!current || current.kind !== "moment" || current.frameStatus !== "queued") continue;
      this.frameAttemptIds.set(id, frameAttemptId);
      const updated = { ...current, frameStatus: "processing" as const, frameAttemptedAt: new Date(), updatedAt: new Date() };
      this.captures.set(id, updated);
      claimed.push({ ...toFrameRequest(updated, frameAttemptId), frameAttemptId });
    }
    return claimed;
  }

  async renewFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    let count = 0;
    for (const id of ids) {
      const current = this.captures.get(id);
      if (
        !current
        || current.kind !== "moment"
        || current.frameStatus !== "processing"
        || this.frameAttemptIds.get(id) !== frameAttemptId
      ) continue;
      this.captures.set(id, {
        ...current,
        frameAttemptedAt: new Date(),
        updatedAt: new Date(),
      });
      count += 1;
    }
    return count;
  }

  async releaseFrameRequests(ids: string[], frameAttemptId: string): Promise<number> {
    let count = 0;
    for (const id of ids) {
      const current = this.captures.get(id);
      if (
        !current
        || current.kind !== "moment"
        || current.frameStatus !== "processing"
        || this.frameAttemptIds.get(id) !== frameAttemptId
      ) continue;
      this.frameAttemptIds.delete(id);
      this.captures.set(id, {
        ...current,
        frameStatus: "queued",
        frameAttemptedAt: null,
        updatedAt: new Date(),
      });
      count += 1;
    }
    return count;
  }

  async completeFrame(id: string, input: CompleteFrameInput): Promise<boolean> {
    const current = this.captures.get(id);
    if (
      !current
      || current.kind !== "moment"
      || current.frameStatus !== "processing"
      || this.frameAttemptIds.get(id) !== input.frameAttemptId
      || current.sourceUrl !== input.sourceUrl
      || current.contextText !== input.contextText
      || (current.subtitleStartMs ?? null) !== input.subtitleStartMs
      || (current.subtitleEndMs ?? null) !== input.subtitleEndMs
    ) return false;
    this.frameAttemptIds.delete(id);
    this.captures.set(id, {
      ...current,
      kind: "image",
      frameStatus: null,
      frameError: null,
      frameAttemptedAt: new Date(),
      objectKey: input.objectKey,
      originalFilename: input.originalFilename,
      mimeType: "image/webp",
      byteSize: input.byteSize,
      width: input.width,
      height: input.height,
      ocrStatus: "not_applicable",
      updatedAt: new Date(),
    });
    const frames = this.frames.get(id);
    if (frames) {
      this.frames.set(id, frames.map((frame) => frame.isPrimary ? {
        ...frame,
        objectKey: input.objectKey,
        originalFilename: input.originalFilename,
        mimeType: "image/webp",
        byteSize: input.byteSize,
        width: input.width,
        height: input.height,
      } : frame));
    }
    return true;
  }

  async failFrame(id: string, frameAttemptId: string, message: string): Promise<boolean> {
    const current = this.captures.get(id);
    if (
      !current
      || current.kind !== "moment"
      || current.frameStatus !== "processing"
      || this.frameAttemptIds.get(id) !== frameAttemptId
    ) return false;
    this.frameAttemptIds.delete(id);
    this.captures.set(id, {
      ...current,
      frameStatus: "failed",
      frameError: message.slice(0, 4_000),
      frameAttemptedAt: new Date(),
      updatedAt: new Date(),
    });
    return true;
  }
}

function toFrameRequest(capture: CaptureWithCuration, frameAttemptId: string | null): FrameRequest {
  return {
    id: capture.id,
    sourceUrl: capture.sourceUrl,
    sourceTitle: capture.sourceTitle,
    sourceDetail: capture.sourceDetail,
    contextText: capture.contextText,
    subtitleStartMs: capture.subtitleStartMs ?? null,
    subtitleEndMs: capture.subtitleEndMs ?? null,
    videoHeight: null,
    frameRequestedAt: capture.frameRequestedAt,
    frameAttemptId,
  };
}

function matchesContextSearch(capture: CaptureWithCuration, query: string | undefined): boolean {
  const tokens = captureSearchTokens(query);
  if (tokens.length === 0) return true;
  const context = capture.contextText?.toLocaleLowerCase("en-US") ?? "";
  const text = capture.kind === "text" ? capture.textContent?.toLocaleLowerCase("en-US") ?? "" : "";
  return tokens.every((token) => {
    const needle = token.toLocaleLowerCase("en-US");
    return context.includes(needle) || text.includes(needle);
  });
}

function compareCapturesDescending(first: CaptureWithCuration, second: CaptureWithCuration): number {
  const timeDifference = second.uploadedAt.getTime() - first.uploadedAt.getTime();
  return timeDifference || second.id.localeCompare(first.id);
}

function hashSeededRank(seed: string, id: string): number {
  let hash = 2166136261;
  const input = `${seed}:${id}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash += hash << 13;
  hash ^= hash >>> 7;
  hash += hash << 3;
  hash ^= hash >>> 17;
  hash += hash << 5;
  return hash >>> 0;
}

function compareCaptures(first: CaptureWithCuration, second: CaptureWithCuration, sort: string, seed: string | undefined, isSession: boolean): number {
  if (sort === "random" && seed) {
    return hashSeededRank(seed, first.id) - hashSeededRank(seed, second.id) || first.id.localeCompare(second.id);
  }
  if (!isSession && sort === "default") {
    const firstGroup = first.batchCreatedAt?.getTime() ?? first.uploadedAt.getTime();
    const secondGroup = second.batchCreatedAt?.getTime() ?? second.uploadedAt.getTime();
    if (firstGroup !== secondGroup) return secondGroup - firstGroup;
    const firstBatchId = first.uploadBatchId ?? null;
    const secondBatchId = second.uploadBatchId ?? null;
    if (firstBatchId !== secondBatchId) {
      if (firstBatchId === null) return 1;
      if (secondBatchId === null) return -1;
      return firstBatchId < secondBatchId ? -1 : 1;
    }
    const position = (first.batchPosition ?? -1) - (second.batchPosition ?? -1);
    if (position !== 0) return position;
    return second.uploadedAt.getTime() - first.uploadedAt.getTime() || second.id.localeCompare(first.id);
  }
  if (isSession) {
    if (sort === "newest") {
      const firstBatch = first.batchCreatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
      const secondBatch = second.batchCreatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
      const firstNull = first.batchCreatedAt ? 1 : 0;
      const secondNull = second.batchCreatedAt ? 1 : 0;
      if (firstNull !== secondNull) return firstNull - secondNull;
      if (firstBatch !== secondBatch) return secondBatch - firstBatch;
      const position = (second.batchPosition ?? -1) - (first.batchPosition ?? -1);
      if (position !== 0) return position;
      return second.uploadedAt.getTime() - first.uploadedAt.getTime() || second.id.localeCompare(first.id);
    }
    const firstBatch = first.batchCreatedAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const secondBatch = second.batchCreatedAt?.getTime() ?? Number.POSITIVE_INFINITY;
    if (firstBatch !== secondBatch) return firstBatch - secondBatch;
    const position = (first.batchPosition ?? -1) - (second.batchPosition ?? -1);
    if (position !== 0) return position;
    return first.uploadedAt.getTime() - second.uploadedAt.getTime() || first.id.localeCompare(second.id);
  }
  if (sort === "oldest") {
    return first.uploadedAt.getTime() - second.uploadedAt.getTime() || first.id.localeCompare(second.id);
  }
  return compareCapturesDescending(first, second);
}

function isAfterCursor(capture: CaptureWithCuration, cursor: CaptureCursor, sort: string, isSession: boolean, seed: string | undefined): boolean {
  if (sort === "random" && seed) {
    const rank = hashSeededRank(seed, capture.id);
    const cursorRank = hashSeededRank(seed, cursor.id);
    return rank > cursorRank || (rank === cursorRank && capture.id > cursor.id);
  }
  if (!isSession && sort === "default") {
    const captureGroup = capture.batchCreatedAt?.getTime() ?? capture.uploadedAt.getTime();
    const cursorGroup = cursor.batchCreatedAt?.getTime() ?? cursor.uploadedAt.getTime();
    if (captureGroup !== cursorGroup) return captureGroup < cursorGroup;
    const captureBatchId = capture.uploadBatchId ?? null;
    const cursorBatchId = cursor.uploadBatchId ?? null;
    if (captureBatchId !== cursorBatchId) {
      if (cursorBatchId === null) return false;
      if (captureBatchId === null) return true;
      return captureBatchId > cursorBatchId;
    }
    const position = (capture.batchPosition ?? -1) - (cursor.batchPosition ?? -1);
    if (position !== 0) return position > 0;
    if (capture.uploadedAt.getTime() !== cursor.uploadedAt.getTime()) return capture.uploadedAt < cursor.uploadedAt;
    return capture.id < cursor.id;
  }
  if (isSession) {
    if (sort === "newest") {
      if (cursor.batchCreatedAt !== undefined) {
        const captureBatch = capture.batchCreatedAt?.getTime();
        const cursorBatch = cursor.batchCreatedAt.getTime();
        if (capture.batchCreatedAt && captureBatch !== cursorBatch) return captureBatch! < cursorBatch;
        if (capture.batchCreatedAt && captureBatch === cursorBatch) {
          const position = (capture.batchPosition ?? -1) - (cursor.batchPosition ?? -1);
          if (position !== 0) return position < 0;
          return capture.id < cursor.id;
        }
        return false;
      }
      if (!capture.batchCreatedAt) {
        return capture.uploadedAt < cursor.uploadedAt ||
          (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id < cursor.id);
      }
      return true;
    }
    if (cursor.batchCreatedAt !== undefined) {
      const captureBatch = capture.batchCreatedAt?.getTime();
      const cursorBatch = cursor.batchCreatedAt.getTime();
      if (!capture.batchCreatedAt) return true;
      if (captureBatch !== cursorBatch) return captureBatch! > cursorBatch;
      const position = (capture.batchPosition ?? -1) - (cursor.batchPosition ?? -1);
      if (position !== 0) return position > 0;
      return capture.id > cursor.id;
    }
    if (capture.batchCreatedAt) return false;
    return capture.uploadedAt > cursor.uploadedAt ||
      (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id > cursor.id);
  }
  if (sort === "oldest") {
    return capture.uploadedAt > cursor.uploadedAt ||
      (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id > cursor.id);
  }
  return capture.uploadedAt < cursor.uploadedAt ||
    (capture.uploadedAt.getTime() === cursor.uploadedAt.getTime() && capture.id < cursor.id);
}

function withEmptyCuration(capture: CaptureRecord, input: NewCapture): CaptureWithCuration {
  return {
    ...capture,
    frameStatus: null,
    frameRequestedAt: null,
    frameAttemptedAt: null,
    frameError: null,
    contextText: null,
    contextSource: null,
    ocrStatus: capture.kind === "text" ? "not_applicable" : capture.pdfPageNumber != null ? "skipped" : "pending",
    pdfPageNumber: capture.pdfPageNumber ?? input.pdfPageNumber ?? null,
    pdfPageCount: capture.pdfPageCount ?? input.pdfPageCount ?? null,
    pdfDocumentName: capture.pdfDocumentName ?? input.pdfDocumentName ?? null,
    pdfPageText: capture.pdfPageText ?? input.pdfPageText ?? null,
    pdfTextSpans: capture.pdfTextSpans ?? input.pdfTextSpans ?? null,
    ocrText: null,
    ocrConfidence: null,
    ocrWeakWords: null,
    ocrAttemptedAt: null,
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
    uploadBatchId: capture.uploadBatchId ?? null,
    batchCreatedAt: null,
    batchPosition: capture.batchPosition ?? null,
    sourceOverrides: { sourceType: input.sourceType ?? null, sourceTitle: input.sourceTitle ?? null, sourceDetail: null, sourceUrl: input.sourceUrl ?? null, encounteredAt: null },
    frameCount: 0,
  };
}
