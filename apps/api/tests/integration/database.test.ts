import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("initial migration enforces domain and authentication constraints", async () => {
  if (!testDatabaseUrl) return;

  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

  try {
    await migrate(db, { migrationsFolder });
    await migrate(db, { migrationsFolder });
    await client`truncate table encounters, captures, terms, sessions, users cascade`;

    const userId = crypto.randomUUID();
    await db.insert(schema.users).values({
      id: userId,
      username: "owner",
      passwordHash: "argon2id-test-hash",
    });
    await expect(
      (async () => {
        await db.insert(schema.users).values({
          id: crypto.randomUUID(),
          username: "owner",
          passwordHash: "another-hash",
        });
      })(),
    ).rejects.toBeTruthy();

    const captureId = crypto.randomUUID();
    await db.insert(schema.captures).values({
      id: captureId,
      objectKey: "captures/2026/09/capture/display.webp",
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 100,
    });
    const [capture] = await db.select().from(schema.captures).where(eq(schema.captures.id, captureId));
    expect(capture?.contextText).toBeNull();
    expect(capture?.encounteredAt).toBeNull();

    const termId = crypto.randomUUID();
    await db.insert(schema.terms).values({
      id: termId,
      canonicalForm: "Shelled out",
      normalizedForm: "shelled out",
    });
    await expect(
      (async () => {
        await db.insert(schema.terms).values({
          id: crypto.randomUUID(),
          canonicalForm: "SHELLED OUT",
          normalizedForm: "shelled out",
        });
      })(),
    ).rejects.toBeTruthy();

    const encounterId = crypto.randomUUID();
    await db.insert(schema.encounters).values({ id: encounterId, captureId, termId });
    const [encounter] = await db
      .select()
      .from(schema.encounters)
      .where(eq(schema.encounters.id, encounterId));
    expect(encounter?.recognition).toBe("unknown");

    await db.insert(schema.sessions).values({
      id: crypto.randomUUID(),
      userId,
      tokenHash: "session-token-hash",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
  } finally {
    await client.close();
  }
});
