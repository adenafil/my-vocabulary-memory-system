import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { AppConfig } from "./config/env";
import { errorHandler, notFoundHandler } from "./http/error-handler";
import { requestContext, type AppVariables } from "./http/request-context";
import { requestLogger } from "./http/request-logger";
import { createAuthRoutes } from "./modules/auth/auth.routes";
import { sessionMiddleware } from "./modules/auth/auth.middleware";
import { createApiKeyRoutes } from "./modules/auth/api-key.routes";
import type { ApiKeyService } from "./modules/auth/api-key.service";
import type { AuthService } from "./modules/auth/auth.service";
import { createCaptureRoutes } from "./modules/captures/capture.routes";
import type { CaptureService } from "./modules/captures/capture.service";
import type { OcrService } from "./modules/captures/ocr.service";
import { createHealthRoutes } from "./modules/health/health.routes";
import type { ReadinessCheck } from "./modules/health/health.service";
import { createTermRoutes } from "./modules/terms/term.routes";
import type { TermService } from "./modules/terms/term.service";
import { createCaptureEncounterRoutes, createEncounterRoutes } from "./modules/encounters/encounter.routes";
import type { EncounterService } from "./modules/encounters/encounter.service";
import { createCaptureSessionRoutes, createUploadBatchRoutes } from "./modules/capture-sessions/capture-session.routes";
import type { CaptureSessionService } from "./modules/capture-sessions/capture-session.service";
import type { SessionTermService } from "./modules/capture-sessions/session-term.service";
import { createPreferenceRoutes } from "./modules/preferences/preference.routes";
import type { PreferenceRepository } from "./modules/preferences/preference.repository";
import { createStatsRoutes } from "./modules/stats/stats.routes";
import type { StatsService } from "./modules/stats/stats.service";
import { createExportRoutes } from "./modules/export/export.routes";
import type { ExportService } from "./modules/export/export.service";
import { createReviewRoutes } from "./modules/reviews/review.routes";
import type { ReviewService } from "./modules/reviews/review.service";
import { createNotificationRoutes } from "./modules/notifications/notification.routes";
import type { NotificationService } from "./modules/notifications/notification.service";
import { createSearchRoutes } from "./modules/search/search.routes";
import type { SearchService } from "./modules/search/search.service";
import { createSubtitleImportRoutes } from "./modules/subtitle-imports/subtitle-import.routes";
import type { SubtitleImportService } from "./modules/subtitle-imports/subtitle-import.service";
import { createVideoFileRoutes, createVideoImportRoutes, createYouTubeCookieRoutes } from "./modules/video-imports/video-import.routes";
import { createRemoteVideoImportRoutes } from "./modules/video-imports/video-import.remote.routes";
import type { VideoImportService } from "./modules/video-imports/video-import.service";

export type AppDependencies = {
  config: AppConfig;
  authService: AuthService;
  apiKeyService?: ApiKeyService;
  captureService?: CaptureService;
  ocrService?: OcrService;
  termService?: TermService;
  encounterService?: EncounterService;
  captureSessionService?: CaptureSessionService;
  sessionTermService?: SessionTermService;
  preferenceRepository?: PreferenceRepository;
  statsService?: StatsService;
  exportService?: ExportService;
  reviewService?: ReviewService;
  notificationService?: NotificationService;
  searchService?: SearchService;
  subtitleImportService?: SubtitleImportService;
  videoImportService?: VideoImportService;
  readiness: ReadinessCheck;
  writeLog?: (entry: string) => void;
};

export function createApp(dependencies: AppDependencies) {
  const app = new Hono<{ Variables: AppVariables }>();

  app.use("*", requestContext);
  app.use("*", requestLogger(dependencies.writeLog));
  app.use("*", secureHeaders());
  app.use("/api/*", sessionMiddleware(dependencies.authService, dependencies.config, dependencies.apiKeyService));

  app.route("/health", createHealthRoutes(dependencies.readiness));
  app.route("/api/v1/auth", createAuthRoutes(dependencies.authService, dependencies.config));
  if (dependencies.apiKeyService) {
    app.route("/api/v1/api-keys", createApiKeyRoutes(dependencies.apiKeyService));
  }
  if (dependencies.captureService) {
    app.route("/api/v1/captures", createCaptureRoutes(dependencies.captureService, dependencies.ocrService));
  }
  if (dependencies.captureService && dependencies.captureSessionService) {
    app.route("/api/v1/capture-sessions", createCaptureSessionRoutes(dependencies.captureSessionService, dependencies.captureService, dependencies.sessionTermService));
    app.route("/api/v1/capture-upload-batches", createUploadBatchRoutes(dependencies.captureSessionService));
  }
  if (dependencies.preferenceRepository) app.route("/api/v1/me/preferences", createPreferenceRoutes(dependencies.preferenceRepository));
  if (dependencies.statsService) app.route("/api/v1/stats", createStatsRoutes(dependencies.statsService, dependencies.preferenceRepository));
  if (dependencies.exportService) app.route("/api/v1/export", createExportRoutes(dependencies.exportService));
  if (dependencies.reviewService) app.route("/api/v1", createReviewRoutes(dependencies.reviewService, dependencies.preferenceRepository));
  if (dependencies.notificationService) app.route("/api/v1/me/notifications", createNotificationRoutes(dependencies.notificationService));
  if (dependencies.searchService) app.route("/api/v1/search", createSearchRoutes(dependencies.searchService));
  if (dependencies.subtitleImportService) app.route("/api/v1/subtitle-imports", createSubtitleImportRoutes(dependencies.subtitleImportService));
  if (dependencies.videoImportService) {
    app.route("/api/v1/video-files", createVideoFileRoutes(dependencies.videoImportService));
    app.route("/api/v1/video-imports", createVideoImportRoutes(dependencies.videoImportService));
    app.route("/api/v1/youtube/cookies", createYouTubeCookieRoutes(dependencies.videoImportService));
    app.route("/api/v1/remote/video-imports", createRemoteVideoImportRoutes(dependencies.videoImportService));
  }
  if (dependencies.termService) app.route("/api/v1/terms", createTermRoutes(dependencies.termService));
  if (dependencies.encounterService) {
    app.route("/api/v1/captures", createCaptureEncounterRoutes(dependencies.encounterService));
    app.route("/api/v1/encounters", createEncounterRoutes(dependencies.encounterService));
  }

  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}
