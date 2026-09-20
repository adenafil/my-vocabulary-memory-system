import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const terms = pgTable(
  "terms",
  {
    id: uuid("id").primaryKey(),
    canonicalForm: text("canonical_form").notNull(),
    normalizedForm: text("normalized_form").notNull(),
    partOfSpeech: text("part_of_speech").notNull().default(""),
    generalNote: text("general_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("terms_normalized_form_pos_unique").on(table.normalizedForm, table.partOfSpeech), index("terms_created_at_idx").on(table.createdAt)],
);

export function normalizeTerm(term: string): string {
  return term.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

export function normalizePartOfSpeech(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").trim().toLocaleLowerCase("en-US");
}
