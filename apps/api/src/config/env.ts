import { z } from "zod";

const placeholderValues = new Set([
  "replace-me",
  "changeme",
  "replace-with-public-key",
  "replace-with-private-key",
]);

const secret = z.string().min(1).refine((value) => !placeholderValues.has(value), {
  message: "Must not use a placeholder value.",
});
const proxySecret = z.string().min(32).refine((value) => !placeholderValues.has(value), {
  message: "Must not use a placeholder value.",
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    APP_ORIGIN: z.url(),
    DATABASE_URL: secret.refine((value) => /^postgres(?:ql)?:\/\//.test(value), {
      message: "Must be a PostgreSQL connection URL.",
    }),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(20).default(5),
    SESSION_COOKIE_NAME: z.string().min(1).default("vocabulary_session"),
    SESSION_TTL_SECONDS: z.coerce.number().int().min(300).default(2_592_000),
    API_PROXY_SECRET: proxySecret.optional(),
    S3_ENDPOINT: z.url(),
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    S3_ACCESS_KEY_ID: secret,
    S3_SECRET_ACCESS_KEY: secret,
    S3_BUCKET_NAME: secret,
    S3_PRESIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(1).max(604_800).default(900),
    /** Drop folder where video imports wait for a worker run. */
    VIDEO_INBOX_DIR: z.string().min(1).default("/var/lib/wordkeep/video-inbox"),
    VIDEO_MAX_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024 * 1024),
    VIDEO_FONT_PATH: z.string().min(1).optional(),
    FFMPEG_PATH: z.string().min(1).default("ffmpeg"),
    FFPROBE_PATH: z.string().min(1).default("ffprobe"),
    /** YouTube imports download video-only streams with yt-dlp. */
    YTDLP_PATH: z.string().min(1).default("yt-dlp"),
    YOUTUBE_WORK_DIR: z.string().min(1).default("/var/lib/wordkeep/youtube-downloads"),
    /** Inspection runs inside the API sandbox, where only /tmp is writable. */
    YOUTUBE_TEMP_DIR: z.string().min(1).default("/tmp/wordkeep-youtube"),
    /** App-managed Netscape jar; the API writes uploads here at mode 0600. */
    YOUTUBE_COOKIES_PATH: z.string().min(1).default("/var/lib/wordkeep/youtube-downloads/cookies.txt"),
    YOUTUBE_DENO_DIR: z.string().min(1).optional(),
    YOUTUBE_CACHE_DIR: z.string().min(1).optional(),
    YOUTUBE_MAX_DURATION_MINUTES: z.coerce.number().int().min(1).max(600).default(360),
    YOUTUBE_MAX_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024 * 1024),
    /** Cap for the short side (`res`) of a downloaded stream; imports offer 480p and 720p. */
    YOUTUBE_MAX_HEIGHT: z.coerce.number().int().min(144).max(1080).default(720),
    /** yt-dlp uses Deno for YouTube's JS challenges; blank disables the flag. */
    YOUTUBE_JS_RUNTIME: z.string().trim().default("deno"),
    /** Web Push is optional; leave both keys unset to run without review cards. */
    VAPID_PUBLIC_KEY: secret.optional(),
    VAPID_PRIVATE_KEY: secret.optional(),
    VAPID_SUBJECT: z.string().min(1).default("mailto:owner@example.com"),
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV === "production" && !environment.APP_ORIGIN.startsWith("https://")) {
      context.addIssue({
        code: "custom",
        message: "APP_ORIGIN must use HTTPS in production.",
        path: ["APP_ORIGIN"],
      });
    }
    if (environment.NODE_ENV === "production" && !environment.API_PROXY_SECRET) {
      context.addIssue({
        code: "custom",
        message: "API_PROXY_SECRET is required in production.",
        path: ["API_PROXY_SECRET"],
      });
    }
    const hasPublicKey = environment.VAPID_PUBLIC_KEY !== undefined;
    const hasPrivateKey = environment.VAPID_PRIVATE_KEY !== undefined;
    if (hasPublicKey !== hasPrivateKey) {
      context.addIssue({
        code: "custom",
        message: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together.",
        path: [hasPublicKey ? "VAPID_PRIVATE_KEY" : "VAPID_PUBLIC_KEY"],
      });
    }
    if (!environment.VAPID_SUBJECT.startsWith("mailto:") && !environment.VAPID_SUBJECT.startsWith("https://")) {
      context.addIssue({
        code: "custom",
        message: "VAPID_SUBJECT must be a mailto: or https:// URL.",
        path: ["VAPID_SUBJECT"],
      });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

export class EnvironmentValidationError extends Error {
  constructor(readonly issues: ReadonlyArray<{ path: string; message: string }>) {
    super(`Invalid environment configuration: ${issues.map((issue) => issue.path).join(", ")}`);
    this.name = "EnvironmentValidationError";
  }
}

export function parseEnvironment(input: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(input);

  if (!result.success) {
    throw new EnvironmentValidationError(
      result.error.issues.map((issue) => ({
        path: issue.path.join(".") || "environment",
        message: issue.message,
      })),
    );
  }

  return result.data;
}

let cachedConfig: AppConfig | undefined;

export function getConfig(): AppConfig {
  cachedConfig ??= parseEnvironment(Bun.env);
  return cachedConfig;
}
