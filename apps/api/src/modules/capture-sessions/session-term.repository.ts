import { and, asc, desc, eq, gt, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "../../db/client";
import { captures, captureThreadItems, encounters, sessionReadingPositions, sessionTermSorts, terms } from "../../db/schema";
import { escapeLikePattern } from "../../lib/sql";
import type { ThreadItemSummary } from "../encounters/encounter.repository";
import type { SessionTermCursor } from "./session-term-cursor";

export type SessionTermSort = "recent" | "alpha";

/** One row is one Encounter: a Term on one Capture inside the Session. */
export type SessionTermRow = {
  id: string;
  surfaceForm: string | null;
  meaningInContext: string | null;
  recognition: typeof encounters.$inferSelect.recognition;
  note: string | null;
  createdAt: Date;
  captureMediaId: string | null;
  threadItem: ThreadItemSummary | null;
  term: Pick<typeof terms.$inferSelect, "id" | "canonicalForm" | "normalizedForm" | "partOfSpeech">;
  capture: Pick<
    typeof captures.$inferSelect,
    | "id" | "kind" | "status" | "textContent" | "contextText" | "objectKey"
    | "translation" | "personalNote"
    | "sourceType" | "sourceTitle" | "sourceDetail" | "sourceUrl"
    | "subtitleStartMs" | "subtitleEndMs" | "uploadedAt" | "encounteredAt" | "curatedAt"
  >;
};

export type SessionTermCounts = {
  termCount: number;
  encounterCount: number;
  captureCount: number;
};

export type SessionTermListInput = {
  sessionId: string;
  sort: SessionTermSort;
  limit: number;
  cursor?: SessionTermCursor | undefined;
  query?: string | undefined;
};

export type SessionReadingPosition = {
  encounterId: string;
  updatedAt: Date;
};

export interface SessionTermRepository {
  list(input: SessionTermListInput): Promise<SessionTermRow[]>;
  count(input: { sessionId: string; query?: string | undefined }): Promise<SessionTermCounts>;
  getReadingPosition(input: { sessionId: string; sort: SessionTermSort }): Promise<SessionReadingPosition | null>;
  saveReadingPosition(input: { sessionId: string; sort: SessionTermSort; encounterId: string }): Promise<SessionReadingPosition>;
  getSort(input: { sessionId: string }): Promise<SessionTermSort>;
  saveSort(input: { sessionId: string; sort: SessionTermSort }): Promise<SessionTermSort>;
  encounterInSession(input: { sessionId: string; encounterId: string }): Promise<boolean>;
}

const createdAtMs = sql<Date>`date_trunc('milliseconds', ${encounters.createdAt})`;

function searchCondition(query: string | undefined): SQL | undefined {
  if (!query) return undefined;
  const pattern = `%${escapeLikePattern(query)}%`;
  return or(
    ilike(terms.canonicalForm, pattern),
    ilike(terms.normalizedForm, pattern),
    ilike(encounters.surfaceForm, pattern),
    ilike(encounters.meaningInContext, pattern),
    ilike(encounters.note, pattern),
    ilike(captureThreadItems.text, pattern),
    ilike(captureThreadItems.translation, pattern),
  );
}

function cursorCondition(cursor: SessionTermCursor | undefined): SQL | undefined {
  if (!cursor) return undefined;
  if (cursor.sort === "alpha") {
    const { canonicalForm, partOfSpeech, termId, createdAt, id } = cursor;
    if (canonicalForm === undefined || partOfSpeech === undefined || termId === undefined) return undefined;
    const sameTerm = and(
      eq(terms.canonicalForm, canonicalForm),
      eq(terms.partOfSpeech, partOfSpeech),
      eq(terms.id, termId),
    );
    return or(
      gt(terms.canonicalForm, canonicalForm),
      and(eq(terms.canonicalForm, canonicalForm), gt(terms.partOfSpeech, partOfSpeech)),
      and(eq(terms.canonicalForm, canonicalForm), eq(terms.partOfSpeech, partOfSpeech), gt(terms.id, termId)),
      and(sameTerm, lt(createdAtMs, createdAt)),
      and(sameTerm, eq(createdAtMs, createdAt), lt(encounters.id, id)),
    );
  }
  return or(
    lt(createdAtMs, cursor.createdAt),
    and(eq(createdAtMs, cursor.createdAt), lt(encounters.id, cursor.id)),
  );
}

export class DrizzleSessionTermRepository implements SessionTermRepository {
  constructor(private readonly db: Database) {}

  async list(input: SessionTermListInput): Promise<SessionTermRow[]> {
    const orderBy = input.sort === "alpha"
      // Rows of the same term stay together; each term's captures run newest first.
      ? [asc(terms.canonicalForm), asc(terms.partOfSpeech), asc(terms.id), desc(createdAtMs), desc(encounters.id)]
      : [desc(createdAtMs), desc(encounters.id)];
    const rows = await this.db
      .select({
        id: encounters.id,
        surfaceForm: encounters.surfaceForm,
        meaningInContext: encounters.meaningInContext,
        recognition: encounters.recognition,
        note: encounters.note,
        createdAt: createdAtMs,
        captureMediaId: encounters.captureMediaId,
        threadItem: {
          id: captureThreadItems.id,
          position: captureThreadItems.position,
          text: captureThreadItems.text,
        },
        term: {
          id: terms.id,
          canonicalForm: terms.canonicalForm,
          normalizedForm: terms.normalizedForm,
          partOfSpeech: terms.partOfSpeech,
        },
        capture: {
          id: captures.id,
          kind: captures.kind,
          status: captures.status,
          textContent: captures.textContent,
          contextText: captures.contextText,
          objectKey: captures.objectKey,
          translation: captures.translation,
          personalNote: captures.personalNote,
          sourceType: captures.sourceType,
          sourceTitle: captures.sourceTitle,
          sourceDetail: captures.sourceDetail,
          sourceUrl: captures.sourceUrl,
          subtitleStartMs: captures.subtitleStartMs,
          subtitleEndMs: captures.subtitleEndMs,
          uploadedAt: captures.uploadedAt,
          encounteredAt: captures.encounteredAt,
          curatedAt: captures.curatedAt,
        },
      })
      .from(encounters)
      .innerJoin(terms, eq(encounters.termId, terms.id))
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .leftJoin(captureThreadItems, eq(encounters.threadItemId, captureThreadItems.id))
      .where(and(
        eq(captures.captureSessionId, input.sessionId),
        searchCondition(input.query),
        cursorCondition(input.cursor),
      ))
      .orderBy(...orderBy)
      .limit(input.limit);
    return rows.map(({ threadItem, ...row }) => ({
      ...row,
      threadItem: threadItem?.id && threadItem.position !== null && threadItem.text !== null
        ? { id: threadItem.id, position: threadItem.position, text: threadItem.text }
        : null,
    }));
  }

  async count(input: { sessionId: string; query?: string | undefined }): Promise<SessionTermCounts> {
    const [row] = await this.db
      .select({
        termCount: sql<number>`count(distinct ${encounters.termId})::int`,
        encounterCount: sql<number>`count(*)::int`,
        captureCount: sql<number>`count(distinct ${encounters.captureId})::int`,
      })
      .from(encounters)
      .innerJoin(terms, eq(encounters.termId, terms.id))
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .leftJoin(captureThreadItems, eq(encounters.threadItemId, captureThreadItems.id))
      .where(and(
        eq(captures.captureSessionId, input.sessionId),
        searchCondition(input.query),
      ));
    return {
      termCount: row?.termCount ?? 0,
      encounterCount: row?.encounterCount ?? 0,
      captureCount: row?.captureCount ?? 0,
    };
  }

  async getReadingPosition(input: { sessionId: string; sort: SessionTermSort }): Promise<SessionReadingPosition | null> {
    const [row] = await this.db
      .select({
        encounterId: sessionReadingPositions.encounterId,
        updatedAt: sessionReadingPositions.updatedAt,
      })
      .from(sessionReadingPositions)
      .where(and(
        eq(sessionReadingPositions.sessionId, input.sessionId),
        eq(sessionReadingPositions.sort, input.sort),
      ))
      .limit(1);
    return row ?? null;
  }

  async saveReadingPosition(input: { sessionId: string; sort: SessionTermSort; encounterId: string }): Promise<SessionReadingPosition> {
    const now = new Date();
    const [row] = await this.db
      .insert(sessionReadingPositions)
      .values({
        sessionId: input.sessionId,
        sort: input.sort,
        encounterId: input.encounterId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [sessionReadingPositions.sessionId, sessionReadingPositions.sort],
        set: { encounterId: input.encounterId, updatedAt: now },
      })
      .returning({
        encounterId: sessionReadingPositions.encounterId,
        updatedAt: sessionReadingPositions.updatedAt,
      });
    if (!row) throw new Error("Session reading position was not saved.");
    return row;
  }

  async getSort(input: { sessionId: string }): Promise<SessionTermSort> {
    const [row] = await this.db
      .select({ sort: sessionTermSorts.sort })
      .from(sessionTermSorts)
      .where(eq(sessionTermSorts.sessionId, input.sessionId))
      .limit(1);
    return row?.sort === "alpha" ? "alpha" : "recent";
  }

  async saveSort(input: { sessionId: string; sort: SessionTermSort }): Promise<SessionTermSort> {
    const now = new Date();
    const [row] = await this.db
      .insert(sessionTermSorts)
      .values({
        sessionId: input.sessionId,
        sort: input.sort,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: sessionTermSorts.sessionId,
        set: { sort: input.sort, updatedAt: now },
      })
      .returning({ sort: sessionTermSorts.sort });
    if (!row) throw new Error("Session terms sort was not saved.");
    return row.sort === "alpha" ? "alpha" : "recent";
  }

  async encounterInSession(input: { sessionId: string; encounterId: string }): Promise<boolean> {
    const [row] = await this.db
      .select({ id: encounters.id })
      .from(encounters)
      .innerJoin(captures, eq(encounters.captureId, captures.id))
      .where(and(
        eq(encounters.id, input.encounterId),
        eq(captures.captureSessionId, input.sessionId),
      ))
      .limit(1);
    return Boolean(row);
  }
}
