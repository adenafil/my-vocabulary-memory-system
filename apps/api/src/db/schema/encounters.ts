import { desc, sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { captureMedia, captures, captureThreadItems } from "./captures";
import { recognitionEnum } from "./enums";
import { terms } from "./terms";

export const encounters = pgTable(
  "encounters",
  {
    id: uuid("id").primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    /**
     * Set while an encounter belongs to a merged Capture but originated from
     * one of its source frames. Split uses it to put the encounter back.
     */
    captureMediaId: uuid("capture_media_id").references(() => captureMedia.id, { onDelete: "set null" }),
    /**
     * Paragraph inside the capture's Thread the term was linked from. Null
     * means a page-level term or a paragraph that was later deleted.
     */
    threadItemId: uuid("thread_item_id").references(() => captureThreadItems.id, { onDelete: "set null" }),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "restrict" }),
    surfaceForm: text("surface_form"),
    meaningInContext: text("meaning_in_context"),
    recognition: recognitionEnum("recognition").notNull().default("unknown"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("encounters_capture_id_idx").on(table.captureId),
    index("encounters_capture_media_id_idx").on(table.captureMediaId),
    index("encounters_thread_item_id_idx").on(table.threadItemId),
    index("encounters_term_id_idx").on(table.termId),
    index("encounters_term_created_at_idx").on(table.termId, table.createdAt),
    index("encounters_term_rated_created_at_idx")
      .on(table.termId, desc(table.createdAt), desc(table.id))
      .where(sql`${table.recognition} is not null`),
    index("encounters_created_at_idx").on(table.createdAt),
    index("encounters_surface_form_idx").on(table.surfaceForm),
  ],
);
