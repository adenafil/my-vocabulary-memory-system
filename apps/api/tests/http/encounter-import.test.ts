import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { EncounterService } from "../../src/modules/encounters/encounter.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { TermService } from "../../src/modules/terms/term.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeEncounterRepository } from "../helpers/fake-encounter-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { FakeTermRepository } from "../helpers/fake-term-repository";
import { testConfig } from "../helpers/test-config";

type CaptureJson = {
  id: string;
  status: string;
  translation: string | null;
  threadItems: Array<{ id: string; position: number; text: string; translation: string | null }>;
  encounters: Array<{ id: string; termId: string; threadItemId: string | null; surfaceForm: string | null; meaningInContext: string | null; recognition: string; note: string | null }>;
};

type ImportResultJson = {
  createdTerms: number;
  reusedTerms: number;
  createdEncounters: number;
  skipped: number;
  translationSaved: boolean;
  items: Array<{ canonicalForm: string; termId: string; termStatus: string; encounterId: string | null; encounterStatus: string }>;
};

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const terms = new FakeTermRepository();
const encounters = new FakeEncounterRepository(terms, captures);
const authService = new AuthService(authRepository, testConfig.SESSION_TTL_SECONDS);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60, encounters);
const encounterService = new EncounterService(encounters, captures, terms);
const termService = new TermService(terms, { encounters, captures, storage, temporaryUrlTtlSeconds: 60 });
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  encounterService,
  termService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});
let cookie = "";

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    email: "owner@wordkeep.test",
    passwordHash: await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4_096,
      timeCost: 1,
    }),
  });
  const response = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@wordkeep.test", password: "correct horse battery staple" }),
  });
  cookie = response.headers.get("set-cookie") ?? "";
});

beforeEach(() => {
  captures.captures.clear();
  captures.threadItems.clear();
  encounters.encounters.clear();
  terms.terms.clear();
  storage.reset();
});

async function createTextCapture(text = "He nagged him again, then complied."): Promise<CaptureJson> {
  const response = await app.request("/api/v1/captures/text", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ textContent: text }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { capture: CaptureJson }).capture;
}

async function createTerm(canonicalForm: string, partOfSpeech: string) {
  const response = await app.request("/api/v1/terms", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ canonicalForm, partOfSpeech }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { term: { id: string; canonicalForm: string; partOfSpeech: string } }).term;
}

