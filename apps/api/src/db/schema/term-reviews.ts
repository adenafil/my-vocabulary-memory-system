import { desc } from "drizzle-orm";
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { recognitionEnum } from "./enums";
import { encounters } from "./encounters";
import { terms } from "./terms";

export const termReviews = pgTable(
  "term_reviews",
  {
    id: uuid("id").primaryKey(),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
    encounterId: uuid("encounter_id").references(() => encounters.id, {
      onDelete: "set null",
    }),
    recognition: recognitionEnum("recognition").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("term_reviews_term_id_idx").on(table.termId),
    index("term_reviews_term_created_at_idx").on(table.termId, desc(table.createdAt), desc(table.id)),
    index("term_reviews_created_at_idx").on(table.createdAt),
  ],
);

export type TermReviewRecord = typeof termReviews.$inferSelect;
export type NewTermReview = typeof termReviews.$inferInsert;
