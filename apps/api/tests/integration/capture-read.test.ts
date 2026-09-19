import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("paginates captures deterministically by uploaded time and id", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const ids = [
    "00000000-0000-4000-8000-000000000101",
    "00000000-0000-4000-8000-000000000102",
    "00000000-0000-4000-8000-000000000103",
  ] as const;
  const uploadedAt = new Date("2099-09-19T12:00:00.000Z");

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captures).values(ids.map((id, index) => ({
      id,
      status: index === 0 ? "archived" as const : "inbox" as const,
      objectKey: `captures/test/${id}/display.webp`,
      thumbnailObjectKey: `captures/test/${id}/thumbnail.webp`,
      originalFilename: `${id}.jpeg`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${id}`,
      uploadedAt,
    })));

    const firstPage = await repository.list({ status: "inbox", limit: 1 });
    expect(firstPage.map((capture) => capture.id)).toEqual([ids[2]]);

    const secondPage = await repository.list({
      status: "inbox",
      limit: 1,
      cursor: { uploadedAt: firstPage[0]!.uploadedAt, id: firstPage[0]!.id },
    });
    expect(secondPage.map((capture) => capture.id)).toEqual([ids[1]]);
    expect((await repository.findById(ids[1]!))?.originalFilename).toBe(`${ids[1]}.jpeg`);
    expect(await repository.findById("00000000-0000-4000-8000-000000000999")).toBeNull();
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, ids));
    await client.close();
  }
});
