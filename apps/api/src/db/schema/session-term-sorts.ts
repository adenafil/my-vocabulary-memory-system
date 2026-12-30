import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { captureSessions } from "./capture-sessions";

/**
 * The last sort a Session terms list was viewed with. One row per Session; a
 * missing row means the default "recent". Cascade deletes clear it with its
 * Session.
 */
export const sessionTermSorts = pgTable(
  "session_term_sorts",
  {
    sessionId: uuid("session_id")
      .primaryKey()
      .references(() => captureSessions.id, { onDelete: "cascade" }),
    sort: text("sort").notNull().default("recent"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("session_term_sorts_sort_check", sql`${table.sort} in ('recent', 'alpha')`),
  ],
);
