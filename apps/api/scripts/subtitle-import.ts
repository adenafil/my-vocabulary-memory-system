import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleSubtitleImportRepository } from "../src/modules/subtitle-imports/subtitle-import.repository";
import { SubtitleImportWorker } from "../src/modules/subtitle-imports/subtitle-import.worker";

function usage(): never {
  console.log(`Usage: bun run subtitle:import [--limit N] [--pace-ms N] [--max-runtime SECONDS]

Turns pending subtitle cues into text captures in their original order.
The cron wrapper should run this every minute with flock and nice.`);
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

const VALUE_FLAGS = new Set(["--limit", "--pace-ms", "--max-runtime"]);
const rawArgs = Bun.argv.slice(2);
for (let index = 0; index < rawArgs.length; index += 1) {
  const argument = rawArgs[index]!;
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

const limit = integerFlag("--limit", 30);
const paceMs = integerFlag("--pace-ms", 2_000, 0);
const maxRuntimeSeconds = integerFlag("--max-runtime", 59, 0);

const config = getConfig();
const database = createDatabase(config);
try {
  const repository = new DrizzleSubtitleImportRepository(database.db);
  const worker = new SubtitleImportWorker(repository, {
    limit,
    paceMs,
    ...(maxRuntimeSeconds > 0 ? { maxRuntimeMs: maxRuntimeSeconds * 1_000 } : {}),
    onProgress: (event) => {
      console.log(`[${event.importedCues}/${event.totalCues}] imported cue ${event.cueId} from ${event.importId}`);
    },
  });
  const report = await worker.run();
  if (report.imported > 0 || report.failedImports > 0) {
    console.log(`Imported ${report.imported} subtitle cue${report.imported === 1 ? "" : "s"}; completed ${report.completedImports}; failed ${report.failedImports}.`);
  }
  if (report.stoppedByRuntime) console.log("Stopped at the runtime limit with cues possibly remaining.");
} finally {
  await database.client.close();
}