function importEncounters(captureId: string, body: Record<string, unknown>) {
  return app.request(`/api/v1/captures/${captureId}/encounters/import`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function getCapture(captureId: string): Promise<CaptureJson> {
  const response = await app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
  expect(response.status).toBe(200);
  return (await response.json() as { capture: CaptureJson }).capture;
}

describe("capture encounter import API", () => {
  test("requires authentication", async () => {
    const capture = await createTextCapture();
    const response = await app.request(`/api/v1/captures/${capture.id}/encounters/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: [{ canonicalForm: "nag", partOfSpeech: "verb" }] }),
    });
    expect(response.status).toBe(401);
  });

  test("reuses an existing term by form and part of speech, creates missing terms, and links encounters", async () => {
    const existing = await createTerm("nag", "verb");
    const capture = await createTextCapture();
    expect(capture.status).toBe("inbox");

    const response = await importEncounters(capture.id, {
      items: [
        { canonicalForm: "nag", partOfSpeech: "verb", surfaceForm: "nagged", meaningInContext: "**Makna Kamus:** mengomeli", recognition: null, note: "Dipakai bercanda." },
        { canonicalForm: "comply", partOfSpeech: "verb", surfaceForm: "complied", meaningInContext: "**Makna Kamus:** menuruti" },
      ],
    });
    expect(response.status).toBe(201);
    const result = await response.json() as ImportResultJson;
    expect(result).toMatchObject({ createdTerms: 1, reusedTerms: 1, createdEncounters: 2, skipped: 0 });
    expect(result.items[0]).toMatchObject({ canonicalForm: "nag", termId: existing.id, termStatus: "reused", encounterStatus: "created" });
    expect(result.items[1]).toMatchObject({ canonicalForm: "comply", termStatus: "created", encounterStatus: "created" });
    expect(terms.terms.size).toBe(2);

    const updatedCapture = await getCapture(capture.id);
    expect(updatedCapture.status).toBe("in_progress");
    expect(updatedCapture.encounters).toHaveLength(2);
    const nagEncounter = updatedCapture.encounters.find(encounter => encounter.termId === existing.id)!;
    expect(nagEncounter).toMatchObject({
      surfaceForm: "nagged",
      meaningInContext: "**Makna Kamus:** mengomeli",
      recognition: "unknown",
      note: "Dipakai bercanda.",
    });
  });

  test("skips duplicates at the same capture anchor while keeping the first encounter intact", async () => {
    const capture = await createTextCapture();
    const items = [
      { canonicalForm: "fold", partOfSpeech: "noun", surfaceForm: "fold", meaningInContext: "kelompok" },
      { canonicalForm: "nag", partOfSpeech: "verb", surfaceForm: "nagged", meaningInContext: "mengomeli" },
    ];
    expect((await importEncounters(capture.id, { items })).status).toBe(201);

    const response = await importEncounters(capture.id, {
      items: [{ canonicalForm: "fold", partOfSpeech: "noun", meaningInContext: "updated meaning that should be skipped" }, { canonicalForm: "comply", partOfSpeech: "verb" }],
    });
    expect(response.status).toBe(201);
    const result = await response.json() as ImportResultJson;
    expect(result).toMatchObject({ createdTerms: 1, reusedTerms: 1, createdEncounters: 1, skipped: 1 });
    expect(result.items[0]).toMatchObject({ canonicalForm: "fold", encounterId: null, encounterStatus: "skipped" });
    expect(result.items[1]).toMatchObject({ canonicalForm: "comply", encounterStatus: "created" });

    const updatedCapture = await getCapture(capture.id);
    expect(updatedCapture.encounters).toHaveLength(3);
    const fold = terms.terms.get(updatedCapture.encounters.find(encounter => encounter.surfaceForm === "fold")!.termId)!;
    expect(updatedCapture.encounters.find(encounter => encounter.termId === fold.id)!.meaningInContext).toBe("kelompok");
  });

  test("anchors encounters to a Thread paragraph and allows the same term on a different paragraph", async () => {
    const capture = await createTextCapture("First paragraph.\n\nSecond paragraph.");
    const threadResponse = await app.request(`/api/v1/captures/${capture.id}/thread`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ items: [{ text: "First paragraph." }, { text: "Second paragraph." }] }),
    });
    expect(threadResponse.status).toBe(200);
    const withThread = await getCapture(capture.id);
    const [first, second] = withThread.threadItems.map(item => item.id) as [string, string];

    const firstResponse = await importEncounters(capture.id, {
      threadItemId: first,
      items: [{ canonicalForm: "fold", partOfSpeech: "noun" }],
    });
    expect(firstResponse.status).toBe(201);
    const repeatFirst = await importEncounters(capture.id, {
      threadItemId: first,
      items: [{ canonicalForm: "fold", partOfSpeech: "noun" }],
    });
    expect((await repeatFirst.json() as ImportResultJson)).toMatchObject({ skipped: 1, createdEncounters: 0 });
    const secondResponse = await importEncounters(capture.id, {
      threadItemId: second,
      items: [{ canonicalForm: "fold", partOfSpeech: "noun" }],
    });
    expect(secondResponse.status).toBe(201);
    expect((await secondResponse.json() as ImportResultJson)).toMatchObject({ createdEncounters: 1, skipped: 0 });

    const updated = await getCapture(capture.id);
    expect(updated.encounters.filter(encounter => encounter.threadItemId === first)).toHaveLength(1);
    expect(updated.encounters.filter(encounter => encounter.threadItemId === second)).toHaveLength(1);
    expect(terms.terms.size).toBe(1);
  });

  test("uses an explicitly chosen term even when the item's part of speech differs", async () => {
    const lightNoun = await createTerm("light", "noun");
    const capture = await createTextCapture();

    const response = await importEncounters(capture.id, {
      items: [{ termId: lightNoun.id, canonicalForm: "light", partOfSpeech: "adjective", surfaceForm: "light" }],
    });
    expect(response.status).toBe(201);
    const result = await response.json() as ImportResultJson;
    expect(result).toMatchObject({ createdTerms: 0, reusedTerms: 1, createdEncounters: 1, skipped: 0 });
    expect(result.items[0]).toMatchObject({ termId: lightNoun.id, termStatus: "reused" });
    expect(terms.terms.size).toBe(1);
  });

  test("saves the section 1 translation together with imported encounters", async () => {
    const capture = await createTextCapture();
    const translation = "## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Dia mengomeliku lagi.\n\n- **Terjemahan Kata per Kata:**\n  - **nagged** = mengomeli";
    const response = await importEncounters(capture.id, {
      translation,
      items: [{ canonicalForm: "nag", partOfSpeech: "verb", surfaceForm: "nagged", meaningInContext: "mengomeli" }],
    });
    expect(response.status).toBe(201);
    const result = await response.json() as ImportResultJson;
    expect(result).toMatchObject({ createdEncounters: 1, translationSaved: true });

    const updated = await getCapture(capture.id);
    expect(updated.status).toBe("in_progress");
    expect(updated.translation).toBe(translation);
    expect(updated.encounters).toHaveLength(1);
  });

  test("saves a translation-only import and anchors paragraph translations independently", async () => {
    const capture = await createTextCapture("First paragraph.\n\nSecond paragraph.");
    const threadResponse = await app.request(`/api/v1/captures/${capture.id}/thread`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ items: [{ text: "First paragraph." }, { text: "Second paragraph." }] }),
    });
    expect(threadResponse.status).toBe(200);
    const [first, second] = (await getCapture(capture.id)).threadItems.map(item => item.id) as [string, string];

    const pageTranslation = "## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Terjemahan halaman.";
    const pageResponse = await importEncounters(capture.id, { translation: pageTranslation, items: [] });
    expect(pageResponse.status).toBe(201);
    expect(await pageResponse.json() as ImportResultJson).toMatchObject({ createdEncounters: 0, translationSaved: true });

    const paragraphTranslation = "## 1. Terjemahan Bahasa Indonesia\n\n- **Terjemahan Natural:** Paragraf pertama.";
    const paragraphResponse = await importEncounters(capture.id, { threadItemId: first, translation: paragraphTranslation, items: [] });
    expect(paragraphResponse.status).toBe(201);
    expect(await paragraphResponse.json() as ImportResultJson).toMatchObject({ createdEncounters: 0, translationSaved: true });

    const updated = await getCapture(capture.id);
    expect(updated.translation).toBe(pageTranslation);
    expect(updated.threadItems.find(item => item.id === first)?.translation).toBe(paragraphTranslation);
    expect(updated.threadItems.find(item => item.id === second)?.translation).toBeNull();
    expect(updated.status).toBe("in_progress");
  });

  test("rejects invalid anchors, unknown terms, empty imports, and oversized translations", async () => {
    const capture = await createTextCapture();
    expect((await importEncounters(capture.id, { items: [] })).status).toBe(400);
    expect((await importEncounters(capture.id, { items: [], translation: "   " })).status).toBe(400);
    expect((await importEncounters(capture.id, { items: [], translation: "x".repeat(10_001) })).status).toBe(400);
    expect((await importEncounters(capture.id, { items: [], translation: "Halo.", threadItemId: crypto.randomUUID() })).status).toBe(404);
    expect((await importEncounters(capture.id, { items: [{ canonicalForm: "nag", partOfSpeech: "verb" }], threadItemId: crypto.randomUUID() })).status).toBe(404);
    expect((await importEncounters(capture.id, { items: [{ canonicalForm: "nag", partOfSpeech: "verb" }], captureMediaId: crypto.randomUUID() })).status).toBe(404);
    expect((await importEncounters(capture.id, { items: [{ termId: crypto.randomUUID(), canonicalForm: "nag", partOfSpeech: "verb" }] })).status).toBe(404);
    expect((await importEncounters(crypto.randomUUID(), { items: [{ canonicalForm: "nag", partOfSpeech: "verb" }] })).status).toBe(404);
  });
});
