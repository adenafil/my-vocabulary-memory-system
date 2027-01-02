import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("allows cleared image and text content while enforcing capture kind invariants", async () => {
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
    clearedText: "20000000-0000-4000-8000-000000000003",
    clearedImage: "20000000-0000-4000-8000-000000000004",
    invalidMomentText: "20000000-0000-4000-8000-000000000005",
    invalidMomentImage: "20000000-0000-4000-8000-000000000006",
    invalidImageText: "20000000-0000-4000-8000-000000000007",
    invalidTextImage: "20000000-0000-4000-8000-000000000008",
  } as const;

  try {
    await runMigrations(db);

    const created = await repository.create({
      id: ids.text,
      kind: "text",
      textContent: "Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless in eight-goal extravaganza",
      objectKey: null,
      originalFilename: null,
      mimeType: null,
      byteSize: null,
      width: null,
      height: null,
      mediaVersion: 1,
      contentHash: null,
    });
    expect(created.kind).toBe("text");
    const stored = await repository.findById(ids.text);
    expect(stored?.textContent).toContain("Brobbey");
    expect(stored?.objectKey).toBeNull();

    // Cleared image and text captures keep their kind with null content.
    await db.insert(schema.captures).values([
      { id: ids.clearedText, kind: "text", textContent: null, objectKey: null },
      { id: ids.clearedImage, kind: "image", textContent: null, objectKey: null },
    ]);
    const clearedText = await repository.findById(ids.clearedText);
    expect(clearedText).toMatchObject({ kind: "text", textContent: null, objectKey: null });
    const clearedImage = await repository.findById(ids.clearedImage);
    expect(clearedImage).toMatchObject({ kind: "image", textContent: null, objectKey: null });

    const invalidRows = [
      { id: ids.invalidMomentText, kind: "moment" as const, textContent: "not allowed", objectKey: null },
      { id: ids.invalidMomentImage, kind: "moment" as const, textContent: null, objectKey: `captures/test/${ids.invalidMomentImage}/display.webp` },
      { id: ids.invalidImageText, kind: "image" as const, textContent: "not allowed", objectKey: null },
      { id: ids.invalidTextImage, kind: "text" as const, textContent: null, objectKey: `captures/test/${ids.invalidTextImage}/display.webp` },
    ];
    for (const row of invalidRows) {
      let violation: unknown = null;
      try {
        await db.insert(schema.captures).values(row);
      } catch (error) {
        violation = error;
      }
      expect(violation).not.toBeNull();
    }

    const image = await repository.create({
      id: ids.image,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.image}/display.webp`,
      originalFilename: null,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      mediaVersion: 1,
      contentHash: `hash-${ids.image}`,
    });
    expect(image.kind).toBe("image");
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, Object.values(ids)));
    await client.close();
  }
});
