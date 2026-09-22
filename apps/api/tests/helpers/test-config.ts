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
  R2_ACCOUNT_ID: "test-account",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  R2_BUCKET_NAME: "test-bucket",
  R2_PRESIGNED_URL_TTL_SECONDS: 60,
};
