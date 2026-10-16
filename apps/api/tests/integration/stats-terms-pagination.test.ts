import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { DrizzleStatsRepository } from "../../src/modules/stats/stats.repository";
import { StatsService } from "../../src/modules/stats/stats.service";
import { AppError } from "../../src/http/errors";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("pages term stats through the database without loading the whole collection per page", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleStatsRepository(db);
  const service = new StatsService(repository);

  const ids = {
    capture: "40000000-0000-4000-8000-000000000001",
    termAlpha: "40000000-0000-4000-8000-000000000002",
    termBravo: "40000000-0000-4000-8000-000000000003",
    termCharlie: "40000000-0000-4000-8000-000000000004",
    encounterOne: "40000000-0000-4000-8000-000000000005",
    encounterTwo: "40000000-0000-4000-8000-000000000006",
    encounterThree: "40000000-0000-4000-8000-000000000007",
    encounterUnicodeBlank: "40000000-0000-4000-8000-000000000015",
    encounterBlank: "40000000-0000-4000-8000-000000000014",
    encounterCharlieOlder: "40000000-0000-4000-8000-000000000016",
    rollbackTerm: "40000000-0000-4000-8000-000000000009",
    cascadeCapture: "40000000-0000-4000-8000-000000000010",
    cascadeTerm: "40000000-0000-4000-8000-000000000011",
    cascadeEncounter: "40000000-0000-4000-8000-000000000012",
    emptyCapture: "40000000-0000-4000-8000-000000000013",
  } as const;

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });

    await db.insert(schema.captures).values([
      {
        id: ids.capture,
        kind: "image",
        textContent: null,
        objectKey: `captures/test/${ids.capture}/display.webp`,
        thumbnailObjectKey: `captures/test/${ids.capture}/thumbnail.webp`,
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        contentHash: `hash-${ids.capture}`,
      },
    ]);
    await db.insert(schema.terms).values([
      { id: ids.termAlpha, canonicalForm: "alpha pagination", normalizedForm: "alpha pagination", partOfSpeech: "" },
      { id: ids.termBravo, canonicalForm: "bravo pagination", normalizedForm: "bravo pagination", partOfSpeech: "" },
      { id: ids.termCharlie, canonicalForm: "charlie pagination", normalizedForm: "charlie pagination", partOfSpeech: "" },
    ]);
    const now = new Date();
    const earlier = new Date(now.getTime() - 60_000);
    await db.insert(schema.encounters).values([
      { id: ids.encounterOne, captureId: ids.capture, termId: ids.termAlpha, meaningInContext: "first alpha meaning", createdAt: earlier },
      { id: ids.encounterTwo, captureId: ids.capture, termId: ids.termAlpha, meaningInContext: "latest alpha meaning", note: "alpha note", createdAt: now },
      { id: ids.encounterThree, captureId: ids.capture, termId: ids.termBravo, note: "bravo note", createdAt: now },
      { id: ids.encounterBlank, captureId: ids.capture, termId: ids.termBravo, meaningInContext: "   ", note: "", createdAt: now },
      { id: ids.encounterCharlieOlder, captureId: ids.capture, termId: ids.termCharlie, meaningInContext: "older charlie meaning", createdAt: earlier },
      { id: ids.encounterUnicodeBlank, captureId: ids.capture, termId: ids.termCharlie, meaningInContext: "\u00a0", note: "\ufeff", createdAt: now },
    ]);

    // Regression for missing subquery aliases: every sort must build and run.
    for (const sort of ["frequent", "recent", "alpha"] as const) {
      const page = await repository.listTermPage({ sort, limit: 10 });
      expect(page.length).toBeGreaterThanOrEqual(3);
    }
    const randomPage = await repository.listTermPage({ sort: "random", seed: "seed-one", limit: 10 });
    expect(randomPage.length).toBeGreaterThanOrEqual(3);
    expect(randomPage[0]?.randomKey).toMatch(/^[a-f0-9]{32}$/);

    // Random keyset pagination: the next page must run, not repeat the
    // previous row, and the same seed must produce a stable order.
    const randomFirst = await repository.listTermPage({ sort: "random", seed: "seed-one", limit: 1 });
    expect(randomFirst).toHaveLength(1);
    expect(randomFirst[0]?.randomKey).toMatch(/^[a-f0-9]{32}$/);
    const randomSecond = await repository.listTermPage({
      sort: "random",
      seed: "seed-one",
      limit: 1,
      cursor: { termId: randomFirst[0]!.termId, randomKey: randomFirst[0]!.randomKey! },
    });
    expect(randomSecond).toHaveLength(1);
    expect(randomSecond[0]?.termId).not.toBe(randomFirst[0]?.termId);
    const randomReplay = await repository.listTermPage({ sort: "random", seed: "seed-one", limit: 10 });
    expect(randomReplay.map((row) => row.termId)).toEqual(randomPage.map((row) => row.termId));

    // Latest excerpts surface the newest encounter where a meaning or note was
    // recorded, and stay absent for terms where nothing was recorded. Blank
    // newest encounters (including Unicode whitespace) must not shadow older
    // real content.
    const excerpts = await repository.latestEncountersForTerms([ids.termAlpha, ids.termBravo, ids.termCharlie]);
    expect(excerpts.find((row) => row.termId === ids.termAlpha)).toEqual({ termId: ids.termAlpha, meaningInContext: "latest alpha meaning", note: "alpha note" });
    expect(excerpts.find((row) => row.termId === ids.termBravo)).toEqual({ termId: ids.termBravo, meaningInContext: null, note: "bravo note" });
    expect(excerpts.find((row) => row.termId === ids.termCharlie)).toEqual({ termId: ids.termCharlie, meaningInContext: "older charlie meaning", note: null });

    const excerptPage = await service.terms({ sort: "frequent", limit: 10 });
    expect(excerptPage.terms.find((row) => row.termId === ids.termAlpha)?.latestEncounter).toEqual({ meaningInContext: "latest alpha meaning", note: "alpha note" });
    expect(excerptPage.terms.find((row) => row.termId === ids.termBravo)?.latestEncounter).toEqual({ meaningInContext: null, note: "bravo note" });
    expect(excerptPage.terms.find((row) => row.termId === ids.termCharlie)?.latestEncounter).toEqual({ meaningInContext: "older charlie meaning", note: null });

    // Triggers bump exactly once for a multi-row statement, and not at all
    // when the statement affects no rows.
    const revisionBefore = await repository.getTermListRevision();
    await db.insert(schema.terms).values([
      { id: "40000000-0000-4000-8000-000000000008", canonicalForm: "delta pagination", normalizedForm: "delta pagination", partOfSpeech: "" },
    ]);
    expect(await repository.getTermListRevision()).toBe(revisionBefore + 1);

    const beforeBulkUpdate = await repository.getTermListRevision();
    await db.update(schema.encounters).set({ note: "bulk revision test" }).where(inArray(schema.encounters.id, [ids.encounterOne, ids.encounterTwo, ids.encounterThree, ids.encounterBlank, ids.encounterUnicodeBlank, ids.encounterCharlieOlder]));
    expect(await repository.getTermListRevision()).toBe(beforeBulkUpdate + 1);

    const beforeEmptyUpdate = await repository.getTermListRevision();
    await db.update(schema.encounters).set({ note: "no rows" }).where(inArray(schema.encounters.id, ["40000000-0000-4000-8000-000000000099"]));
    expect(await repository.getTermListRevision()).toBe(beforeEmptyUpdate);

    const beforeRollback = await repository.getTermListRevision();
    await db.transaction(async (tx) => {
      await tx.insert(schema.terms).values({ id: ids.rollbackTerm, canonicalForm: "rollback pagination", normalizedForm: "rollback pagination", partOfSpeech: "" });
      throw new Error("rollback the revision update");
    }).catch(() => undefined);
    expect(await repository.getTermListRevision()).toBe(beforeRollback);

    const beforeTermDelete = await repository.getTermListRevision();
    await db.delete(schema.terms).where(inArray(schema.terms.id, ["40000000-0000-4000-8000-000000000008"]));
    expect(await repository.getTermListRevision()).toBe(beforeTermDelete + 1);

    // Deleting an empty capture does not change the term list revision.
    await db.insert(schema.captures).values({
      id: ids.emptyCapture,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.emptyCapture}/display.webp`,
      thumbnailObjectKey: `captures/test/${ids.emptyCapture}/thumbnail.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${ids.emptyCapture}`,
    });
    const beforeEmptyCaptureDelete = await repository.getTermListRevision();
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.emptyCapture]));
    expect(await repository.getTermListRevision()).toBe(beforeEmptyCaptureDelete);

    // PostgreSQL fires encounters' delete trigger for rows deleted by the
    // capture foreign-key cascade, so this still invalidates the term list.
    await db.insert(schema.captures).values({
      id: ids.cascadeCapture,
      kind: "image",
      textContent: null,
      objectKey: `captures/test/${ids.cascadeCapture}/display.webp`,
      thumbnailObjectKey: `captures/test/${ids.cascadeCapture}/thumbnail.webp`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${ids.cascadeCapture}`,
    });
    await db.insert(schema.terms).values({ id: ids.cascadeTerm, canonicalForm: "cascade pagination", normalizedForm: "cascade pagination", partOfSpeech: "" });
    await db.insert(schema.encounters).values({ id: ids.cascadeEncounter, captureId: ids.cascadeCapture, termId: ids.cascadeTerm });
    const beforeCascadeDelete = await repository.getTermListRevision();
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.cascadeCapture]));
    expect(await repository.getTermListRevision()).toBe(beforeCascadeDelete + 1);
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.cascadeTerm]));

    // Keyset traversal through the service.
    const first = await service.terms({ sort: "frequent", limit: 1 });
    expect(first.total).toBeGreaterThanOrEqual(3);
    expect(first.terms).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const second = await service.terms({ sort: "frequent", limit: 1, cursor: first.nextCursor! });
    expect(second.total).toBe(first.total);
    expect(second.terms).toHaveLength(1);
    expect(second.terms[0]?.termId).not.toBe(first.terms[0]?.termId);

    // A rename between pages invalidates the cursor instead of skipping a row.
    const renameFirst = await service.terms({ sort: "alpha", limit: 1 });
    await db.update(schema.terms).set({ canonicalForm: "aardvark pagination", normalizedForm: "aardvark pagination" }).where(inArray(schema.terms.id, [ids.termCharlie]));
    const stale = await service.terms({ sort: "alpha", limit: 1, cursor: renameFirst.nextCursor! }).catch((cause) => cause);
    expect(stale).toBeInstanceOf(AppError);
    expect((stale as AppError).code).toBe("TERM_LIST_CHANGED");
    expect((stale as AppError).status).toBe(409);
  } finally {
    await db.delete(schema.encounters).where(inArray(schema.encounters.id, [ids.encounterOne, ids.encounterTwo, ids.encounterThree, ids.encounterBlank, ids.encounterUnicodeBlank, ids.encounterCharlieOlder]));
    await db.delete(schema.terms).where(inArray(schema.terms.id, [ids.termAlpha, ids.termBravo, ids.termCharlie, ids.rollbackTerm, ids.cascadeTerm, "40000000-0000-4000-8000-000000000008"]));
    await db.delete(schema.captures).where(inArray(schema.captures.id, [ids.capture, ids.cascadeCapture, ids.emptyCapture]));
    await client.close();
  }
});
