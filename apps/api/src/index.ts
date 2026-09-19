import { createApp } from "./app";
import { getConfig } from "./config/env";
import { createDatabase } from "./db/client";
import { DrizzleAuthRepository } from "./modules/auth/auth.repository";
import { AuthService } from "./modules/auth/auth.service";
import { PostgresReadinessCheck } from "./modules/health/postgres-readiness";
import { R2ObjectStorage } from "./infrastructure/storage/r2-object-storage";
import { SharpImageProcessor } from "./infrastructure/image/sharp-image-processor";
import { DrizzleCaptureRepository } from "./modules/captures/capture.repository";
import { CaptureService } from "./modules/captures/capture.service";

const config = getConfig();
const database = createDatabase(config);
const authService = new AuthService(
  new DrizzleAuthRepository(database.db),
  config.SESSION_TTL_SECONDS,
);
const captureService = new CaptureService(
  new DrizzleCaptureRepository(database.db),
  new R2ObjectStorage(config),
  new SharpImageProcessor(),
  config.R2_PRESIGNED_URL_TTL_SECONDS,
);
const app = createApp({
  config,
  authService,
  captureService,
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
