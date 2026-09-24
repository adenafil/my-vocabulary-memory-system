import { bigint, integer, pgTable } from "drizzle-orm/pg-core";

/**
 * Singleton row (`id = 1`) bumped by database triggers on every
 * terms/encounters write. Terms pagination cursors carry the revision they
 * were issued at; a mismatch means the list changed mid-traversal.
 */
export const termListState = pgTable("term_list_state", {
  id: integer("id").primaryKey(),
  revision: bigint("revision", { mode: "number" }).notNull().default(0),
});
