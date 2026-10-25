import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("stores every workspace as a start page preference", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLowerCase();
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const userId = crypto.randomUUID();
  const username = `preferences-${userId}`;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.users).values({ id: userId, username, passwordHash: "test-hash" });

    for (const defaultWorkspace of ["sessions", "inbox", "terms", "review", "stats"] as const) {
      await db.update(schema.users).set({ defaultWorkspace }).where(eq(schema.users.id, userId));
      const [record] = await db
        .select({ defaultWorkspace: schema.users.defaultWorkspace })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      expect(record?.defaultWorkspace).toBe(defaultWorkspace);
    }
  } finally {
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    await client.close();
  }
});
