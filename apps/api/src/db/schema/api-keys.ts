import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { apiKeyScopeEnum } from "./enums";
import { users } from "./users";

/**
 * A personal access token for non-browser clients (the Termux importer). Only
 * the SHA-256 hash is stored; the token itself is shown once at creation.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** First characters of the token, so the owner can tell keys apart. */
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    scopes: apiKeyScopeEnum("scopes")
      .array()
      .notNull()
      .default(sql`'{video_import}'::api_key_scope[]`),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("api_keys_token_hash_unique").on(table.tokenHash),
    index("api_keys_user_id_idx").on(table.userId),
    index("api_keys_prefix_idx").on(table.prefix),
  ],
);
