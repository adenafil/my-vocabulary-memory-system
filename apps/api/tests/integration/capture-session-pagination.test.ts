import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "../../src/db/schema";
import { decodeSessionListCursor, encodeSessionListCursor, type SessionListCursor } from "../../src/modules/capture-sessions/capture-session-cursor";
import { DrizzleCaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

async function walkSessionIds(
  repository: DrizzleCaptureSessionRepository,
  limit: number,
  owned: ReadonlySet<string>,
): Promise<string[]> {
  const ids: string[] = [];
  let cursor: SessionListCursor | undefined;
  for (;;) {
    const { sessions, hasMore } = await repository.list({ limit, ...(cursor ? { cursor } : {}) });
    ids.push(...sessions.filter(session => owned.has(session.id)).map(session => session.id));
    if (!hasMore) break;
    const last = sessions.at(-1)!;
    cursor = decodeSessionListCursor(encodeSessionListCursor({ pinnedAt: last.pinnedAt, updatedAt: last.updatedAt, id: last.id }));
  }
  return ids;
}

integrationTest("paginates sessions without duplicates or skips across millisecond boundaries", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureSessionRepository(db);

  const ids = Array.from({ length: 9 }, () => crypto.randomUUID());
  const captureIds = [crypto.randomUUID(), crypto.randomUUID()];
  // Push rows into microsecond precision with several sharing one millisecond,
  // so page boundaries fall inside same-millisecond groups. Cursor comparisons
  // must truncate both sides to milliseconds or these rows skip/duplicate.
  const timestamps = [
    "2099-01-01 00:00:07.000123+00",
    "2099-01-01 00:00:06.000456+00",
    "2099-01-01 00:00:06.000789+00",
    "2099-01-01 00:00:06.000999+00",
    "2099-01-01 00:00:05.000321+00",
    "2099-01-01 00:00:04.000654+00",
    "2099-01-01 00:00:03.000987+00",
    "2099-01-01 00:00:02.000111+00",
    "2099-01-01 00:00:01.000222+00",
  ];

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values(ids.map((id, index) => ({ id, name: `Pagination session ${index}` })));
    for (const [index, id] of ids.entries()) {
      await db.execute(sql`UPDATE "capture_sessions" SET "updated_at" = ${timestamps[index]!}::timestamptz WHERE "id" = ${id}`);
    }
    // Pinned sessions sort before the unpinned tail. Two pinned rows share a
    // millisecond but carry different microseconds, so every pinned page
    // boundary exercises the truncated pinned-at cursor plus the id tiebreak.
    const pinnedTimestamps = [
      "2099-01-01 00:00:12.000123+00",
      "2099-01-01 00:00:12.000456+00",
      "2099-01-01 00:00:11.000789+00",
    ];
    for (const [index, pinnedTimestamp] of pinnedTimestamps.entries()) {
      await db.execute(sql`UPDATE "capture_sessions" SET "pinned_at" = ${pinnedTimestamp}::timestamptz WHERE "id" = ${ids[index]!}`);
    }
    await db.insert(schema.captures).values([
      {
        id: captureIds[0]!, status: "inbox" as const,
        objectKey: `captures/test/${captureIds[0]}/display.webp`,
        originalFilename: `${captureIds[0]}.jpeg`, mimeType: "image/webp", byteSize: 100, width: 100, height: 50,
        contentHash: `hash-${captureIds[0]}`, captureSessionId: ids[0],
      },
      {
        id: captureIds[1]!, status: "curated" as const,
        objectKey: `captures/test/${captureIds[1]}/display.webp`,
        originalFilename: `${captureIds[1]}.jpeg`, mimeType: "image/webp", byteSize: 100, width: 100, height: 50,
        contentHash: `hash-${captureIds[1]}`, captureSessionId: ids[0],
      },
    ]);

    const raw = await db.select({ id: schema.captureSessions.id, pinnedAt: schema.captureSessions.pinnedAt, updatedAt: schema.captureSessions.updatedAt }).from(schema.captureSessions).where(inArray(schema.captureSessions.id, ids));
    const expected = raw
      .sort((a, b) => {
        const aPinned = a.pinnedAt?.getTime() ?? null;
        const bPinned = b.pinnedAt?.getTime() ?? null;
        if (aPinned !== bPinned) {
          if (aPinned === null) return 1;
          if (bPinned === null) return -1;
          return bPinned - aPinned;
        }
        return b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1);
      })
      .map(row => row.id);
    expect(expected).toHaveLength(ids.length);
    const owned = new Set(ids);

    const firstWalk = await walkSessionIds(repository, 4, owned);
    expect(firstWalk).toEqual(expected);
    expect(new Set(firstWalk).size).toBe(expected.length);

    // A page size of one forces every boundary through the same-millisecond
    // groups, where the id tiebreak has to carry the traversal.
    expect(await walkSessionIds(repository, 1, owned)).toEqual(expected);

    const { sessions } = await repository.list({ limit: 50 });
    const withCaptures = sessions.find(session => session.id === ids[0]!);
    expect(withCaptures?.captureCount).toBe(2);
    expect(withCaptures?.inboxCount).toBe(1);
    expect(withCaptures?.curatedCount).toBe(1);
    expect(withCaptures?.inProgressCount).toBe(0);

    // Pinning only touches `pinned_at`; a daily book must not look edited.
    const beforePin = raw.find(row => row.id === ids[8]!)!;
    const pinned = await repository.setPinned(ids[8]!, new Date());
    expect(pinned?.updatedAt.getTime()).toBe(beforePin.updatedAt.getTime());
    const unpinned = await repository.setPinned(ids[8]!, null);
    expect(unpinned?.updatedAt.getTime()).toBe(beforePin.updatedAt.getTime());
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, ids));
    await client.close();
  }
});

