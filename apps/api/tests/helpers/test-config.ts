import type { AppConfig } from "../../src/config/env";

export const testConfig: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3000,
  APP_ORIGIN: "http://localhost:4321",
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  DATABASE_POOL_SIZE: 1,
  SESSION_COOKIE_NAME: "test_session",
  SESSION_TTL_SECONDS: 3_600,
  API_PROXY_SECRET: "test-proxy-secret-that-is-long-enough",
  S3_ENDPOINT: "http://localhost:9000",
  S3_PUBLIC_ENDPOINT: "http://localhost:9000",
  S3_REGION: "us-east-1",
  S3_FORCE_PATH_STYLE: true,
  S3_ACCESS_KEY_ID: "test-access-key",
  S3_SECRET_ACCESS_KEY: "test-secret-key",
  S3_BUCKET_NAME: "test-bucket",
  S3_PRESIGNED_URL_TTL_SECONDS: 60,
  VAPID_PUBLIC_KEY: "test-vapid-public-key",
  VAPID_PRIVATE_KEY: "test-vapid-private-key",
  VAPID_SUBJECT: "mailto:test@example.com",
};
