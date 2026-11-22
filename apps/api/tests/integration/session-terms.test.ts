import { expect, test } from "bun:test";
import { SQL } from "bun";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { runMigrations } from "../../src/db/migrate";
import * as schema from "../../src/db/schema";
import { AppError } from "../../src/http/errors";
import { DrizzleCaptureSessionRepository } from "../../src/modules/capture-sessions/capture-session.repository";
import { DrizzleSessionTermRepository } from "../../src/modules/capture-sessions/session-term.repository";
import { SessionTermService } from "../../src/modules/capture-sessions/session-term.service";

const testDatabaseUrl = Bun.env.TEST_DATABASE_URL;
const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest("lists a session's term encounters with filters, counts, and stable pages", async () => {
  if (!testDatabaseUrl) return;
  const databaseName = new URL(testDatabaseUrl).pathname.slice(1).toLocaleLowerCase("en-US");
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must target a database whose name contains 'test'.");
  }

  const client = new SQL({ url: testDatabaseUrl, max: 1 });
  const db = drizzle({ client, schema });
  const sessions = new DrizzleCaptureSessionRepository(db);
  const service = new SessionTermService(
    sessions,
    new DrizzleSessionTermRepository(db),
    { createTemporaryReadUrl: async (objectKey: string) => `https://storage.test/${objectKey}?ttl=60` },
    60,
  );

  const suffix = crypto.randomUUID().slice(0, 8);
  const ids = {
    session: crypto.randomUUID(),
    otherSession: crypto.randomUUID(),
    captureOne: crypto.randomUUID(),
    captureTwo: crypto.randomUUID(),
    captureOutside: crypto.randomUUID(),
    termAlpha: crypto.randomUUID(),
    termBeta: crypto.randomUUID(),
    termGamma: crypto.randomUUID(),
    encounterOne: crypto.randomUUID(),
    encounterTwo: crypto.randomUUID(),
    encounterThree: crypto.randomUUID(),
    encounterOutside: crypto.randomUUID(),
  };
  const captureIds = [ids.captureOne, ids.captureTwo, ids.captureOutside];
  const termIds = [ids.termAlpha, ids.termBeta, ids.termGamma];

  try {
    await runMigrations(db);
    await db.insert(schema.captureSessions).values([
      { id: ids.session, name: "Term session" },
      { id: ids.otherSession, name: "Another session" },
    ]);
    await db.insert(schema.captures).values([
      {
        id: ids.captureOne,
        kind: "text",
        textContent: "A passage with alpha and beta.",
        captureSessionId: ids.session,
        status: "curated",
      },
      {
        id: ids.captureTwo,
        kind: "image",
        objectKey: `captures/test/${ids.captureTwo}/display.webp`,
        originalFilename: "page.webp",
        mimeType: "image/webp",
        byteSize: 100,
        width: 100,
        height: 50,
        captureSessionId: ids.session,
        status: "in_progress",
        contextText: "Alpha appears again here.",
      },
      {
        id: ids.captureOutside,
        kind: "text",
        textContent: "Gamma belongs elsewhere.",
        captureSessionId: ids.otherSession,
        status: "curated",
      },
    ]);
    await db.insert(schema.terms).values([
      { id: ids.termAlpha, canonicalForm: `alpha ${suffix}`, normalizedForm: `alpha ${suffix}`, partOfSpeech: "noun" },
      { id: ids.termBeta, canonicalForm: `beta ${suffix}`, normalizedForm: `beta ${suffix}`, partOfSpeech: "" },
      { id: ids.termGamma, canonicalForm: `gamma ${suffix}`, normalizedForm: `gamma ${suffix}`, partOfSpeech: "" },
    ]);
    await db.insert(schema.encounters).values([
      { id: ids.encounterOne, captureId: ids.captureOne, termId: ids.termAlpha, meaningInContext: "first alpha", createdAt: new Date("2026-01-01T00:00:00.000Z") },
      { id: ids.encounterTwo, captureId: ids.captureTwo, termId: ids.termAlpha, meaningInContext: "second alpha", createdAt: new Date("2026-01-02T00:00:00.000Z") },
      { id: ids.encounterThree, captureId: ids.captureOne, termId: ids.termBeta, meaningInContext: "only beta", createdAt: new Date("2026-01-03T00:00:00.000Z") },
      { id: ids.encounterOutside, captureId: ids.captureOutside, termId: ids.termGamma, meaningInContext: "outside gamma", createdAt: new Date("2026-01-04T00:00:00.000Z") },
    ]);

    const first = await service.list({ sessionId: ids.session, sort: "recent", limit: 2 });
    expect(first.entries.map((entry) => entry.id)).toEqual([ids.encounterThree, ids.encounterTwo]);
    expect(first.counts).toEqual({ termCount: 2, encounterCount: 3, captureCount: 2 });
    expect(first.nextCursor).not.toBeNull();
    expect(first.entries.find((entry) => entry.id === ids.encounterTwo)?.capture.imageUrl)
      .toBe(`https://storage.test/captures/test/${ids.captureTwo}/display.webp?ttl=60`);

    const second = await service.list({ sessionId: ids.session, sort: "recent", limit: 2, cursor: first.nextCursor! });
    expect(second.entries.map((entry) => entry.id)).toEqual([ids.encounterOne]);
    expect(second.counts).toBeNull();
    expect(second.nextCursor).toBeNull();

    const alpha = await service.list({ sessionId: ids.session, sort: "alpha", limit: 2 });
    expect(alpha.entries.map((entry) => entry.id)).toEqual([ids.encounterTwo, ids.encounterOne]);
    const alphaSecond = await service.list({ sessionId: ids.session, sort: "alpha", limit: 2, cursor: alpha.nextCursor! });
    expect(alphaSecond.entries.map((entry) => entry.id)).toEqual([ids.encounterThree]);

    const search = await service.list({ sessionId: ids.session, sort: "recent", limit: 10, query: "beta" });
    expect(search.entries.map((entry) => entry.id)).toEqual([ids.encounterThree]);
    expect(search.counts).toEqual({ termCount: 1, encounterCount: 1, captureCount: 1 });

    expect(first.entries.some((entry) => entry.id === ids.encounterOutside)).toBe(false);

    await expect(service.list({ sessionId: ids.session, sort: "alpha", limit: 2, cursor: first.nextCursor! }))
      .rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
    await expect(service.list({ sessionId: ids.session, sort: "recent", limit: 2, cursor: first.nextCursor!, query: "beta" }))
      .rejects.toBeInstanceOf(AppError);
    await expect(service.list({ sessionId: crypto.randomUUID(), sort: "recent", limit: 2 }))
      .rejects.toMatchObject({ code: "CAPTURE_SESSION_NOT_FOUND", status: 404 });
  } finally {
    await db.delete(schema.captures).where(inArray(schema.captures.id, captureIds));
    await db.delete(schema.terms).where(inArray(schema.terms.id, termIds));
    await db.delete(schema.captureSessions).where(inArray(schema.captureSessions.id, [ids.session, ids.otherSession]));
    await client.close();
  }
});
