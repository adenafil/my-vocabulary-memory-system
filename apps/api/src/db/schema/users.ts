import { pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const defaultWorkspaceValues = ["sessions", "inbox"] as const;
export const defaultWorkspaceEnum = pgEnum("default_workspace", defaultWorkspaceValues);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    defaultWorkspace: defaultWorkspaceEnum("default_workspace").notNull().default("sessions"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_username_unique").on(table.username)],
);