integrationTest("searches sessions by relevance and keeps LIKE wildcards literal", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const repository = new DrizzleCaptureSessionRepository(db);

  const marker = `search-${crypto.randomUUID().slice(0, 8)}`;
  const ids = {
    exact: crypto.randomUUID(),
    prefix: crypto.randomUUID(),
    source: crypto.randomUUID(),
    percent: crypto.randomUUID(),
    percentX: crypto.randomUUID(),
    underscore: crypto.randomUUID(),
    underscoreE: crypto.randomUUID(),
  };
  const captureId = crypto.randomUUID();

  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    await db.insert(schema.captureSessions).values([
      { id: ids.exact, name: `Shameless ${marker}` },
      { id: ids.prefix, name: `Shameless ${marker} · S01E02` },
      { id: ids.source, name: `Reading notes ${marker}`, sourceTitle: `Shameless ${marker}` },
      { id: ids.percent, name: `100% notes ${marker}` },
      { id: ids.percentX, name: `100x notes ${marker}` },
      { id: ids.underscore, name: `S01_02 notes ${marker}` },
      { id: ids.underscoreE, name: `S01E02 notes ${marker}` },
    ]);
    await db.insert(schema.captures).values({
      id: captureId,
      status: "inbox" as const,
      objectKey: `captures/test/${captureId}/display.webp`,
      originalFilename: `${captureId}.jpeg`,
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 50,
      contentHash: `hash-${captureId}`,
      captureSessionId: ids.exact,
    });

    const byName = await repository.search(`shameless ${marker}`, 10);
    expect(byName.map(session => session.id)).toEqual([ids.exact, ids.prefix, ids.source]);
    expect(byName[0]?.captureCount).toBe(1);
    expect(byName[0]?.inboxCount).toBe(1);
    expect(byName[0]?.inProgressCount).toBe(0);
    expect(byName[0]?.curatedCount).toBe(0);
    expect(byName[0]?.archivedCount).toBe(0);
    expect(byName[0]?.pinnedAt).toBeNull();

    const percent = await repository.search(`100% notes ${marker}`, 10);
    expect(percent.map(session => session.id)).toEqual([ids.percent]);

    const underscore = await repository.search(`S01_02 notes ${marker}`, 10);
    expect(underscore.map(session => session.id)).toEqual([ids.underscore]);
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, [captureId]));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, Object.values(ids)));
    await client.close();
  }
});
