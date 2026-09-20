import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleAuthRepository } from "../../src/modules/auth/auth.repository";
import { resetUserPassword } from "../../src/modules/auth/user-management";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("resets a stored password and revokes the user's sessions", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleAuthRepository(db);
  const targetId = crypto.randomUUID();
  const otherId = crypto.randomUUID();
  const targetUsername = `reset-target-${targetId}`;
  const otherUsername = `reset-other-${otherId}`;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.users).values([
      { id: targetId, username: targetUsername, passwordHash: "old-target-hash" },
      { id: otherId, username: otherUsername, passwordHash: "other-hash" },
    ]);
    await db.insert(schema.sessions).values([
      {
        id: crypto.randomUUID(),
        userId: targetId,
        tokenHash: `target-${crypto.randomUUID()}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        id: crypto.randomUUID(),
        userId: otherId,
        tokenHash: `other-${crypto.randomUUID()}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);

    await resetUserPassword(repository, targetUsername, "replacement-password");

    const target = await repository.findUserByUsername(targetUsername);
    expect(target).not.toBeNull();
    expect(await Bun.password.verify("replacement-password", target!.passwordHash)).toBe(true);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, targetId))).toHaveLength(0);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, otherId))).toHaveLength(1);
  } finally {
    await db.delete(schema.users).where(eq(schema.users.id, targetId));
    await db.delete(schema.users).where(eq(schema.users.id, otherId));
    await client.close();
  }
});
