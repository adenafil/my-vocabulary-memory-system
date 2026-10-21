import { createApp } from "./app";
import { getConfig } from "./config/env";
import { createDatabase } from "./db/client";
import { DrizzleAuthRepository } from "./modules/auth/auth.repository";
import { AuthService } from "./modules/auth/auth.service";
import { PostgresReadinessCheck } from "./modules/health/postgres-readiness";
import { S3ObjectStorage } from "./infrastructure/storage/s3-object-storage";
import { SharpImageProcessor } from "./infrastructure/image/sharp-image-processor";
import { DrizzleCaptureRepository } from "./modules/captures/capture.repository";
import { CaptureService } from "./modules/captures/capture.service";
import { OcrService } from "./modules/captures/ocr.service";
import { DrizzleTermRepository } from "./modules/terms/term.repository";
import { TermService } from "./modules/terms/term.service";
import { DrizzleEncounterRepository } from "./modules/encounters/encounter.repository";
import { EncounterService } from "./modules/encounters/encounter.service";
import { DrizzleCaptureSessionRepository } from "./modules/capture-sessions/capture-session.repository";
import { CaptureSessionService } from "./modules/capture-sessions/capture-session.service";
import { PreferenceRepository } from "./modules/preferences/preference.repository";
import { DrizzleSearchRepository } from "./modules/search/search.repository";
import { SearchService } from "./modules/search/search.service";
import { DrizzleStatsRepository } from "./modules/stats/stats.repository";
import { StatsService } from "./modules/stats/stats.service";
import { DrizzleExportRepository } from "./modules/export/export.repository";
import { ExportService } from "./modules/export/export.service";
import { DrizzleReviewRepository } from "./modules/reviews/review.repository";
import { ReviewService } from "./modules/reviews/review.service";

const config = getConfig();
const database = createDatabase(config);
const authService = new AuthService(
  new DrizzleAuthRepository(database.db),
  config.SESSION_TTL_SECONDS,
);
const captureRepository = new DrizzleCaptureRepository(database.db);
const termRepository = new DrizzleTermRepository(database.db);
const encounterRepository = new DrizzleEncounterRepository(database.db);
const captureSessionRepository = new DrizzleCaptureSessionRepository(database.db);
const objectStorage = new S3ObjectStorage(config);
const termService = new TermService(termRepository, {
  encounters: encounterRepository,
  captures: captureRepository,
  storage: objectStorage,
  temporaryUrlTtlSeconds: config.S3_PRESIGNED_URL_TTL_SECONDS,
});
const encounterService = new EncounterService(encounterRepository, captureRepository, termRepository);
const captureService = new CaptureService(
  captureRepository,
  objectStorage,
  new SharpImageProcessor(),
  config.S3_PRESIGNED_URL_TTL_SECONDS,
  encounterRepository,
  captureSessionRepository,
);
const captureSessionService = new CaptureSessionService(captureSessionRepository, captureRepository, objectStorage);
const ocrService = new OcrService({ repository: captureRepository, storage: objectStorage });
const searchService = new SearchService(new DrizzleSearchRepository(database.db), objectStorage, config.S3_PRESIGNED_URL_TTL_SECONDS);
const statsService = new StatsService(new DrizzleStatsRepository(database.db));
const exportService = new ExportService(new DrizzleExportRepository(database.db));
const reviewService = new ReviewService(
  new DrizzleReviewRepository(database.db),
  termRepository,
  encounterRepository,
  objectStorage,
  config.S3_PRESIGNED_URL_TTL_SECONDS,
);
const app = createApp({
  config,
  authService,
  captureService,
  ocrService,
  termService,
  encounterService,
  captureSessionService,
  preferenceRepository: new PreferenceRepository(database.db),
  searchService,
  statsService,
  exportService,
  reviewService,
  readiness: new PostgresReadinessCheck(database.client),
});

const server = Bun.serve({
  hostname: config.HOST,
  port: config.PORT,
  fetch: app.fetch,
  maxRequestBodySize: 25 * 1024 * 1024,
});

console.log(`API listening on http://${server.hostname}:${server.port}`);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down.`);
  await server.stop();
  await database.client.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
