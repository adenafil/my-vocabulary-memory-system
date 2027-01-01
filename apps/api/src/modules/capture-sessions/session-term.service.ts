import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import { presignPublicFrames, resolveEncounterFrameId, type PublicCaptureFrame } from "../captures/capture-frames";
import type { CaptureRepository } from "../captures/capture.repository";
import type { CaptureSessionRepository } from "./capture-session.repository";
import { decodeSessionTermCursor, encodeSessionTermCursor } from "./session-term-cursor";
import type { SessionTermRepository, SessionTermRow, SessionTermSort } from "./session-term.repository";

function invalidCursor(message: string): AppError {
  return new AppError("VALIDATION_ERROR", "Request contains invalid fields.", 400, [
    { path: "cursor", message },
  ]);
}

function toEntry(row: SessionTermRow, imageUrl: string | null, frameId: string | null) {
  return {
    id: row.id,
    surfaceForm: row.surfaceForm,
    meaningInContext: row.meaningInContext,
    recognition: row.recognition,
    note: row.note,
    createdAt: row.createdAt,
    frameId,
    threadItem: row.threadItem,
    term: row.term,
    capture: {
      id: row.capture.id,
      status: row.capture.status,
      kind: row.capture.kind,
      textContent: row.capture.textContent,
      contextText: row.capture.contextText,
      translation: row.capture.translation,
      personalNote: row.capture.personalNote,
      sourceType: row.capture.sourceType,
      sourceTitle: row.capture.sourceTitle,
      sourceDetail: row.capture.sourceDetail,
      sourceUrl: row.capture.sourceUrl,
      subtitleStartMs: row.capture.subtitleStartMs,
      subtitleEndMs: row.capture.subtitleEndMs,
      encounteredAt: row.capture.encounteredAt,
      uploadedAt: row.capture.uploadedAt,
      curatedAt: row.capture.curatedAt,
      imageUrl,
    },
  };
}

/**
 * Lists the Terms a Session produced, one row per Encounter (a Term on a
 * Capture). Terms only exist once captures are curated, so this always spans
 * every capture status instead of following the capture grid filters.
 */
export class SessionTermService {
  constructor(
    private readonly sessions: Pick<CaptureSessionRepository, "findById">,
    private readonly repository: SessionTermRepository,
    private readonly storage: Pick<ObjectStorage, "createTemporaryReadUrl">,
    private readonly temporaryUrlTtlSeconds: number,
    private readonly captures: Pick<CaptureRepository, "listFramesByCaptureIds">,
  ) {}

  private async requireSession(sessionId: string) {
    if (!(await this.sessions.findById(sessionId))) {
      throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    }
  }

  async getReadingPosition(input: { sessionId: string; sort: SessionTermSort }) {
    await this.requireSession(input.sessionId);
    return this.repository.getReadingPosition(input);
  }

  async saveReadingPosition(input: { sessionId: string; sort: SessionTermSort; encounterId: string }) {
    await this.requireSession(input.sessionId);
    if (!(await this.repository.encounterInSession(input))) {
      throw new AppError("ENCOUNTER_NOT_FOUND", "Encounter was not found.", 404);
    }
    return this.repository.saveReadingPosition(input);
  }

  async getSort(input: { sessionId: string }) {
    await this.requireSession(input.sessionId);
    return this.repository.getSort(input);
  }

  async saveSort(input: { sessionId: string; sort: SessionTermSort }) {
    await this.requireSession(input.sessionId);
    return this.repository.saveSort(input);
  }

  async list(input: {
    sessionId: string;
    sort: SessionTermSort;
    limit: number;
    cursor?: string | undefined;
    query?: string | undefined;
  }) {
    await this.requireSession(input.sessionId);

    const query = input.query?.trim() || undefined;
    const cursor = input.cursor ? decodeSessionTermCursor(input.cursor) : undefined;
    if (cursor) {
      // A cursor carries the search and sort it was issued for. Reusing it
      // after either changes would skip rows or replay the wrong page.
      if (cursor.sort !== input.sort) throw invalidCursor("Cursor does not match this sort.");
      if (cursor.query !== query) throw invalidCursor("Cursor does not match this search.");
    }

    const rows = await this.repository.list({
      sessionId: input.sessionId,
      sort: input.sort,
      limit: input.limit + 1,
      ...(cursor ? { cursor } : {}),
      ...(query ? { query } : {}),
    });
    const hasMore = rows.length > input.limit;
    const page = hasMore ? rows.slice(0, input.limit) : rows;
    const last = page.at(-1);

    // One presigned URL per distinct capture and one bulk frame query keep
    // merged image rows on the same frame data as Term detail and Review.
    const capturesById = new Map(page.map((row) => [row.capture.id, row.capture]));
    const frameRows = await this.captures.listFramesByCaptureIds([...capturesById.keys()]);
    const views = new Map<string, { imageUrl: string | null; frames: PublicCaptureFrame[] }>();
    await Promise.all([...capturesById].map(async ([captureId, capture]) => {
      const imageUrl = capture.objectKey
        ? await this.storage.createTemporaryReadUrl(capture.objectKey, this.temporaryUrlTtlSeconds)
        : null;
      const rows = frameRows.get(captureId) ?? [];
      const frames = rows.length > 0 && capture.kind === "image"
        ? await presignPublicFrames({
          frames: rows,
          primaryImageUrl: imageUrl,
          storage: this.storage,
          temporaryUrlTtlSeconds: this.temporaryUrlTtlSeconds,
        })
        : [];
      views.set(captureId, { imageUrl, frames });
    }));

    return {
      entries: page.map((row) => {
        const view = views.get(row.capture.id)!;
        return toEntry(
          row,
          view.imageUrl,
          resolveEncounterFrameId({
            frames: view.frames,
            captureMediaId: row.captureMediaId,
            forms: [row.surfaceForm, row.term.canonicalForm],
            contextTexts: [row.threadItem?.text, row.capture.contextText],
          }),
        );
      }),
      framesByCapture: Object.fromEntries(
        [...views]
          .filter(([, view]) => view.frames.length > 0)
          .map(([captureId, view]) => [captureId, view.frames]),
      ),
      // Counts describe the filtered list, so they stay on the first page only.
      counts: cursor
        ? null
        : await this.repository.count({
          sessionId: input.sessionId,
          ...(query ? { query } : {}),
        }),
      nextCursor: hasMore && last
        ? encodeSessionTermCursor({
          sort: input.sort,
          ...(query ? { query } : {}),
          ...(input.sort === "alpha"
            ? {
              canonicalForm: last.term.canonicalForm,
              partOfSpeech: last.term.partOfSpeech,
              termId: last.term.id,
            }
            : {}),
          createdAt: last.createdAt,
          id: last.id,
        })
        : null,
    };
  }
}
