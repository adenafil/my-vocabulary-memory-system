import { asc, eq } from "drizzle-orm";
import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { mediaDeletionJobs } from "../src/db/schema";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";

const config = getConfig();
const database = createDatabase(config);
const storage = new S3ObjectStorage(config);
let failed = 0;
try {
  const jobs = await database.db.select().from(mediaDeletionJobs).orderBy(asc(mediaDeletionJobs.createdAt)).limit(1_000);
  for (const job of jobs) {
    try {
      await storage.delete(job.objectKey);
      await database.db.delete(mediaDeletionJobs).where(eq(mediaDeletionJobs.id, job.id));
    } catch (error) {
      failed += 1;
      await database.db.update(mediaDeletionJobs).set({ attempts: job.attempts + 1, lastError: (error instanceof Error ? error.message : "Unknown storage error").slice(0, 2_000) }).where(eq(mediaDeletionJobs.id, job.id));
    }
  }
  console.log(`Media cleanup processed ${jobs.length} jobs; ${failed} failed.`);
} finally {
  await database.client.close();
}
if (failed > 0) process.exitCode = 1;
