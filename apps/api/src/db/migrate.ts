import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import type { Database } from "./client";

const MIGRATIONS_SCHEMA = "drizzle";
const MIGRATIONS_TABLE = "__drizzle_migrations";

type Migration = ReturnType<typeof readMigrationFiles>[number];
type AppliedMigration = {
  created_at: number | string;
};

/**
 * Applies migrations in batches instead of wrapping every pending migration in
 * one transaction like Drizzle's stock migrator.
 *
 * PostgreSQL cannot use a new enum value in the transaction that added it, so
 * the batch after an `ALTER TYPE ... ADD VALUE` migration must start fresh.
 * Splitting the files alone is not enough: the stock migrator would still run
 * both in the same transaction. Migrations without enum additions keep sharing
 * a transaction, so a fresh database is still migrated quickly.
 */
export async function runMigrations(db: Database): Promise<void> {
  const migrations = readMigrationFiles({
    migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
  });

  await db.execute(sql.raw(`CREATE SCHEMA IF NOT EXISTS "${MIGRATIONS_SCHEMA}"`));
  await db.execute(sql.raw(
    `CREATE TABLE IF NOT EXISTS "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" `
    + `(id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint NOT NULL)`,
  ));

  const rows = await db.execute(sql.raw(
    `SELECT created_at FROM "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" `
    + `ORDER BY created_at DESC LIMIT 1`,
  )) as unknown as AppliedMigration[];
  const lastApplied = rows[0] ? Number(rows[0].created_at) : null;

  const pending = migrations.filter((migration) =>
    lastApplied === null || migration.folderMillis > lastApplied
  );
  const batches: Migration[][] = [];
  let batch: Migration[] = [];
  for (const migration of pending) {
    batch.push(migration);
    if (addsEnumValue(migration)) {
      batches.push(batch);
      batch = [];
    }
  }
  if (batch.length > 0) batches.push(batch);

  for (const migrationsInBatch of batches) {
    await db.transaction(async (tx) => {
      for (const migration of migrationsInBatch) {
        for (const statement of migration.sql) {
          if (statement.trim()) await tx.execute(sql.raw(statement));
        }
        await tx.execute(sql.raw(
          `INSERT INTO "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}" ("hash", "created_at") `
          + `VALUES ('${migration.hash}', ${migration.folderMillis})`,
        ));
      }
    });
  }
}

function addsEnumValue(migration: Migration): boolean {
  return migration.sql.some((statement) =>
    /ALTER\s+TYPE\b[\s\S]*?\bADD\s+VALUE\b/i.test(statement)
  );
}
