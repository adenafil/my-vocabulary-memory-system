import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  captureSessions,
  captureUploadBatches,
  captures,
  subtitleCueStatusValues,
  subtitleCues,
  subtitleImports,
  subtitleImportStatusValues,
} from "../../db/schema";

export type SubtitleImportStatus = (typeof subtitleImportStatusValues)[number];
export type SubtitleCueStatus = (typeof subtitleCueStatusValues)[number];
export type SubtitleImportRecord = typeof subtitleImports.$inferSelect;
export type SubtitleImportView = SubtitleImportRecord & { sessionName: string | null };

export type NewSubtitleCue = {
  id: string;
  position: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type CreateSubtitleImportInput = {
  id: string;
  captureSessionId: string | null;
  uploadBatchId: string;
  originalFilename: string;
  cues: NewSubtitleCue[];
};

export type ImportCueResult =
  | { status: "imported"; cueId: string; importedCues: number; totalCues: number }
  | { status: "completed" }
  | { status: "inactive" }
  | { status: "failed"; message: string };

export interface SubtitleImportRepository {
  create(input: CreateSubtitleImportInput): Promise<SubtitleImportRecord>;
  findById(id: string): Promise<SubtitleImportView | null>;
  listActive(input?: { captureSessionId?: string }): Promise<SubtitleImportView[]>;
  cancel(id: string): Promise<SubtitleImportView | null>;
  findNextActive(): Promise<SubtitleImportRecord | null>;
  markProcessing(id: string): Promise<void>;
  importNextCue(id: string): Promise<ImportCueResult>;
  markFailed(id: string, message: string): Promise<void>;
}

const importViewSelection = {
  id: subtitleImports.id,
  captureSessionId: subtitleImports.captureSessionId,
  uploadBatchId: subtitleImports.uploadBatchId,
  originalFilename: subtitleImports.originalFilename,
  status: subtitleImports.status,
  totalCues: subtitleImports.totalCues,
  importedCues: subtitleImports.importedCues,
  errorMessage: subtitleImports.errorMessage,
  createdAt: subtitleImports.createdAt,
  updatedAt: subtitleImports.updatedAt,
  completedAt: subtitleImports.completedAt,
  sessionName: captureSessions.name,
};

export class DrizzleSubtitleImportRepository implements SubtitleImportRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateSubtitleImportInput): Promise<SubtitleImportRecord> {
    return this.db.transaction(async (tx) => {
      await tx.insert(captureUploadBatches).values({
        id: input.uploadBatchId,
        captureSessionId: input.captureSessionId,
        expectedCount: input.cues.length,
      });

      const [created] = await tx
        .insert(subtitleImports)
        .values({
          id: input.id,
          captureSessionId: input.captureSessionId,
          uploadBatchId: input.uploadBatchId,
          originalFilename: input.originalFilename,
          totalCues: input.cues.length,
        })
        .returning();
      if (!created) throw new Error("Subtitle import insert did not return a row.");

      // Keep parameter counts below PostgreSQL's statement limit for very
      // large subtitle files while retaining one transaction for the import.
      for (let index = 0; index < input.cues.length; index += 500) {
        const chunk = input.cues.slice(index, index + 500);
        await tx.insert(subtitleCues).values(chunk.map((cue) => ({
          id: cue.id,
          subtitleImportId: input.id,
          position: cue.position,
          startMs: cue.startMs,
          endMs: cue.endMs,
          text: cue.text,
        })));
      }

      return created;
    });
  }

  async findById(id: string): Promise<SubtitleImportView | null> {
    const [record] = await this.db
      .select(importViewSelection)
      .from(subtitleImports)
      .leftJoin(captureSessions, eq(subtitleImports.captureSessionId, captureSessions.id))
      .where(eq(subtitleImports.id, id))
      .limit(1);
    return record ?? null;
  }

  async listActive(input?: { captureSessionId?: string }): Promise<SubtitleImportView[]> {
    return this.db
      .select(importViewSelection)
      .from(subtitleImports)
      .leftJoin(captureSessions, eq(subtitleImports.captureSessionId, captureSessions.id))
      .where(and(
        inArray(subtitleImports.status, ["queued", "processing"]),
        input?.captureSessionId ? eq(subtitleImports.captureSessionId, input.captureSessionId) : undefined,
      ))
      .orderBy(asc(subtitleImports.createdAt), asc(subtitleImports.id));
  }

  async cancel(id: string): Promise<SubtitleImportView | null> {
    await this.db
      .update(subtitleImports)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(and(
        eq(subtitleImports.id, id),
        inArray(subtitleImports.status, ["queued", "processing"]),
      ));
    return this.findById(id);
  }

  async findNextActive(): Promise<SubtitleImportRecord | null> {
    const [record] = await this.db
      .select()
      .from(subtitleImports)
      .where(inArray(subtitleImports.status, ["queued", "processing"]))
      .orderBy(asc(subtitleImports.createdAt), asc(subtitleImports.id))
      .limit(1);
    return record ?? null;
  }

  async markProcessing(id: string): Promise<void> {
    await this.db
      .update(subtitleImports)
      .set({ status: "processing", updatedAt: new Date() })
      .where(and(eq(subtitleImports.id, id), eq(subtitleImports.status, "queued")));
  }

  async importNextCue(id: string): Promise<ImportCueResult> {
    return this.db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(subtitleImports)
        .where(eq(subtitleImports.id, id))
        .for("update")
        .limit(1);
      if (!record || (record.status !== "queued" && record.status !== "processing")) {
        return { status: "inactive" };
      }

      const [cue] = await tx
        .select()
        .from(subtitleCues)
        .where(and(eq(subtitleCues.subtitleImportId, id), eq(subtitleCues.status, "pending")))
        .orderBy(asc(subtitleCues.position))
        .for("update")
        .limit(1);

      if (!cue) {
        if (record.importedCues >= record.totalCues) {
          await tx
            .update(subtitleImports)
            .set({ status: "completed", completedAt: record.completedAt ?? new Date(), updatedAt: new Date() })
            .where(eq(subtitleImports.id, id));
          return { status: "completed" };
        }
        const message = "Subtitle import has no pending cues but is incomplete.";
        await tx
          .update(subtitleImports)
          .set({ status: "failed", errorMessage: message, updatedAt: new Date() })
          .where(eq(subtitleImports.id, id));
        return { status: "failed", message };
      }

      await tx
        .insert(captures)
        .values({
          id: cue.id,
          captureSessionId: record.captureSessionId,
          uploadBatchId: record.uploadBatchId,
          batchPosition: cue.position,
          kind: "text",
          textContent: cue.text,
          subtitleStartMs: cue.startMs,
          subtitleEndMs: cue.endMs,
          objectKey: null,
          originalFilename: null,
          mimeType: null,
          byteSize: null,
          width: null,
          height: null,
          mediaVersion: 1,
          contentHash: null,
          ocrStatus: "not_applicable",
        })
        .onConflictDoNothing({ target: captures.id });

      const [imported] = await tx
        .update(subtitleCues)
        .set({ status: "imported", importedAt: new Date() })
        .where(and(eq(subtitleCues.id, cue.id), eq(subtitleCues.status, "pending")))
        .returning({ id: subtitleCues.id });
      if (!imported) return { status: "inactive" };

      const importedCues = record.importedCues + 1;
      const completed = importedCues >= record.totalCues;
      await tx
        .update(subtitleImports)
        .set({
          importedCues,
          status: completed ? "completed" : "processing",
          completedAt: completed ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(subtitleImports.id, id));

      return { status: "imported", cueId: cue.id, importedCues, totalCues: record.totalCues };
    });
  }

  async markFailed(id: string, message: string): Promise<void> {
    await this.db
      .update(subtitleImports)
      .set({ status: "failed", errorMessage: message, updatedAt: new Date() })
      .where(eq(subtitleImports.id, id));
  }
}
