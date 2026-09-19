import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { R2ObjectStorage } from "../src/infrastructure/storage/r2-object-storage";

const config = getConfig();
const database = createDatabase(config);
const storage = new R2ObjectStorage(config);
const objectKey = `diagnostics/${crypto.randomUUID()}.txt`;
let uploadAttempted = false;
let failed = false;

try {
  await database.client`select 1 as ready`;
  console.log("PostgreSQL connectivity: ok");

  const bytes = new TextEncoder().encode("vocabulary-memory diagnostic");
  uploadAttempted = true;
  await storage.put(objectKey, bytes, { contentType: "text/plain" });
  if (!(await storage.exists(objectKey))) throw new Error("R2 diagnostic object was not found after upload.");
  await storage.createTemporaryReadUrl(objectKey, Math.min(config.R2_PRESIGNED_URL_TTL_SECONDS, 60));
  console.log("Private R2 connectivity: ok");
} catch {
  failed = true;
  console.error("Connection diagnostic failed. Credentials and signed URLs were not logged.");
} finally {
  if (uploadAttempted) {
    try {
      await storage.delete(objectKey);
    } catch {
      failed = true;
      console.error("R2 diagnostic cleanup failed; inspect the diagnostics prefix.");
    }
  }
  await database.client.close();
}

if (failed) process.exit(1);
