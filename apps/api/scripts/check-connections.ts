import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";

const config = getConfig();
const database = createDatabase(config);
const storage = new S3ObjectStorage(config);
const objectKey = `diagnostics/${crypto.randomUUID()}.txt`;
let uploadAttempted = false;
let failed = false;

try {
  await database.client`select 1 as ready`;
  console.log("PostgreSQL connectivity: ok");

  const bytes = new TextEncoder().encode("vocabulary-memory diagnostic");
  uploadAttempted = true;
  await storage.put(objectKey, bytes, { contentType: "text/plain" });
  if (!(await storage.exists(objectKey))) throw new Error("S3 diagnostic object was not found after upload.");
  await storage.createTemporaryReadUrl(objectKey, Math.min(config.S3_PRESIGNED_URL_TTL_SECONDS, 60));
  console.log("Private S3 connectivity: ok");
} catch {
  failed = true;
  console.error("Connection diagnostic failed. Credentials and signed URLs were not logged.");
} finally {
  if (uploadAttempted) {
    try {
      await storage.delete(objectKey);
    } catch {
      failed = true;
      console.error("S3 diagnostic cleanup failed; inspect the diagnostics prefix.");
    }
  }
  await database.client.close();
}

if (failed) process.exit(1);
