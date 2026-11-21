import { asc, eq, isNull } from "drizzle-orm";
import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { captureMedia, encounters, terms } from "../src/db/schema";
import { findFramesByForm, type ResolvableFrame } from "../src/modules/captures/capture-frames";

function usage(): never {
  console.log(`Usage: bun run encounters:backfill-frames [--apply]

Merged captures keep their frames in capture_media, and each encounter can
point at the frame it came from. Encounters created before frame linking stay
null, so the review card falls back to the primary frame.

This script matches an encounter's surface form (then the term's canonical
form) against the subtitle text of the non-primary frames. Only an
unambiguous, whole-word match is written. Encounters whose text matches more
than one frame are reported and left untouched, as are encounters that only
match the primary frame.

Defaults to a dry run. Run it on the API host with DATABASE_URL set.`);
  process.exit(2);
}

const unknown = Bun.argv.slice(2).filter((argument) => argument !== "--apply");
if (unknown.length > 0) {
  console.error(`Unknown argument: ${unknown[0]}`);
  usage();
}

const apply = Bun.argv.includes("--apply");

type CandidateFrame = ResolvableFrame & { subtitleStartMs: number | null };
type EncounterGroup = {
  captureId: string;
  surfaceForm: string | null;
  canonicalForm: string;
  frames: CandidateFrame[];
};

const config = getConfig();
const database = createDatabase(config);
try {
  const rows = await database.db
    .select({
      encounterId: encounters.id,
      captureId: encounters.captureId,
      surfaceForm: encounters.surfaceForm,
      canonicalForm: terms.canonicalForm,
      frameId: captureMedia.id,
      isPrimary: captureMedia.isPrimary,
      contextText: captureMedia.contextText,
      subtitleStartMs: captureMedia.subtitleStartMs,
    })
    .from(encounters)
    .innerJoin(captureMedia, eq(captureMedia.captureId, encounters.captureId))
    .innerJoin(terms, eq(terms.id, encounters.termId))
    .where(isNull(encounters.captureMediaId))
    .orderBy(
      asc(encounters.id),
      asc(captureMedia.subtitleStartMs),
      asc(captureMedia.id),
    );

  const groups = new Map<string, EncounterGroup>();
  for (const row of rows) {
    const group = groups.get(row.encounterId) ?? {
      captureId: row.captureId,
      surfaceForm: row.surfaceForm,
      canonicalForm: row.canonicalForm,
      frames: [],
    };
    group.frames.push({
      id: row.frameId,
      isPrimary: row.isPrimary,
      contextText: row.contextText,
      subtitleStartMs: row.subtitleStartMs,
    });
    groups.set(row.encounterId, group);
  }

  let matched = 0;
  let applied = 0;
  let ambiguous = 0;
  let unmatched = 0;

  for (const [encounterId, group] of groups) {
    const sourceFrames = group.frames.filter((frame) => !frame.isPrimary);
    let matches: CandidateFrame[] = [];
    for (const form of [group.surfaceForm, group.canonicalForm]) {
      matches = findFramesByForm(sourceFrames, form);
      if (matches.length > 0) break;
    }

    if (matches.length === 0) {
      unmatched += 1;
      continue;
    }
    if (matches.length > 1) {
      ambiguous += 1;
      console.log(`AMBIGUOUS ${encounterId} capture=${group.captureId} matches=${matches.map((frame) => frame.id).join(",")}`);
      continue;
    }

    matched += 1;
    const frame = matches[0]!;
    const range = frame.subtitleStartMs === null ? "" : ` start=${frame.subtitleStartMs}ms`;
    console.log(`${apply ? "APPLY" : "WOULD APPLY"} ${encounterId} -> ${frame.id}${range}`);
    if (apply) {
      await database.db
        .update(encounters)
        .set({ captureMediaId: frame.id, updatedAt: new Date() })
        .where(eq(encounters.id, encounterId));
      applied += 1;
    }
  }

  console.log(
    `${apply ? "Applied" : "Dry run"} — scanned ${groups.size} encounters without a frame; matched ${matched}; applied ${applied}; ambiguous ${ambiguous}; unmatched ${unmatched}.`,
  );
  if (!apply && matched > 0) console.log("Re-run with --apply to write these matches.");
} finally {
  await database.client.close();
}
