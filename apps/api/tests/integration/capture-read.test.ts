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

integrationTest("filters context text and text-capture passages by every word and installs the trigram indexes", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureRepository(db);
  const ids = [
    "00000000-0000-4000-8000-000000000201",
    "00000000-0000-4000-8000-000000000202",
    "00000000-0000-4000-8000-000000000203",
  ] as const;
  const uploadedAt = new Date("2099-09-20T12:00:00.000Z");

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captures).values([
      {
        id: ids[0],
        status: "archived",
        contextText: "Well, Miss Fancy School, not very chatty today? zqxtrigram",
        objectKey: `captures/test/${ids[0]}/display.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${ids[0]}`,
        uploadedAt,
      },
      {
        id: ids[1],
        kind: "text",
        status: "archived",
        textContent: "Fancy School chatty zqxtrigram",
        contextText: "A completely different line zqxtrigram",
        objectKey: null,
        mimeType: null,
        byteSize: null,
        width: null,
        height: null,
        contentHash: null,
        uploadedAt,
      },
      {
        id: ids[2],
        status: "archived",
        contextText: "chatty fancy zqxtrigram",
        objectKey: `captures/test/${ids[2]}/display.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${ids[2]}`,
        uploadedAt,
      },
    ]);

    const results = await repository.list({ status: "archived", limit: 10, query: "fancy, CHATTY? zqxtrigram" });
    expect(results.map(capture => capture.id).sort()).toEqual([ids[0], ids[1], ids[2]].sort());

    const counts = await repository.countByStatus({ query: "zqxtrigram fancy" });
    expect(counts.archived).toBe(3);

    const [trigramIndex] = await client`select indexdef from pg_indexes where indexname = 'captures_context_text_trgm_idx'`;
    expect(String(trigramIndex?.indexdef)).toContain("USING gin");
    expect(String(trigramIndex?.indexdef)).toContain("gin_trgm_ops");
    const [oldIndex] = await client`select indexname from pg_indexes where indexname = 'captures_context_text_idx'`;
    expect(oldIndex).toBeUndefined();
    const [textIndex] = await client`select indexdef from pg_indexes where indexname = 'captures_text_content_trgm_idx'`;
    expect(String(textIndex?.indexdef)).toContain("USING gin");
    expect(String(textIndex?.indexdef)).toContain("gin_trgm_ops");
    const [oldTextIndex] = await client`select indexname from pg_indexes where indexname = 'captures_text_content_idx'`;
    expect(oldTextIndex).toBeUndefined();
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, ids));
    await client.close();
  }
});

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
