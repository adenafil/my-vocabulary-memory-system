import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("enforces text and image capture invariants at the database level", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const ids = {
    text: "20000000-0000-4000-8000-000000000001",
    image: "20000000-0000-4000-8000-000000000002",
  } as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });

    const created = await repository.create({
      id: ids.text,
      kind: "text",
      textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza",
      objectKey: null,
      thumbnailObjectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      thumbnailByteSize: null,
      width: null,
      height: null,
      mediaVersion: 1,
      contentHash: null,
    });
    expect(created.kind).toBe("text");
    const stored = await repository.findById(ids.text);
    expect(stored?.textContent).toContain("Brobbey");
    expect(stored?.objectKey).toBeNull();

    let textViolation: unknown = null;
    try {
      await db.insert(schema.captures).values({
        id: crypto.randomUUID(),
        kind: "text",
        textContent: null,
        objectKey: null,
      });
    } catch (error) {
      textViolation = error;
    }
    expect(textViolation).not.toBeNull();

    let imageViolation: unknown = null;
    try {
      await db.insert(schema.captures).values({
        id: crypto.randomUUID(),
        kind: "image",
        objectKey: null,
      });
    } catch (error) {
      imageViolation = error;
    }
    expect(imageViolation).not.toBeNull();

    const image = await repository.create({
      id: ids.image,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.image}/display.webp`,
      thumbnailObjectKey: `captures/test/${ids.image}/thumbnail.webp`,
      originalFilename: null,
      mimeType: "image/webp",
      byteSize: 100,
      thumbnailByteSize: null,
      width: 100,
      height: 50,
      mediaVersion: 1,
      contentHash: `hash-${ids.image}`,
    });
    expect(image.kind).toBe("image");
  } finally {
    await db.delete(schema.captures).where(eq(schema.captures.id, ids.text));
    await db.delete(schema.captures).where(eq(schema.captures.id, ids.image));
    await client.close();
  }
});
