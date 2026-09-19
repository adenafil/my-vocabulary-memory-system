import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { SharpImageProcessor } from "../../src/infrastructure/image/sharp-image-processor";
import { R2ObjectStorage } from "../../src/infrastructure/storage/r2-object-storage";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { CaptureService } from "../../src/modules/captures/capture.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const runR2Integration = Bun.env.RUN_R2_INTEGRATION === "1";
const integrationTest = testDatabaseUrl && runR2Integration ? test : test.skip;

integrationTest("processes the screenshot fixture through test PostgreSQL and private R2", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const requiredR2Variables = [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME",
  ] as const;
  for (const variable of requiredR2Variables) {
    if (!Bun.env[variable]) throw new Error(`${variable} is required for the R2 integration test.`);
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const storage = new R2ObjectStorage({
    R2_ACCOUNT_ID: Bun.env.R2_ACCOUNT_ID!,
    R2_ACCESS_KEY_ID: Bun.env.R2_ACCESS_KEY_ID!,
    R2_SECRET_ACCESS_KEY: Bun.env.R2_SECRET_ACCESS_KEY!,
    R2_BUCKET_NAME: Bun.env.R2_BUCKET_NAME!,
  });
  const service = new CaptureService(
    new DrizzleCaptureRepository(db),
    storage,
    new SharpImageProcessor(),
  );
  let captureId: string | undefined;
  let objectKey: string | undefined;
  let thumbnailObjectKey: string | undefined;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    const file = Bun.file("tests/fixtures/contoh.jpeg");
    const capture = await service.upload({
      bytes: new Uint8Array(await file.arrayBuffer()),
      contentType: "image/jpeg",
      originalFilename: "contoh.jpeg",
    });
    captureId = capture.id;
    objectKey = capture.objectKey;
    thumbnailObjectKey = capture.thumbnailObjectKey;

    expect(capture).toMatchObject({
      status: "inbox",
      mimeType: "image/webp",
      width: 1204,
      height: 540,
    });
    expect(await storage.exists(objectKey)).toBeTrue();
    expect(await storage.exists(thumbnailObjectKey)).toBeTrue();
  } finally {
    if (captureId) await db.delete(schema.captures).where(eq(schema.captures.id, captureId));
    if (objectKey) await storage.delete(objectKey);
    if (thumbnailObjectKey) await storage.delete(thumbnailObjectKey);
    await client.close();
  }
});
