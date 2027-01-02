import { and, desc, eq, ilike, inArray, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captureMedia, captures, captureSessions, captureUploadBatches, mediaDeletionJobs } from "../../db/schema";
import { escapeLikePattern } from "../../lib/sql";
import type { SessionListCursor } from "./capture-session-cursor";

export type CaptureSessionInput = {
  name: string | null;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceDetail: string | null;
  sourceUrl: string | null;
  encounteredAt: Date | null;
};

export type CaptureSessionRecord = typeof captureSessions.$inferSelect;

export type CaptureSessionListItem = CaptureSessionRecord & { captureCount: number; inboxCount: number; inProgressCount: number; curatedCount: number; archivedCount: number };

export type CaptureSessionSearchItem = CaptureSessionRecord & { captureCount: number; inboxCount: number; inProgressCount: number; curatedCount: number; archivedCount: number };

export type CaptureSessionListInput = { limit: number; cursor?: SessionListCursor };

export interface CaptureSessionRepository {
  create(input: CaptureSessionInput & { id: string }): Promise<CaptureSessionRecord>;
  list(input: CaptureSessionListInput): Promise<{ sessions: CaptureSessionListItem[]; hasMore: boolean }>;
  search(query: string, limit: number): Promise<CaptureSessionSearchItem[]>;
  findById(id: string): Promise<CaptureSessionRecord | null>;
  update(id: string, input: Partial<CaptureSessionInput>): Promise<CaptureSessionRecord | null>;
  setPinned(id: string, pinnedAt: Date | null): Promise<CaptureSessionRecord | null>;
  createUploadBatch(input: { id: string; captureSessionId: string | null; expectedCount: number }): Promise<void>;
  findUploadBatch(id: string): Promise<{ id: string; captureSessionId: string | null; expectedCount: number } | null>;
  delete(id: string, disposition: "detach" | "delete"): Promise<Array<{ jobId: string; objectKey: string }> | null>;
  deleteMany(ids: string[], disposition: "detach" | "delete"): Promise<Array<{ jobId: string; objectKey: string }> | null>;
}

