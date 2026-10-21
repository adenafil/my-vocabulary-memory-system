import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { SharpImageProcessor } from "../src/infrastructure/image/sharp-image-processor";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";
import { DrizzleCaptureRepository } from "../src/modules/captures/capture.repository";
import { MediaOptimizer } from "../src/modules/captures/media-optimizer";

function usage(): never {
  console.log(`Usage: bun run media:optimize [--apply] [--limit N] [--concurrency N] [--capture-id UUID] [--max-failures N] [--target-version N]

Rebuilds display/thumbnail variants for captures stored before the current
media version. Defaults to a dry run that changes nothing.
Old objects are queued for deletion and removed by \`bun run media:cleanup\`
only after the rebuilt variants have been verified.`);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const index = Bun.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Bun.argv[index + 1];
  if (!value || value.startsWith("--")) usage();
  return Bun.argv[index + 1];
}

function numberFlag(name: string, fallback: number): number {
  const raw = flagValue(name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    console.error(`${name} must be a positive integer.`);
    usage();
  }
  return parsed;
}

const VALUE_FLAGS = new Set(["--limit", "--concurrency", "--capture-id", "--max-failures", "--target-version"]);

const rawArgs = Bun.argv.slice(2);
for (let index = 0; index < rawArgs.length; index += 1) {
  const argument = rawArgs[index]!;
  if (argument === "--apply") continue;
  if (VALUE_FLAGS.has(argument)) {
    const value = rawArgs[index + 1];
    if (!value || value.startsWith("--")) {
      console.error(`${argument} requires a value.`);
      usage();
    }
    index += 1;
    continue;
  }
  console.error(`Unknown argument: ${argument}`);
  usage();
}

const apply = Bun.argv.includes("--apply");
const limit = numberFlag("--limit", 50);
const concurrency = Math.min(numberFlag("--concurrency", 2), 8);
const maxFailures = numberFlag("--max-failures", 10);
const captureId = flagValue("--capture-id");
const targetVersionRaw = flagValue("--target-version");
const targetVersion = targetVersionRaw === undefined ? undefined : Number(targetVersionRaw);
if (targetVersion !== undefined && (!Number.isInteger(targetVersion) || targetVersion < 2)) {
  console.error("--target-version must be an integer of at least 2.");
  usage();
}

const config = getConfig();
const database = createDatabase(config);
try {
  const optimizer = new MediaOptimizer({
    repository: new DrizzleCaptureRepository(database.db),
    storage: new S3ObjectStorage(config),
    processor: new SharpImageProcessor(),
  });
  console.log(apply ? "Applying media optimization." : "Dry run: nothing will be written.");
  const report = await optimizer.run({
    ...(targetVersion !== undefined ? { targetVersion } : {}),
    batchSize: limit,
    concurrency,
    ...(captureId ? { captureId } : {}),
    dryRun: !apply,
    maxFailures,
    onProgress: (event) => {
      if (event.status !== "migrated" || captureId) console.log(`${event.status.toUpperCase()} ${event.captureId}${event.message ? ` — ${event.message}` : ""}`);
    },
  });
  const savedBytes = report.oldBytes - report.newBytes;
  const savedMegabytes = (savedBytes / (1024 * 1024)).toFixed(2);
  console.log(`Analyzed ${report.analyzed}; migrated ${report.migrated}; skipped ${report.skipped}; failed ${report.failed}.`);
  console.log(`Old ${(report.oldBytes / (1024 * 1024)).toFixed(2)} MB -> new ${(report.newBytes / (1024 * 1024)).toFixed(2)} MB (saved ${savedMegabytes} MB).`);
  for (const failure of report.failures.slice(0, 20)) console.log(`FAILED ${failure.captureId}: ${failure.error}`);
  if (report.failed > 0) process.exitCode = 1;
} finally {
  await database.client.close();
}
