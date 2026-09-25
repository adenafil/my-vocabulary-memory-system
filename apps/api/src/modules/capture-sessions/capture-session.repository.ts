import { desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureSessions, captureUploadBatches, mediaDeletionJobs } from "../../db/schema";

export type CaptureSessionInput = {
  name: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
};

export type CaptureSessionRecord = typeof captureSessions.$inferSelect;

export interface CaptureSessionRepository {
  create(input: CaptureSessionInput & { id: string }): Promise<CaptureSessionRecord>;
  list(): Promise<Array<CaptureSessionRecord & { captureCount: number; inboxCount: number; inProgressCount: number; curatedCount: number; archivedCount: number }>>;
  findById(id: string): Promise<CaptureSessionRecord | null>;
  update(id: string, input: Partial<CaptureSessionInput>): Promise<CaptureSessionRecord | null>;
  createUploadBatch(input: { id: string; captureSessionId: string | null; expectedCount: number }): Promise<void>;
  findUploadBatch(id: string): Promise<{ id: string; captureSessionId: string | null; expectedCount: number } | null>;
  delete(id: string, disposition: "detach" | "delete"): Promise<Array<{ jobId: string; objectKey: string }> | null>;
}

const sessionSelection = {
  id: captureSessions.id,
  name: captureSessions.name,
  sourceType: captureSessions.sourceType,
  sourceTitle: captureSessions.sourceTitle,
  sourceDetail: captureSessions.sourceDetail,
  sourceUrl: captureSessions.sourceUrl,
  encounteredAt: captureSessions.encounteredAt,
  createdAt: captureSessions.createdAt,
  updatedAt: captureSessions.updatedAt,
};

export class DrizzleCaptureSessionRepository implements CaptureSessionRepository {
  constructor(private readonly db: Database) {}

  async create(input: CaptureSessionInput & { id: string }): Promise<CaptureSessionRecord> {
    const [record] = await this.db.insert(captureSessions).values(input).returning();
    if (!record) throw new Error("Capture Session insert did not return a record.");
    return record;
  }

  async list() {
    const rows = await this.db.select({
      ...sessionSelection,
      captureCount: sql<number>`count(${captures.id})::int`,
      inboxCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'inbox')::int`,
      inProgressCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'in_progress')::int`,
      curatedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'curated')::int`,
      archivedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'archived')::int`,
    }).from(captureSessions).leftJoin(captures, eq(captures.captureSessionId, captureSessions.id)).groupBy(captureSessions.id).orderBy(desc(captureSessions.updatedAt), desc(captureSessions.id));
    return rows;
  }

  async findById(id: string): Promise<CaptureSessionRecord | null> {
    const [record] = await this.db.select(sessionSelection).from(captureSessions).where(eq(captureSessions.id, id)).limit(1);
    return record ?? null;
  }

  async update(id: string, input: Partial<CaptureSessionInput>): Promise<CaptureSessionRecord | null> {
    const [record] = await this.db.update(captureSessions).set({ ...input, updatedAt: new Date() }).where(eq(captureSessions.id, id)).returning();
    return record ?? null;
  }

  async createUploadBatch(input: { id: string; captureSessionId: string | null; expectedCount: number }): Promise<void> {
    await this.db.insert(captureUploadBatches).values(input);
  }

  async findUploadBatch(id: string) {
    const [record] = await this.db.select({ id: captureUploadBatches.id, captureSessionId: captureUploadBatches.captureSessionId, expectedCount: captureUploadBatches.expectedCount }).from(captureUploadBatches).where(eq(captureUploadBatches.id, id)).limit(1);
    return record ?? null;
  }

  async delete(id: string, disposition: "detach" | "delete") {
    return this.db.transaction(async (tx) => {
      const [session] = await tx.select({ id: captureSessions.id }).from(captureSessions).where(eq(captureSessions.id, id)).limit(1);
      if (!session) return null;
      if (disposition === "detach") {
        await tx.execute(sql`
          update captures set
            source_type = coalesce(captures.source_type, ${captureSessions.sourceType}),
            source_title = coalesce(captures.source_title, ${captureSessions.sourceTitle}),
            source_detail = coalesce(captures.source_detail, ${captureSessions.sourceDetail}),
            source_url = coalesce(captures.source_url, ${captureSessions.sourceUrl}),
            encountered_at = coalesce(captures.encountered_at, ${captureSessions.encounteredAt}),
            capture_session_id = null,
            updated_at = now()
          from capture_sessions
          where captures.capture_session_id = capture_sessions.id and capture_sessions.id = ${id}
        `);
        // Detaching keeps the captures, so their upload batches must outlive
        // the session too. The batch time and id are what preserve the
        // confirmed screenshot story order once the session link is gone.
        // Clear the session link first so the session delete below no longer
        // cascades to the batches.
        await tx.execute(sql`
          update capture_upload_batches set capture_session_id = null
          where capture_session_id = ${id}
        `);
        await tx.delete(captureSessions).where(eq(captureSessions.id, id));
        return [];
      }
      const rows = await tx.select({ id: captures.id, objectKey: captures.objectKey, thumbnailObjectKey: captures.thumbnailObjectKey }).from(captures).where(eq(captures.captureSessionId, id));
      const jobs = rows.flatMap((row) => [row.objectKey, row.thumbnailObjectKey].filter((key): key is string => Boolean(key)).map((objectKey) => ({ id: crypto.randomUUID(), objectKey })));
      if (jobs.length > 0) await tx.insert(mediaDeletionJobs).values(jobs);
      if (rows.length > 0) await tx.delete(captures).where(inArray(captures.id, rows.map((row) => row.id)));
      await tx.delete(captureSessions).where(eq(captureSessions.id, id));
      return jobs.map(({ id: jobId, objectKey }) => ({ jobId, objectKey }));
    });
  }

}
