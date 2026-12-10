import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import type { EncounterRecord } from "../../src/modules/encounters/encounter.repository";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import type { TermRecord } from "../../src/modules/terms/term.repository";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
terms.linkedEncounters = encounters;
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const encounterService = new EncounterService(encounters, captures, terms);
const app = createApp({ config: testConfig, authService, captureService, termService, encounterService, readiness: new StaticReadinessCheck(), writeLog: () => {} });
let cookie = "";
let captureId = "";

beforeAll(async () => {
  authRepository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }) });
  const login = await app.request("/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }) });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(async () => {
  captures.captures.clear(); terms.terms.clear(); encounters.encounters.clear(); storage.reset();
  const created = await captures.create({ id: crypto.randomUUID(), kind: "image", textContent: null, objectKey: "display.webp", originalFilename: null, mimeType: "image/webp", byteSize: 20, width: 100, height: 100, contentHash: "hash" });
  captureId = created.id;
  if (created.objectKey) storage.objects.set(created.objectKey, { bytes: new Uint8Array(), metadata: { contentType: "image/webp" } });
});

describe("curation API", () => {
  test("partially updates a capture and clears explicitly nullable fields", async () => {
    const first = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status: "in_progress", contextText: "A useful sentence" }) });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ capture: { status: "in_progress", contextText: "A useful sentence", translation: null } });
    const second = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: null }) });
    expect(await second.json()).toMatchObject({ capture: { status: "in_progress", contextText: null } });
  });

  test("edits cue timing on an unmerged YouTube moment", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, {
      ...current,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 90_000,
      subtitleEndMs: 91_500,
    });

    const response = await app.request(`/api/v1/captures/${captureId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 89_500, subtitleEndMs: 91_000 }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      capture: { subtitleStartMs: 89_500, subtitleEndMs: 91_000, status: "in_progress" },
    });
  });

  test("edits the continuous window of a merged YouTube moment", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, {
      ...current,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 90_000,
      subtitleEndMs: 96_000,
      frameCount: 3,
    });

    const response = await app.request(`/api/v1/captures/${captureId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 89_500, subtitleEndMs: 95_000 }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      capture: { subtitleStartMs: 89_500, subtitleEndMs: 95_000, frameCount: 3 },
    });
  });

  test("rejects cue timing that is incomplete, inverted, or not YouTube", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, {
      ...current,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 90_000,
      subtitleEndMs: 91_500,
    });

    const incomplete = await app.request(`/api/v1/captures/${captureId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 89_500 }),
    });
    expect(incomplete.status).toBe(400);

    const inverted = await app.request(`/api/v1/captures/${captureId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 91_500, subtitleEndMs: 90_000 }),
    });
    expect(inverted.status).toBe(400);

    captures.captures.set(captureId, {
      ...captures.captures.get(captureId)!,
      frameCount: 2,
      sourceType: "film",
      sourceUrl: null,
    });
    const unsupported = await app.request(`/api/v1/captures/${captureId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ subtitleStartMs: 89_500, subtitleEndMs: 91_000 }),
    });
    expect(unsupported.status).toBe(400);
    expect((await unsupported.json() as { error: { code: string } }).error.code).toBe("CAPTURE_TIMING_UNSUPPORTED");
  });

  test("marks manually written Context and stops pending OCR", async () => {
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: "A useful sentence" }) });
    expect(await response.json()).toMatchObject({ capture: { contextText: "A useful sentence", contextSource: "manual", ocrStatus: "skipped" } });
  });

  test("keeps OCR provenance when the autofilled text is saved unchanged", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, { ...current, contextText: "Auto-extracted sentence", contextSource: "ocr", ocrStatus: "applied" });
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: "Auto-extracted sentence" }) });
    expect(await response.json()).toMatchObject({ capture: { contextSource: "ocr", ocrStatus: "applied" } });
  });

  test("turns edited OCR Context into manual provenance", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, { ...current, contextText: "Auto-extracted sentence", contextSource: "ocr", ocrStatus: "applied" });
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: "Edited by the owner" }) });
    expect(await response.json()).toMatchObject({ capture: { contextText: "Edited by the owner", contextSource: "manual", ocrStatus: "applied" } });
  });

  test("clearing Context dismisses background OCR", async () => {
    const current = captures.captures.get(captureId)!;
    captures.captures.set(captureId, { ...current, contextText: "Auto-extracted sentence", contextSource: "ocr", ocrStatus: "applied" });
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: null }) });
    expect(await response.json()).toMatchObject({ capture: { contextText: null, contextSource: null, ocrStatus: "dismissed" } });
  });

  test("moves an inbox capture to in progress on the first field edit", async () => {
    const response = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contextText: "A useful sentence" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ capture: { status: "in_progress", contextText: "A useful sentence" } });
  });

  test("respects an explicit status instead of auto-promoting", async () => {
    const archived = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status: "archived", personalNote: "Not now" }) });
    expect(await archived.json()).toMatchObject({ capture: { status: "archived" } });
  });

  test("keeps curated and archived captures on field edits", async () => {
    for (const status of ["curated", "archived"] as const) {
      await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ status }) });
      const edited = await app.request(`/api/v1/captures/${captureId}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ translation: "A translation" }) });
      expect(await edited.json()).toMatchObject({ capture: { status, translation: "A translation" } });
    }
  });

  test("moves an inbox capture to in progress when linking a term", async () => {
    const created = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "link test", partOfSpeech: "noun" }) });
    const { term } = await created.json() as { term: TermRecord };
    const linked = await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id }) });
    expect(linked.status).toBe(201);
    const detail = await app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
    expect(await detail.json()).toMatchObject({ capture: { status: "in_progress" } });
  });
  test("creates one normalized term and links an encounter with nullable recognition", async () => {
    const created = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "  Shell   Out ", partOfSpeech: "phrasal verb" }) });
    expect(created.status).toBe(201);
    const { term } = await created.json() as { term: TermRecord };
    expect(term.normalizedForm).toBe("shell out");
    const duplicate = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "SHELL OUT", partOfSpeech: "phrasal verb" }) });
    expect(duplicate.status).toBe(409);
    const linked = await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: term.id, surfaceForm: "shelled out", recognition: null }) });
    expect(linked.status).toBe(201);
    const detail = await app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
    expect(await detail.json()).toMatchObject({ capture: { encounters: [{ recognition: "unknown", surfaceForm: "shelled out", term: { canonicalForm: "Shell   Out" } }] } });
  });

  test("allows the same spelling as separate terms per part of speech", async () => {
    const noun = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "noun" }) });
    expect(noun.status).toBe(201);
    const adjective = await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "Light", partOfSpeech: "adjective" }) });
    expect(adjective.status).toBe(201);
    const { term } = await adjective.json() as { term: TermRecord };
    expect(term.normalizedForm).toBe("light");
    expect(term.partOfSpeech).toBe("adjective");
  });

  test("updates a term and rejects a move onto an existing form and part of speech", async () => {
    const noun = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "noun" }) })).json() as { term: TermRecord };
    const adjective = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "light", partOfSpeech: "adjective" }) })).json() as { term: TermRecord };
    const renamed = await app.request(`/api/v1/terms/${noun.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ generalNote: "Not heavy." }) });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ term: { generalNote: "Not heavy." } });
    const clash = await app.request(`/api/v1/terms/${noun.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ partOfSpeech: "adjective" }) });
    expect(clash.status).toBe(409);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ generalNote: "Missing." }) })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${adjective.term.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({}) })).status).toBe(400);
  });

  test("reassigns one encounter to another term without touching siblings", async () => {
    const baik = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "baik", partOfSpeech: "adjective" }) })).json() as { term: TermRecord };
    const bail = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "bail", partOfSpeech: "verb" }) })).json() as { term: TermRecord };
    const first = await (await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: baik.term.id, surfaceForm: "baik" }) })).json() as { encounter: EncounterRecord };
    await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: baik.term.id, surfaceForm: "baik lagi" }) });

    const moved = await app.request(`/api/v1/encounters/${first.encounter.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: bail.term.id }) });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ encounter: { id: first.encounter.id, termId: bail.term.id, surfaceForm: "baik" } });

    const baikDetail = await (await app.request(`/api/v1/terms/${baik.term.id}`, { headers: { cookie } })).json() as { encounterCount: number };
    const bailDetail = await (await app.request(`/api/v1/terms/${bail.term.id}`, { headers: { cookie } })).json() as { encounterCount: number };
    expect(baikDetail.encounterCount).toBe(1);
    expect(bailDetail.encounterCount).toBe(1);
  });

  test("rejects encounter reassignment onto a missing term or encounter", async () => {
    const baik = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "baik" }) })).json() as { term: TermRecord };
    const linked = await (await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: baik.term.id }) })).json() as { encounter: EncounterRecord };
    expect((await app.request(`/api/v1/encounters/${linked.encounter.id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: crypto.randomUUID() }) })).status).toBe(404);
    expect((await app.request(`/api/v1/encounters/${crypto.randomUUID()}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: baik.term.id }) })).status).toBe(404);
    expect(encounters.encounters.get(linked.encounter.id)?.termId).toBe(baik.term.id);
  });

  test("merges a mistyped term into the correct term and deletes the source", async () => {
    const baik = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "baik", generalNote: "Typo source note." }) })).json() as { term: TermRecord };
    const bail = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "bail" }) })).json() as { term: TermRecord };
    await app.request(`/api/v1/captures/${captureId}/encounters`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ termId: baik.term.id, surfaceForm: "baik" }) });

    const merged = await app.request(`/api/v1/terms/${baik.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: bail.term.id }) });
    expect(merged.status).toBe(200);
    expect(await merged.json()).toMatchObject({ term: { id: bail.term.id, generalNote: "Typo source note." }, movedEncounters: 1, movedReviews: 0 });

    expect((await app.request(`/api/v1/terms/${baik.term.id}`, { headers: { cookie } })).status).toBe(404);
    const bailDetail = await (await app.request(`/api/v1/terms/${bail.term.id}`, { headers: { cookie } })).json() as { encounterCount: number; encounters: Array<{ surfaceForm: string | null }> };
    expect(bailDetail.encounterCount).toBe(1);
    expect(bailDetail.encounters[0]?.surfaceForm).toBe("baik");
  });

  test("keeps the target note unless an explicit merge note is given", async () => {
    const source = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "colur", generalNote: "Source note." }) })).json() as { term: TermRecord };
    const target = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "color", generalNote: "Target note." }) })).json() as { term: TermRecord };
    const merged = await app.request(`/api/v1/terms/${source.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: target.term.id, generalNote: "Merged note." }) });
    expect(await merged.json()).toMatchObject({ term: { generalNote: "Merged note." } });

    const secondSource = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "behavour", generalNote: "Source note." }) })).json() as { term: TermRecord };
    const kept = await app.request(`/api/v1/terms/${secondSource.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: target.term.id }) });
    expect(await kept.json()).toMatchObject({ term: { generalNote: "Merged note." } });
  });

  test("treats a blank target note as absent when resolving the merge note", async () => {
    const source = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "colur", generalNote: "Source note." }) })).json() as { term: TermRecord };
    const target = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "color", generalNote: "" }) })).json() as { term: TermRecord };
    const merged = await app.request(`/api/v1/terms/${source.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: target.term.id }) });
    expect(merged.status).toBe(200);
    expect(await merged.json()).toMatchObject({ term: { generalNote: "Source note." } });
  });

  test("rejects invalid merges", async () => {
    const term = await (await app.request("/api/v1/terms", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ canonicalForm: "solo" }) })).json() as { term: TermRecord };
    expect((await app.request(`/api/v1/terms/${term.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: term.term.id }) })).status).toBe(400);
    expect((await app.request(`/api/v1/terms/${term.term.id}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: crypto.randomUUID() }) })).status).toBe(404);
    expect((await app.request(`/api/v1/terms/${crypto.randomUUID()}/merge`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ targetTermId: term.term.id }) })).status).toBe(404);
    expect(terms.terms.has(term.term.id)).toBe(true);
  });
});
