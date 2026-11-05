import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";
import { DrizzleCaptureRepository } from "../src/modules/captures/capture.repository";
import { VideoFrameWorker } from "../src/modules/video-imports/video-frame.worker";
import { YouTubeClient } from "../src/modules/video-imports/youtube-client";

const VALUE_FLAGS = new Set(["--limit", "--max-runtime"]);
const BOOLEAN_FLAGS = new Set(["--dry-run"]);

function usage(): never {
  console.log(`Usage: bun run video:frames [options]

Generates still frames for timestamp-only YouTube moments. Each queued
capture is downloaded from YouTube, rendered with its saved cue subtitle,
stored, and flipped from \`moment\` to \`image\`.

Options:
  --limit <n>          Maximum source videos per run (default 10)
  --max-runtime <s>    Stop after this many seconds (default 2400; 0 = no limit)
  --dry-run            Count queued frame requests without downloading`);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const index = Bun.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Bun.argv[index + 1];
  if (!value || value.startsWith("--")) usage();
  return value;
}

function integerFlag(name: string, fallback: number, minimum = 0): number {
  const raw = flagValue(name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum) {
    console.error(`${name} must be an integer of at least ${minimum}.`);
    usage();
  }
  return parsed;
}

for (let index = 2; index < Bun.argv.length; index += 1) {
  const argument = Bun.argv[index]!;
  if (VALUE_FLAGS.has(argument)) {
    const value = Bun.argv[index + 1];
    if (!value || value.startsWith("--")) {
      console.error(`${argument} requires a value.`);
      usage();
    }
    index += 1;
    continue;
  }
  if (BOOLEAN_FLAGS.has(argument)) continue;
  console.error(`Unknown argument: ${argument}`);
  usage();
}

const limit = integerFlag("--limit", 10, 1);
const maxRuntimeSeconds = integerFlag("--max-runtime", 2_400, 0);
const dryRun = Bun.argv.includes("--dry-run");

const config = getConfig();
const database = createDatabase(config);
const repository = new DrizzleCaptureRepository(database.db);
const youtube = new YouTubeClient({
  ytdlpPath: config.YTDLP_PATH,
  cookiesPath: config.YOUTUBE_COOKIES_PATH,
  workDir: config.YOUTUBE_WORK_DIR,
  tempDir: config.YOUTUBE_TEMP_DIR,
  denoDir: config.YOUTUBE_DENO_DIR ?? null,
  cacheDir: config.YOUTUBE_CACHE_DIR ?? null,
  maxHeight: config.YOUTUBE_MAX_HEIGHT,
  maxDurationMs: config.YOUTUBE_MAX_DURATION_MINUTES * 60_000,
  maxBytes: config.YOUTUBE_MAX_BYTES,
  jsRuntime: config.YOUTUBE_JS_RUNTIME || null,
});

try {
  if (dryRun) {
    const requests = await repository.listFrameRequests(500);
    const videos = new Set(requests.flatMap((request) => {
      if (!request.sourceUrl) return [];
      try {
        return [new URL(request.sourceUrl).searchParams.get("v") ?? request.sourceUrl];
      } catch {
        return [];
      }
    }));
    console.log(
      `Queued: ${requests.length} frame request${requests.length === 1 ? "" : "s"} ` +
      `across ${videos.size} source video${videos.size === 1 ? "" : "s"}.`,
    );
    console.log("Dry run: nothing was downloaded or written.");
  } else {
    const worker = new VideoFrameWorker(
      {
        repository,
        storage: new S3ObjectStorage(config),
        youtube,
      },
      {
        limit,
        ...(maxRuntimeSeconds > 0 ? { maxRuntimeMs: maxRuntimeSeconds * 1_000 } : {}),
        onLog: (message) => console.log(message),
        onProgress: (event) => {
          console.log(`[${event.completed ? "done" : "failed"}] ${event.captureId} (${event.videoId})`);
        },
      },
    );
    const report = await worker.run();
    console.log(
      `Done: ${report.completedFrames} frame${report.completedFrames === 1 ? "" : "s"} generated; ` +
      `${report.failedFrames} failed; ${report.processedVideos} source video${report.processedVideos === 1 ? "" : "s"} processed.`,
    );
    if (report.stoppedByRuntime) console.log("Stopped at the runtime limit; the next run will resume.");
  }
} finally {
  await database.client.close();
}
