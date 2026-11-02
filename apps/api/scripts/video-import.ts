import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";
import { DrizzleCaptureRepository } from "../src/modules/captures/capture.repository";
import { VideoInbox, VideoInboxError } from "../src/modules/video-imports/video-file-inbox";
import { DrizzleVideoImportRepository } from "../src/modules/video-imports/video-import.repository";
import { VideoImportWorker } from "../src/modules/video-imports/video-import.worker";
import { YouTubeClient } from "../src/modules/video-imports/youtube-client";
import {
  extractSubtitleTrack,
  pickSubtitleTrack,
  probeVideo,
} from "../src/modules/video-imports/video-frame-extractor";
import { applyCueOffset, formatTimecode, normalizeSubtitleText } from "../src/modules/video-imports/video-subtitle";
import { parseSrtDocument } from "../src/modules/subtitle-imports/subtitle-parser";

const VALUE_FLAGS = new Set([
  "--limit",
  "--pace-ms",
  "--max-runtime",
  "--id",
  "--source-max-age-hours",
]);
const BOOLEAN_FLAGS = new Set([
  "--retry-failed",
  "--keep-source",
  "--dry-run",
  "--cleanup-sources",
  "--requested-only",
]);

function usage(): never {
  console.log(`Usage: bun run video:import [options]

Turns one queued video into one image capture per subtitle cue.
Run it from cron with flock, nice, and ionice.

Options:
  --limit <n>          Maximum imports to process (default 1)
  --pace-ms <n>        Pause between cues (default 100)
  --max-runtime <s>    Stop after this many seconds (default 18000; 0 = no limit)
  --id <uuid>          Process one specific import
  --requested-only     Only process imports marked Run now in the app
  --retry-failed       Reset failed cues of --id before starting
  --keep-source        Do not delete the video after a clean run
  --cleanup-sources    Delete source videos kept after failed cues
  --source-max-age-hours <n>  Age before cleanup (default 48)
  --dry-run            Probe the next import and count cues without writing`);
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

const limit = integerFlag("--limit", 1, 1);
const paceMs = integerFlag("--pace-ms", 100, 0);
const maxRuntimeSeconds = integerFlag("--max-runtime", 18_000, 0);
const importId = flagValue("--id");
const dryRun = Bun.argv.includes("--dry-run");
const retryFailed = Bun.argv.includes("--retry-failed");
const cleanupSources = Bun.argv.includes("--cleanup-sources");
const sourceMaxAgeHours = integerFlag("--source-max-age-hours", 48, 1);

const config = getConfig();
const database = createDatabase(config);
const repository = new DrizzleVideoImportRepository(database.db);
const inbox = new VideoInbox(config.VIDEO_INBOX_DIR, config.VIDEO_MAX_BYTES);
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
  if (retryFailed) {
    if (!importId) {
      console.error("--retry-failed requires --id.");
      usage();
    }
    const existing = await repository.findById(importId);
    const reset = existing?.sourceKind === "youtube_url"
      ? await repository.retryYouTube(importId)
      : await repository.resetFailedCues(importId);
    if (!reset) {
      console.log(`Import ${importId} was not found or is still active.`);
    } else if (reset.sourceKind === "youtube_url") {
      console.log(`Requeued YouTube import ${importId}; ${reset.failedCues} failed cues will run again.`);
    } else {
      console.log(`Reset ${reset.failedCues} failed cues; ${reset.sourceFilename} stays in the inbox.`);
    }
  }

  if (cleanupSources) {
    const cutoff = new Date(Date.now() - sourceMaxAgeHours * 3_600_000);
    const stale = await repository.listStaleSources(cutoff);
    let deleted = 0;
    let missing = 0;
    for (const record of stale) {
      if (record.sourceKind === "youtube_url") {
        try {
          await youtube.delete(record.id);
          await repository.markSourceDeleted(record.id);
          deleted += 1;
          console.log(`Deleted YouTube work folder for import ${record.id}.`);
        } catch (error) {
          console.error(`Could not delete YouTube work folder for ${record.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
        continue;
      }
      try {
        await inbox.delete(record.sourceFilename);
        await repository.markSourceDeleted(record.id);
        deleted += 1;
        console.log(`Deleted ${record.sourceFilename} (import ${record.id}).`);
      } catch (error) {
        if (error instanceof VideoInboxError && error.code === "VIDEO_NOT_FOUND") {
          await repository.markSourceDeleted(record.id);
          missing += 1;
          console.log(`${record.sourceFilename} was already gone; marked import ${record.id}.`);
        } else {
          console.error(`Could not delete ${record.sourceFilename}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    console.log(`Cleanup: ${deleted} source(s) deleted; ${missing} already missing; ${stale.length} candidate(s).`);
  } else if (dryRun) {
    const record = importId ? await repository.findById(importId) : await repository.findNextActive();
    if (!record) {
      console.log("No active video import.");
    } else if (record.sourceKind === "youtube_url") {
      console.log(`YouTube:    ${record.sourceUrl ?? record.sourceVideoId}`);
      console.log(`Title:      ${record.sourceTitle ?? "unknown"}`);
      console.log(`Channel:    ${record.sourceChannel ?? "unknown"}`);
      console.log(`Duration:   ${record.sourceDurationMs ? formatTimecode(record.sourceDurationMs) : "unknown"}`);
      console.log(`Import:     ${record.status} · ${record.subtitleLanguage ?? "en"} · ${record.subtitleOrigin ?? "manual"} captions`);
      console.log(`Cues:       ${record.totalCues > 0 ? record.totalCues : "not prepared yet"}`);
      console.log("Dry run: nothing was downloaded or written.");
    } else {
      const source = await inbox.resolve(record.sourceFilename);
      const probe = await probeVideo(source.path);
      let cueCount = record.totalCues;
      let firstCue: string | null = null;
      let lastCue: string | null = null;
      if (record.subtitleSource === "embedded" && cueCount === 0) {
        const track = record.subtitleTrackIndex === null
          ? pickSubtitleTrack(probe)
          : pickSubtitleTrack(probe, record.subtitleTrackIndex);
        if (!track || !track.textBased) {
          console.log("The selected subtitle track is missing or image-based.");
        } else {
          const parsed = parseSrtDocument(await extractSubtitleTrack(source.path, track.index));
          const cues = applyCueOffset(
            parsed.cues.map((cue) => ({ ...cue, text: normalizeSubtitleText(cue.text) })),
            record.offsetMs,
          ).filter((cue) => cue.text.length > 0);
          cueCount = cues.length;
          firstCue = cues[0] ? formatTimecode(cues[0].startMs) : null;
          lastCue = cues.at(-1) ? formatTimecode(cues.at(-1)!.startMs) : null;
        }
      }
      console.log(`File:      ${source.filename}`);
      console.log(`Video:     ${probe.videoCodec} ${probe.width}x${probe.height} · ${formatTimecode(probe.durationMs)} · HDR ${probe.isHdr ? "yes" : "no"}`);
      console.log(`Import:    ${record.status} · ${record.subtitleSource}${record.offsetMs ? ` · offset ${record.offsetMs} ms` : ""}`);
      console.log(`Cues:      ${cueCount}${firstCue ? ` · ${firstCue} → ${lastCue}` : ""}`);
      console.log(`Estimate:  ~${Math.ceil((cueCount * 1.3) / 60)} minutes for this import.`);
      console.log("Dry run: nothing was written.");
    }
  } else {
    const worker = new VideoImportWorker(
      {
        repository,
        storage: new S3ObjectStorage(config),
        inbox,
        deletionJobs: new DrizzleCaptureRepository(database.db),
        youtube,
      },
      {
        limit,
        paceMs,
        ...(maxRuntimeSeconds > 0 ? { maxRuntimeMs: maxRuntimeSeconds * 1_000 } : {}),
        ...(importId ? { importId } : {}),
        requestedOnly: Bun.argv.includes("--requested-only"),
        keepSource: Bun.argv.includes("--keep-source"),
        onLog: (message) => console.log(message),
        onProgress: (event) => {
          if (event.failed || event.processedCues % 10 === 0 || event.processedCues === event.totalCues) {
            console.log(
              `[${event.processedCues}/${event.totalCues}] cue ${event.position + 1}` +
              `${event.failed ? " failed" : ""}`,
            );
          }
        },
      },
    );
    const report = await worker.run();
    console.log(
      `Done: ${report.processedCues} cues; ${report.completedImports} imports completed; ` +
      `${report.failedImports} failed; ${report.failedCues} cue failures.`,
    );
    if (report.stoppedByRuntime) console.log("Stopped at the runtime limit; the next run will resume.");
  }
} finally {
  await database.client.close();
}
