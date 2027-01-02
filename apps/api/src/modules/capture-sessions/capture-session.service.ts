import { AppError } from "../../http/errors";
import type { ObjectStorage } from "../../infrastructure/storage/object-storage";
import type { CaptureRepository } from "../captures/capture.repository";
import { deleteMediaObjects } from "../captures/media-deletion";
import { decodeSessionListCursor, encodeSessionListCursor } from "./capture-session-cursor";
import type { CaptureSessionInput, CaptureSessionRepository } from "./capture-session.repository";

export class CaptureSessionService {
  constructor(private readonly repository: CaptureSessionRepository, private readonly captures: CaptureRepository, private readonly storage: ObjectStorage) {}

  create(input: CaptureSessionInput) { return this.repository.create({ id: crypto.randomUUID(), ...input }); }
  async list(input: { limit: number; cursor?: string; query?: string }) {
    // Search answers a picker, not a page: a short relevance-ranked slice is
    // enough, so it deliberately has no cursor and never scans the archive.
    if (input.query) return { sessions: await this.repository.search(input.query, input.limit), nextCursor: null };
    const decoded = input.cursor ? decodeSessionListCursor(input.cursor) : undefined;
    const { sessions, hasMore } = await this.repository.list({ limit: input.limit, ...(decoded ? { cursor: decoded } : {}) });
    const last = sessions.at(-1);
    return { sessions, nextCursor: hasMore && last ? encodeSessionListCursor({ pinnedAt: last.pinnedAt, updatedAt: last.updatedAt, id: last.id }) : null };
  }
  async get(id: string) {
    const session = await this.repository.findById(id);
    if (!session) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    return session;
  }
  async update(id: string, input: Partial<CaptureSessionInput>) {
    const session = await this.repository.update(id, input);
    if (!session) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    return session;
  }
  async setPinned(id: string, pinned: boolean) {
    const session = await this.repository.setPinned(id, pinned ? new Date() : null);
    if (!session) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    return session;
  }
  async createUploadBatch(captureSessionId: string | null, expectedCount: number) {
    if (captureSessionId && !(await this.repository.findById(captureSessionId))) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    const id = crypto.randomUUID();
    await this.repository.createUploadBatch({ id, captureSessionId, expectedCount });
    return { id, captureSessionId, expectedCount };
  }
  async delete(id: string, disposition: "detach" | "delete") {
    const jobs = await this.repository.delete(id, disposition);
    if (!jobs) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "Session was not found.", 404);
    await deleteMediaObjects(jobs, { storage: this.storage, repository: this.captures });
  }
  async deleteMany(sessionIds: string[], disposition: "detach" | "delete") {
    const ids = [...new Set(sessionIds)];
    const jobs = await this.repository.deleteMany(ids, disposition);
    if (!jobs) throw new AppError("CAPTURE_SESSION_NOT_FOUND", "One or more sessions were not found.", 404);
    await deleteMediaObjects(jobs, { storage: this.storage, repository: this.captures });
    return { deletedCount: ids.length };
  }
}
