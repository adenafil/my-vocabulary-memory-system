import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";
import { DrizzleCaptureRepository } from "../src/modules/captures/capture.repository";
import { OcrBackfill } from "../src/modules/captures/ocr-backfill";
import { OcrService, ocrLanguages, type OcrLanguage } from "../src/modules/captures/ocr.service";

function usage(): never {
  console.log(`Usage: bun run ocr:backfill [--apply] [--limit N] [--capture-id UUID] [--lang eng|ind|eng+ind]
                             [--min-confidence N] [--max-weak-words N] [--max-runtime SECONDS]
                             [--retry-failed] [--retry-suggested]

Reads the display image (never the thumbnail) of pending image captures and
fills an empty Context when the reading is trustworthy. Weaker readings are
kept as suggestions in ocr_text and never overwrite Context. Defaults to a dry
run that changes nothing.

Captures with an existing Context are skipped, as are text captures. A capture
whose OCR already failed is only retried with --retry-failed; an unaccepted
suggestion is only re-read with --retry-suggested. Both retry flags can be
combined, and neither overwrites Context.

Run this on the API host so the private S3 endpoint is reachable. The cron
wrapper should also set VIPS_CONCURRENCY=1 and nice -n 19.`);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const index = Bun.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Bun.argv[index + 1];
  if (!value || value.startsWith("--")) usage();
  return value;
}

function integerFlag(name: string, fallback: number, minimum = 1): number {
  const raw = flagValue(name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum) {
    console.error(`${name} must be an integer of at least ${minimum}.`);
    usage();
  }
  return parsed;
}

const VALUE_FLAGS = new Set([
  "--limit",
  "--capture-id",
  "--lang",
  "--min-confidence",
  "--max-weak-words",
  "--max-runtime",
]);
const BOOLEAN_FLAGS = new Set(["--apply", "--retry-failed", "--retry-suggested"]);

const rawArgs = Bun.argv.slice(2);
for (let index = 0; index < rawArgs.length; index += 1) {
  const argument = rawArgs[index]!;
  if (BOOLEAN_FLAGS.has(argument)) continue;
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
const retryFailed = Bun.argv.includes("--retry-failed");
const retrySuggested = Bun.argv.includes("--retry-suggested");
const limit = integerFlag("--limit", 10);
const minConfidence = integerFlag("--min-confidence", 60, 0);
const maxWeakWords = integerFlag("--max-weak-words", 0, 0);
const maxRuntimeSeconds = integerFlag("--max-runtime", 0, 0);
const langRaw = flagValue("--lang") ?? "eng";
if (!(ocrLanguages as readonly string[]).includes(langRaw)) {
  console.error(`--lang must be one of: ${ocrLanguages.join(", ")}.`);
  usage();
}
const lang = langRaw as OcrLanguage;
const captureId = flagValue("--capture-id");
if (captureId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(captureId)) {
  console.error("--capture-id must be a UUID.");
  usage();
}
if (minConfidence > 100) {
  console.error("--min-confidence must be between 0 and 100.");
  usage();
}

const config = getConfig();
const database = createDatabase(config);
try {
  const repository = new DrizzleCaptureRepository(database.db);
  const storage = new S3ObjectStorage(config);
  const ocr = new OcrService({ repository, storage }, { maxConcurrent: 1 });
  const backfill = new OcrBackfill({ repository, storage, ocr });
  console.log(apply ? "Applying background OCR." : "Dry run: nothing will be written.");
  const report = await backfill.run({
    limit,
    apply,
    lang,
    minConfidence,
    maxWeakWords,
    ...(maxRuntimeSeconds > 0 ? { maxRuntimeMs: maxRuntimeSeconds * 1_000 } : {}),
    ...(retryFailed ? { retryFailed: true } : {}),
    ...(retrySuggested ? { retrySuggested: true } : {}),
    ...(captureId ? { captureId } : {}),
    onProgress: (event) => {
      const label = !apply && event.decision === "applied"
        ? "WOULD APPLY"
        : !apply && event.decision === "suggested"
          ? "WOULD SUGGEST"
          : event.decision.toUpperCase();
      const region = event.region ?? "-";
      const confidence = event.confidence === null ? "-" : String(event.confidence);
      const weak = event.weakWords === null ? "-" : String(event.weakWords);
      const noise = event.noiseWords === null ? "-" : String(event.noiseWords);
      console.log(`[${event.index}/${event.total}] ${label} ${event.captureId} region=${region} confidence=${confidence} weak=${weak} noise=${noise}`);
      if (event.text !== null) {
        const shown = event.text.length > 600 ? `${event.text.slice(0, 600)}…` : event.text;
        console.log(`  text=${JSON.stringify(shown)}`);
      }
      if (event.error) console.log(`  error=${event.error}`);
    },
  });
  console.log(`Analyzed ${report.analyzed}; applied ${report.applied}; suggested ${report.suggested}; empty ${report.empty}; failed ${report.failed}; skipped ${report.skipped}.`);
  if (report.stoppedByRuntime) console.log("Stopped at the runtime limit with candidates possibly remaining.");
  if (report.analyzed === 0) console.log("No pending image captures.");
  if (report.failed > 0) process.exitCode = 1;
} finally {
  await database.client.close();
}
