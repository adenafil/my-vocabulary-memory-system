import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const terms = pgTable(
  "terms",
  {
    id: uuid("id").primaryKey(),
    canonicalForm: text("canonical_form").notNull(),
    normalizedForm: text("normalized_form").notNull(),
    partOfSpeech: text("part_of_speech"),
    generalNote: text("general_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("terms_normalized_form_unique").on(table.normalizedForm)],
);

export function normalizeTerm(term: string): string {
  return term.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}
