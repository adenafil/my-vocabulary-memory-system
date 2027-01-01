import { asc, eq, isNull } from "drizzle-orm";
import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { captures, captureMedia, captureThreadItems, encounters, terms } from "../src/db/schema";
import { resolveEncounterFrame, type ResolvableFrame } from "../src/modules/captures/capture-frames";

function usage(): never {
  console.log(`Usage: bun run encounters:backfill-frames [--apply]

Merged captures keep their frames in capture_media, and each encounter can
point at the frame it came from. Encounters created before frame linking stay
null, so the review card falls back to the primary frame.

This script uses the same resolver as the API: it matches an encounter's
surface form (then the term's canonical form) against each frame's subtitle
text, and uses the encounter's anchored paragraph and capture context to break
ties or find a frame when the form does not appear. Only confident,
non-primary frame resolutions are written. Ambiguous encounters are reported
and left untouched, as are encounters that resolve to the primary frame.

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
  captureContextText: string | null;
  threadItemText: string | null;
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
      captureContextText: captures.contextText,
      threadItemText: captureThreadItems.text,
      frameId: captureMedia.id,
      isPrimary: captureMedia.isPrimary,
      contextText: captureMedia.contextText,
      subtitleStartMs: captureMedia.subtitleStartMs,
    })
    .from(encounters)
    .innerJoin(captures, eq(captures.id, encounters.captureId))
    .innerJoin(captureMedia, eq(captureMedia.captureId, encounters.captureId))
    .innerJoin(terms, eq(terms.id, encounters.termId))
    .leftJoin(captureThreadItems, eq(captureThreadItems.id, encounters.threadItemId))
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
      captureContextText: row.captureContextText,
      threadItemText: row.threadItemText,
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
    const resolution = resolveEncounterFrame({
      frames: group.frames,
      captureMediaId: null,
      forms: [group.surfaceForm, group.canonicalForm],
      contextTexts: [group.threadItemText, group.captureContextText],
    });

    if (resolution.reason === "ambiguous") {
      ambiguous += 1;
      console.log(`AMBIGUOUS ${encounterId} capture=${group.captureId} matches=${(resolution.candidateFrameIds ?? []).join(",")}`);
      continue;
    }

    const frame = resolution.frameId
      ? group.frames.find((candidate) => candidate.id === resolution.frameId) ?? null
      : null;
    if (!frame || frame.isPrimary) {
      unmatched += 1;
      continue;
    }

    matched += 1;
    const range = frame.subtitleStartMs === null ? "" : ` start=${frame.subtitleStartMs}ms`;
    console.log(`${apply ? "APPLY" : "WOULD APPLY"} ${encounterId} -> ${frame.id}${range} reason=${resolution.reason}`);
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
