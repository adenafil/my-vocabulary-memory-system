import type { Database } from "../../db/client";
import { captures, captureSessions, encounters, terms, users } from "../../db/schema";

export type ExportDump = {
  version: 1;
  exportedAt: string;
  captureSessions: Array<typeof captureSessions.$inferSelect>;
  captures: Array<typeof captures.$inferSelect>;
  terms: Array<typeof terms.$inferSelect>;
  encounters: Array<typeof encounters.$inferSelect>;
  preferences: {
    defaultWorkspace: string | null;
    reviewDailyGoal: number | null;
    reviewIntervalDays: number | null;
    aiPromptMcpName: string | null;
    aiPromptUseMcp: boolean | null;
  };
};

export interface ExportRepository {
  dump(): Promise<ExportDump>;
}

export class DrizzleExportRepository implements ExportRepository {
  constructor(private readonly db: Database) {}

  async dump(): Promise<ExportDump> {
    const [sessions, captureRows, termRows, encounterRows, preferenceRows] = await Promise.all([
      this.db.select().from(captureSessions),
      this.db.select().from(captures),
      this.db.select().from(terms),
      this.db.select().from(encounters),
      this.db
        .select({
          defaultWorkspace: users.defaultWorkspace,
          reviewDailyGoal: users.reviewDailyGoal,
          reviewIntervalDays: users.reviewIntervalDays,
          aiPromptMcpName: users.aiPromptMcpName,
          aiPromptUseMcp: users.aiPromptUseMcp,
        })
        .from(users)
        .limit(1),
    ]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      captureSessions: sessions,
      captures: captureRows,
      terms: termRows,
      encounters: encounterRows,
      preferences: {
        defaultWorkspace: preferenceRows[0]?.defaultWorkspace ?? null,
        reviewDailyGoal: preferenceRows[0]?.reviewDailyGoal ?? null,
        reviewIntervalDays: preferenceRows[0]?.reviewIntervalDays ?? null,
        aiPromptMcpName: preferenceRows[0]?.aiPromptMcpName ?? null,
        aiPromptUseMcp: preferenceRows[0]?.aiPromptUseMcp ?? null,
      },
    };
  }
}
