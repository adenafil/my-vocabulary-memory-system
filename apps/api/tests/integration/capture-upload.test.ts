import { expect, test } from "bun:test";
import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { SharpImageProcessor } from "../../src/infrastructure/image/sharp-image-processor";
import { S3ObjectStorage } from "../../src/infrastructure/storage/s3-object-storage";
import { DrizzleCaptureRepository } from "../../src/modules/captures/capture.repository";
import { CaptureService } from "../../src/modules/captures/capture.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const runS3Integration = Bun.env.RUN_S3_INTEGRATION === "1";
const integrationTest = testDatabaseUrl && runS3Integration ? test : test.skip;

integrationTest("processes the screenshot fixture through test PostgreSQL and private S3", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const requiredS3Variables = [
    "S3_ENDPOINT",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
    "S3_BUCKET_NAME",
  ] as const;
  for (const variable of requiredS3Variables) {
    if (!Bun.env[variable]) throw new Error(`${variable} is required for the S3 integration test.`);
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const storage = new S3ObjectStorage({
    S3_ENDPOINT: Bun.env.S3_ENDPOINT!,
    ...(Bun.env.S3_PUBLIC_ENDPOINT ? { S3_PUBLIC_ENDPOINT: Bun.env.S3_PUBLIC_ENDPOINT } : {}),
    S3_REGION: Bun.env.S3_REGION ?? "us-east-1",
    S3_FORCE_PATH_STYLE: Bun.env.S3_FORCE_PATH_STYLE !== "false",
    S3_ACCESS_KEY_ID: Bun.env.S3_ACCESS_KEY_ID!,
    S3_SECRET_ACCESS_KEY: Bun.env.S3_SECRET_ACCESS_KEY!,
    S3_BUCKET_NAME: Bun.env.S3_BUCKET_NAME!,
  });
  const service = new CaptureService(
    new DrizzleCaptureRepository(db),
    storage,
    new SharpImageProcessor(),
    60,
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
    const [stored] = await db.select({ objectKey: schema.captures.objectKey, thumbnailObjectKey: schema.captures.thumbnailObjectKey }).from(schema.captures).where(eq(schema.captures.id, capture.id)).limit(1);
    objectKey = stored?.objectKey ?? undefined;
    thumbnailObjectKey = stored?.thumbnailObjectKey ?? undefined;

    expect(capture).toMatchObject({
      status: "inbox",
      mimeType: "image/webp",
      width: 1204,
      height: 540,
    });
    expect(await storage.exists(objectKey!)).toBeTrue();
    expect(await storage.exists(thumbnailObjectKey!)).toBeTrue();

    const list = await service.list({ status: "inbox", limit: 50 });
    const listedCapture = list.captures.find((item) => item.id === capture.id);
    expect(listedCapture?.thumbnailUrl).toBeString();
    const thumbnailResponse = await fetch(listedCapture!.thumbnailUrl!);
    expect(thumbnailResponse.status).toBe(200);
    expect(thumbnailResponse.headers.get("content-type")).toBe("image/webp");

    const detail = await service.getById(capture.id);
    const displayResponse = await fetch(detail.imageUrl!);
    expect(displayResponse.status).toBe(200);
    expect(displayResponse.headers.get("content-type")).toBe("image/webp");
  } finally {
    if (captureId) await db.delete(schema.captures).where(eq(schema.captures.id, captureId));
    if (objectKey) await storage.delete(objectKey);
    if (thumbnailObjectKey) await storage.delete(thumbnailObjectKey);
    await client.close();
  }
});
