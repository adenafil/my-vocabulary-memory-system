import { describe, expect, test } from "bun:test";
import { EnvironmentValidationError, parseEnvironment } from "../../src/config/env";

const validEnvironment = {
  NODE_ENV: "development",
  HOST: "127.0.0.1",
  PORT: "3000",
  APP_ORIGIN: "http://localhost:4321",
  DATABASE_URL: "postgresql://app:secret@localhost:5432/vocabulary",
  S3_ENDPOINT: "http://localhost:9000",
  S3_ACCESS_KEY_ID: "access-key",
  S3_SECRET_ACCESS_KEY: "secret-key",
  S3_BUCKET_NAME: "private-bucket",
};

describe("parseEnvironment", () => {
  test("parses and defaults valid configuration", () => {
    const config = parseEnvironment({ ...validEnvironment, UNRELATED_SHELL_VARIABLE: "allowed" });
    expect(config.PORT).toBe(3000);
    expect(config.DATABASE_POOL_SIZE).toBe(5);
    expect(config.SESSION_TTL_SECONDS).toBe(2_592_000);
    expect(config.S3_REGION).toBe("us-east-1");
    expect(config.S3_FORCE_PATH_STYLE).toBeTrue();
    expect(config.S3_PRESIGNED_URL_TTL_SECONDS).toBe(900);
    expect(config.YOUTUBE_MAX_DURATION_MINUTES).toBe(360);
    expect(config.YOUTUBE_MAX_BYTES).toBe(8 * 1024 * 1024 * 1024);
  });

  test("parses path-style false as a boolean", () => {
    const config = parseEnvironment({ ...validEnvironment, S3_FORCE_PATH_STYLE: "false" });
    expect(config.S3_FORCE_PATH_STYLE).toBeFalse();
  });

  test("does not expose secret values in the thrown message", () => {
    expect(() => parseEnvironment({ ...validEnvironment, S3_SECRET_ACCESS_KEY: "replace-me" })).toThrow(
      EnvironmentValidationError,
    );
    try {
      parseEnvironment({ ...validEnvironment, S3_SECRET_ACCESS_KEY: "replace-me" });
    } catch (error) {
      expect(String(error)).not.toContain("replace-me");
    }
  });

  test("requires HTTPS origin in production", () => {
    expect(() => parseEnvironment({ ...validEnvironment, NODE_ENV: "production" })).toThrow(
      "APP_ORIGIN",
    );
  });

  test("requires the authenticated proxy secret in production", () => {
    expect(() => parseEnvironment({
      ...validEnvironment,
      NODE_ENV: "production",
      APP_ORIGIN: "https://wordkeep.example",
    })).toThrow("API_PROXY_SECRET");
  });

  test("requires VAPID keys to be set together", () => {
    expect(() => parseEnvironment({ ...validEnvironment, VAPID_PUBLIC_KEY: "public-only" })).toThrow("VAPID_PRIVATE_KEY");
    expect(() => parseEnvironment({ ...validEnvironment, VAPID_PRIVATE_KEY: "private-only" })).toThrow("VAPID_PUBLIC_KEY");
  });

  test("rejects placeholder VAPID keys", () => {
    expect(() => parseEnvironment({
      ...validEnvironment,
      VAPID_PUBLIC_KEY: "replace-with-public-key",
      VAPID_PRIVATE_KEY: "replace-with-private-key",
    })).toThrow(EnvironmentValidationError);
  });

  test("accepts a paired VAPID configuration and validates the subject", () => {
    const config = parseEnvironment({
      ...validEnvironment,
      VAPID_PUBLIC_KEY: "public-key",
      VAPID_PRIVATE_KEY: "private-key",
      VAPID_SUBJECT: "mailto:owner@example.com",
    });
    expect(config.VAPID_PUBLIC_KEY).toBe("public-key");
    expect(config.VAPID_SUBJECT).toBe("mailto:owner@example.com");
    expect(() => parseEnvironment({ ...validEnvironment, VAPID_SUBJECT: "owner@example.com" })).toThrow("VAPID_SUBJECT");
  });
});
