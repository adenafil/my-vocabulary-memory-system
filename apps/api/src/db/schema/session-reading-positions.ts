import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { captureSessions } from "./capture-sessions";
import { encounters } from "./encounters";

/**
 * The last reading position a Session terms list restored to, one row per
 * session and sort. Cascade deletes clear the marker with its session or
 * encounter, so a saved id never points at a deleted row.
 */
export const sessionReadingPositions = pgTable(
  "session_reading_positions",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => captureSessions.id, { onDelete: "cascade" }),
    sort: text("sort").notNull(),
    encounterId: uuid("encounter_id")
      .notNull()
      .references(() => encounters.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.sort] }),
    check("session_reading_positions_sort_check", sql`${table.sort} in ('recent', 'alpha')`),
    index("session_reading_positions_encounter_id_idx").on(table.encounterId),
  ],
);