const sessionSelection = {
  id: captureSessions.id,
  name: captureSessions.name,
  sourceType: captureSessions.sourceType,
  sourceTitle: captureSessions.sourceTitle,
  sourceDetail: captureSessions.sourceDetail,
  sourceUrl: captureSessions.sourceUrl,
  encounteredAt: captureSessions.encounteredAt,
  pinnedAt: captureSessions.pinnedAt,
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

  async list({ limit, cursor }: CaptureSessionListInput) {
    // `updated_at` can hold microsecond precision (the column defaults to
    // now()), while the base64url cursor only round-trips milliseconds.
    // Truncate both sides so cursor comparisons use the exact values the
    // carried cursor has; otherwise pages overlap or skip rows. The id keeps
    // same-millisecond sessions from interleaving across page boundaries.
    // Pinned sessions sort first, and a null `pinned_at` means "not pinned",
    // so the unpinned tail uses the same updated-at cursor as before.
    const pinnedAtMs = sql<Date | null>`date_trunc('milliseconds', ${captureSessions.pinnedAt})`;
    const updatedAtMs = sql<Date>`date_trunc('milliseconds', ${captureSessions.updatedAt})`;
    const cursorCondition = (() => {
      if (!cursor) return undefined;
      const afterUpdated = or(
        sql`${updatedAtMs} < ${cursor.updatedAt}`,
        and(sql`${updatedAtMs} = ${cursor.updatedAt}`, lt(captureSessions.id, cursor.id)),
      );
      if (!cursor.pinnedAt) return and(sql`${pinnedAtMs} is null`, afterUpdated);
      return or(
        sql`${pinnedAtMs} is null`,
        sql`${pinnedAtMs} < ${cursor.pinnedAt}`,
        and(sql`${pinnedAtMs} = ${cursor.pinnedAt}`, afterUpdated),
      );
    })();
    const rows = await this.db.select({
      ...sessionSelection,
      captureCount: sql<number>`count(${captures.id})::int`,
      inboxCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'inbox')::int`,
      inProgressCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'in_progress')::int`,
      curatedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'curated')::int`,
      archivedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'archived')::int`,
    }).from(captureSessions).leftJoin(captures, eq(captures.captureSessionId, captureSessions.id)).where(cursorCondition).groupBy(captureSessions.id).orderBy(sql`${pinnedAtMs} desc nulls last`, desc(updatedAtMs), desc(captureSessions.id)).limit(limit + 1);
    const hasMore = rows.length > limit;
    return { sessions: hasMore ? rows.slice(0, limit) : rows, hasMore };
  }

  async search(query: string, limit: number): Promise<CaptureSessionSearchItem[]> {
    const escapedQuery = escapeLikePattern(query);
    const prefixPattern = `${escapedQuery}%`;
    const pattern = `%${escapedQuery}%`;
    // Name matches outrank source matches, and an exact name beats a prefix.
    const relevance = sql<number>`case
      when lower(${captureSessions.name}) = lower(${query}) then 0
      when ${ilike(captureSessions.name, prefixPattern)} then 1
      when ${ilike(captureSessions.name, pattern)} then 2
      else 3
    end`;
    return this.db
      .select({
        ...sessionSelection,
        captureCount: sql<number>`count(${captures.id})::int`,
        inboxCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'inbox')::int`,
        inProgressCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'in_progress')::int`,
        curatedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'curated')::int`,
        archivedCount: sql<number>`count(${captures.id}) filter (where ${captures.status} = 'archived')::int`,
      })
      .from(captureSessions)
      .leftJoin(captures, eq(captures.captureSessionId, captureSessions.id))
      .where(or(
        ilike(captureSessions.name, pattern),
        ilike(captureSessions.sourceTitle, pattern),
        ilike(captureSessions.sourceType, pattern),
        ilike(captureSessions.sourceDetail, pattern),
      ))
      .groupBy(captureSessions.id)
      .orderBy(relevance, desc(captureSessions.updatedAt), desc(captureSessions.id))
      .limit(limit);
  }

  async findById(id: string): Promise<CaptureSessionRecord | null> {
    const [record] = await this.db.select(sessionSelection).from(captureSessions).where(eq(captureSessions.id, id)).limit(1);
    return record ?? null;
  }

  async update(id: string, input: Partial<CaptureSessionInput>): Promise<CaptureSessionRecord | null> {
    const [record] = await this.db.update(captureSessions).set({ ...input, updatedAt: new Date() }).where(eq(captureSessions.id, id)).returning();
    return record ?? null;
  }

  async setPinned(id: string, pinnedAt: Date | null): Promise<CaptureSessionRecord | null> {
    const [record] = await this.db.update(captureSessions).set({ pinnedAt }).where(eq(captureSessions.id, id)).returning();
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
    return this.deleteMany([id], disposition);
  }

  async deleteMany(ids: string[], disposition: "detach" | "delete") {
    if (ids.length === 0) return [];
    return this.db.transaction(async (tx) => {
      const sessions = await tx.select({ id: captureSessions.id }).from(captureSessions).where(inArray(captureSessions.id, ids));
      if (sessions.length !== ids.length) return null;
      if (disposition === "detach") {
        const idList = sql.join(ids.map((id) => sql`${id}`), sql`, `);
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
          where captures.capture_session_id = capture_sessions.id
            and capture_sessions.id in (${idList})
        `);
        // Detaching keeps the captures, so their upload batches must outlive
        // the sessions too. The batch time and id are what preserve the
        // confirmed screenshot story order once the session link is gone.
        // Clear the session link first so the session delete below no longer
        // cascades to the batches.
        await tx.update(captureUploadBatches).set({ captureSessionId: null }).where(inArray(captureUploadBatches.captureSessionId, ids));
        await tx.delete(captureSessions).where(inArray(captureSessions.id, ids));
        return [];
      }
      const rows = await tx.select({ id: captures.id, objectKey: captures.objectKey }).from(captures).where(inArray(captures.captureSessionId, ids));
      const frameRows = rows.length > 0
        ? await tx.select({ objectKey: captureMedia.objectKey }).from(captureMedia).where(inArray(captureMedia.captureId, rows.map((row) => row.id)))
        : [];
      const objectKeys = [...new Set([...rows, ...frameRows].flatMap((row) => row.objectKey ? [row.objectKey] : []))];
      const jobs = objectKeys.map((objectKey) => ({ id: crypto.randomUUID(), objectKey }));
      if (jobs.length > 0) await tx.insert(mediaDeletionJobs).values(jobs);
      if (rows.length > 0) await tx.delete(captures).where(inArray(captures.id, rows.map((row) => row.id)));
      await tx.delete(captureSessions).where(inArray(captureSessions.id, ids));
      return jobs.map(({ id: jobId, objectKey }) => ({ jobId, objectKey }));
    });
  }

}
