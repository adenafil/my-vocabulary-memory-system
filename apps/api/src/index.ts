import { createApp } from "./app";
import { getConfig } from "./config/env";
import { createDatabase } from "./db/client";
import { DrizzleAuthRepository } from "./modules/auth/auth.repository";
import { DrizzleApiKeyRepository } from "./modules/auth/api-key.repository";
import { ApiKeyService } from "./modules/auth/api-key.service";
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
import { DrizzleSessionTermRepository } from "./modules/capture-sessions/session-term.repository";
import { SessionTermService } from "./modules/capture-sessions/session-term.service";
import { PreferenceRepository } from "./modules/preferences/preference.repository";
import { DrizzleSearchRepository } from "./modules/search/search.repository";
import { SearchService } from "./modules/search/search.service";
import { DrizzleStatsRepository } from "./modules/stats/stats.repository";
import { StatsService } from "./modules/stats/stats.service";
import { DrizzleExportRepository } from "./modules/export/export.repository";
import { ExportService } from "./modules/export/export.service";
import { DrizzleReviewRepository } from "./modules/reviews/review.repository";
import { ReviewService } from "./modules/reviews/review.service";
import { DrizzleNotificationRepository } from "./modules/notifications/notification.repository";
import { NotificationService } from "./modules/notifications/notification.service";
import { WebPushSender } from "./modules/notifications/push-sender";
import { startNotificationScheduler } from "./modules/notifications/notification.scheduler";
import { DrizzleSubtitleImportRepository } from "./modules/subtitle-imports/subtitle-import.repository";
import { SubtitleImportService } from "./modules/subtitle-imports/subtitle-import.service";
import { VideoInbox } from "./modules/video-imports/video-file-inbox";
import { DrizzleVideoImportRepository } from "./modules/video-imports/video-import.repository";
import { VideoImportService } from "./modules/video-imports/video-import.service";
import { YouTubeClient } from "./modules/video-imports/youtube-client";
import { YouTubeCookieStore } from "./modules/video-imports/youtube-cookie-store";

const config = getConfig();
const database = createDatabase(config);
const authService = new AuthService(
  new DrizzleAuthRepository(database.db),
  config.SESSION_TTL_SECONDS,
);
const apiKeyService = new ApiKeyService(new DrizzleApiKeyRepository(database.db));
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
const sessionTermService = new SessionTermService(
  captureSessionRepository,
  new DrizzleSessionTermRepository(database.db),
  objectStorage,
  config.S3_PRESIGNED_URL_TTL_SECONDS,
  captureRepository,
);
const subtitleImportService = new SubtitleImportService(
  new DrizzleSubtitleImportRepository(database.db),
  captureSessionRepository,
);
const youtubeCookies = new YouTubeCookieStore(config.YOUTUBE_COOKIES_PATH);
const videoImportService = new VideoImportService({
  repository: new DrizzleVideoImportRepository(database.db),
  sessions: captureSessionRepository,
  inbox: new VideoInbox(config.VIDEO_INBOX_DIR, config.VIDEO_MAX_BYTES),
  captures: captureService,
  storage: objectStorage,
  youtubeCookies,
  youtube: new YouTubeClient({
    ytdlpPath: config.YTDLP_PATH,
    cookiesPath: config.YOUTUBE_COOKIES_PATH,
    workDir: config.YOUTUBE_WORK_DIR,
    tempDir: config.YOUTUBE_TEMP_DIR,
    // The API service runs with ProtectSystem=strict, so its yt-dlp cache and
    // Deno directory must live inside the writable per-inspection temp folder.
    // Only the cron worker uses the persistent YOUTUBE_DENO_DIR/CACHE_DIR.
    denoDir: null,
    cacheDir: null,
    maxHeight: config.YOUTUBE_MAX_HEIGHT,
    maxDurationMs: config.YOUTUBE_MAX_DURATION_MINUTES * 60_000,
    maxBytes: config.YOUTUBE_MAX_BYTES,
    jsRuntime: config.YOUTUBE_JS_RUNTIME || null,
  }),
});
const ocrService = new OcrService({ repository: captureRepository, storage: objectStorage });
const searchService = new SearchService(new DrizzleSearchRepository(database.db), captureRepository);
const statsService = new StatsService(new DrizzleStatsRepository(database.db));
const exportService = new ExportService(new DrizzleExportRepository(database.db));
const reviewService = new ReviewService(
  new DrizzleReviewRepository(database.db),
  termRepository,
  encounterRepository,
  captureRepository,
  objectStorage,
  config.S3_PRESIGNED_URL_TTL_SECONDS,
);
const preferenceRepository = new PreferenceRepository(database.db);
const vapid =
  config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY
    ? {
        publicKey: config.VAPID_PUBLIC_KEY,
        privateKey: config.VAPID_PRIVATE_KEY,
        subject: config.VAPID_SUBJECT,
      }
    : null;
const notificationService = new NotificationService({
  repository: new DrizzleNotificationRepository(database.db),
  reviewService,
  preferences: preferenceRepository,
  pushSender: vapid ? new WebPushSender(vapid) : null,
  vapidPublicKey: vapid?.publicKey ?? null,
});
const app = createApp({
  config,
  authService,
  apiKeyService,
  captureService,
  ocrService,
  termService,
  encounterService,
  captureSessionService,
  sessionTermService,
  preferenceRepository,
  searchService,
  statsService,
  exportService,
  reviewService,
  notificationService,
  subtitleImportService,
  videoImportService,
  readiness: new PostgresReadinessCheck(database.client),
});

const server = Bun.serve({
  hostname: config.HOST,
  port: config.PORT,
  fetch: app.fetch,
  // YouTube inspection runs yt-dlp synchronously and can stay silent for longer
  // than Bun's 10 second default, which would reset the connection mid-request.
  idleTimeout: 255,
  maxRequestBodySize: 25 * 1024 * 1024,
});

console.log(`API listening on http://${server.hostname}:${server.port}`);
if (!vapid) {
  console.log("Web Push is not configured; review card delivery is off. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable it.");
}
const notificationScheduler = startNotificationScheduler(notificationService);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down.`);
  notificationScheduler.stop();
  await server.stop();
  await database.client.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
