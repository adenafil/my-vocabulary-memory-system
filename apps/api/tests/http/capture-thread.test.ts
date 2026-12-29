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

type ThreadItemJson = {
  id: string;
  captureId: string;
  position: number;
  text: string;
  translation: string | null;
  startOffset: number | null;
  endOffset: number | null;
};

type CaptureJson = {
  id: string;
  status: string;
  threadItems: ThreadItemJson[];
  encounters: Array<{ id: string; threadItemId: string | null; termId: string }>;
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

async function createTextCapture(text = "First paragraph.\n\nSecond paragraph."): Promise<CaptureJson> {
  const response = await app.request("/api/v1/captures/text", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ textContent: text }),
  });
  expect(response.status).toBe(201);
  const body = await response.json() as { capture: CaptureJson };
  return body.capture;
}

function putThread(captureId: string, items: Array<Record<string, unknown>>) {
  return app.request(`/api/v1/captures/${captureId}/thread`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

function getCapture(captureId: string) {
  return app.request(`/api/v1/captures/${captureId}`, { headers: { cookie } });
}

describe("capture Thread API", () => {
  test("requires authentication for thread routes", async () => {
    const capture = await createTextCapture();
    expect((await app.request(`/api/v1/captures/${capture.id}/thread`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: [] }),
    })).status).toBe(401);
    expect((await app.request(`/api/v1/captures/${capture.id}/thread/${crypto.randomUUID()}`, {
      method: "DELETE",
    })).status).toBe(401);
  });

  test("saves ordered paragraphs, preserves ids on reorder, and validates input", async () => {
    const capture = await createTextCapture();
    expect(capture.status).toBe("inbox");

    const saved = await putThread(capture.id, [
      { text: "  First paragraph.  ", startOffset: 0, endOffset: 17 },
      { text: "Second paragraph." },
    ]);
    expect(saved.status).toBe(200);
    const body = await saved.json() as { capture: CaptureJson };
    expect(body.capture.status).toBe("in_progress");
    expect(body.capture.threadItems.map((item) => ({
      position: item.position,
      text: item.text,
      startOffset: item.startOffset,
      endOffset: item.endOffset,
    }))).toEqual([
      { position: 1, text: "First paragraph.", startOffset: 0, endOffset: 17 },
      { position: 2, text: "Second paragraph.", startOffset: null, endOffset: null },
    ]);
    const [first, second] = body.capture.threadItems;

    const reloaded = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(reloaded.capture.threadItems).toHaveLength(2);

    const reordered = await putThread(capture.id, [
      { id: second!.id, text: "Second paragraph, edited." },
      { id: first!.id, text: "First paragraph.", startOffset: 0, endOffset: 17 },
      { text: "Third paragraph." },
    ]);
    expect(reordered.status).toBe(200);
    const reorderedBody = await reordered.json() as { capture: CaptureJson };
    expect(reorderedBody.capture.threadItems.map((item) => ({
      id: item.id,
      position: item.position,
      text: item.text,
    }))).toEqual([
      { id: second!.id, position: 1, text: "Second paragraph, edited." },
      { id: first!.id, position: 2, text: "First paragraph." },
      { id: expect.any(String), position: 3, text: "Third paragraph." },
    ]);
    expect(reorderedBody.capture.threadItems[2]!.id).not.toBe(first!.id);
    expect(reorderedBody.capture.threadItems[2]!.id).not.toBe(second!.id);

    expect((await putThread(capture.id, [{ text: "   " }])).status).toBe(400);
    expect((await putThread(capture.id, [{ text: "One", startOffset: 0 }])).status).toBe(400);
    expect((await putThread(capture.id, [{ text: "One", startOffset: 5, endOffset: 2 }])).status).toBe(400);
    expect((await putThread(capture.id, [
      { id: first!.id, text: "One" },
      { id: first!.id, text: "Two" },
    ])).status).toBe(400);
    expect((await putThread(capture.id, [{ id: crypto.randomUUID(), text: "Unknown" }])).status).toBe(404);
    expect((await putThread(capture.id, Array.from({ length: 201 }, (_, index) => ({ text: `Paragraph ${index}` })))).status).toBe(400);
    expect((await putThread(crypto.randomUUID(), [])).status).toBe(404);
  });

  test("stores manual paragraph translations and preserves them when omitted or clears them explicitly", async () => {
    const capture = await createTextCapture();
    const saved = await putThread(capture.id, [
      { text: "First paragraph.", translation: "  Paragraf pertama.  " },
      { text: "Second paragraph." },
    ]);
    expect(saved.status).toBe(200);
    const savedBody = await saved.json() as { capture: CaptureJson };
    expect(savedBody.capture.threadItems.map((item) => ({
      position: item.position,
      translation: item.translation,
    }))).toEqual([
      { position: 1, translation: "Paragraf pertama." },
      { position: 2, translation: null },
    ]);
    const [first, second] = savedBody.capture.threadItems;

    const reloaded = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(reloaded.capture.threadItems[0]?.translation).toBe("Paragraf pertama.");

    // Omitting translation from an update keeps the saved translation.
    const omitted = await putThread(capture.id, [
      { id: first!.id, text: "First paragraph, edited." },
      { id: second!.id, text: "Second paragraph.", translation: "Paragraf kedua." },
    ]);
    expect(omitted.status).toBe(200);
    const omittedBody = await omitted.json() as { capture: CaptureJson };
    expect(omittedBody.capture.threadItems.map((item) => item.translation)).toEqual([
      "Paragraf pertama.",
      "Paragraf kedua.",
    ]);

    const changed = await putThread(capture.id, [
      { id: first!.id, text: "First paragraph, edited.", translation: "Paragraf pertama baru." },
      { id: second!.id, text: "Second paragraph." },
    ]);
    expect(changed.status).toBe(200);
    const changedBody = await changed.json() as { capture: CaptureJson };
    expect(changedBody.capture.threadItems.map((item) => item.translation)).toEqual([
      "Paragraf pertama baru.",
      "Paragraf kedua.",
    ]);

    const cleared = await putThread(capture.id, [
      { id: first!.id, text: "First paragraph, edited.", translation: null },
      { id: second!.id, text: "Second paragraph.", translation: "   " },
    ]);
    expect(cleared.status).toBe(200);
    const clearedBody = await cleared.json() as { capture: CaptureJson };
    expect(clearedBody.capture.threadItems.map((item) => item.translation)).toEqual([null, null]);

    expect((await putThread(capture.id, [{ text: "Too long.", translation: "x".repeat(10_001) }])).status).toBe(400);
  });

  test("anchors encounters and falls back to capture context when a paragraph is deleted", async () => {
    const capture = await createTextCapture();
    const term = await terms.create({
      id: crypto.randomUUID(),
      canonicalForm: "anchor",
      normalizedForm: "anchor",
      partOfSpeech: "noun",
    });
    const saved = await putThread(capture.id, [
      { text: "First paragraph." },
      { text: "Second paragraph." },
    ]);
    const [first, second] = (await saved.json() as { capture: CaptureJson }).capture.threadItems;

    const anchored = await app.request(`/api/v1/captures/${capture.id}/encounters`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        termId: term.id,
        threadItemId: second!.id,
        surfaceForm: "anchor",
        meaningInContext: "A term from the second paragraph.",
      }),
    });
    expect(anchored.status).toBe(201);
    const anchoredBody = await anchored.json() as { encounter: { id: string; threadItemId: string | null } };
    expect(anchoredBody.encounter.threadItemId).toBe(second!.id);

    const invalid = await app.request(`/api/v1/captures/${capture.id}/encounters`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ termId: term.id, threadItemId: crypto.randomUUID() }),
    });
    expect(invalid.status).toBe(404);

    const pageLevel = await app.request(`/api/v1/captures/${capture.id}/encounters`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ termId: term.id, surfaceForm: "page-level" }),
    });
    expect(pageLevel.status).toBe(201);
    const pageLevelBody = await pageLevel.json() as { encounter: { id: string; threadItemId: string | null } };
    expect(pageLevelBody.encounter.threadItemId).toBeNull();

    const detail = await (await getCapture(capture.id)).json() as { capture: CaptureJson };
    expect(detail.capture.encounters).toHaveLength(2);
    expect(detail.capture.encounters.find((encounter) => encounter.id === anchoredBody.encounter.id)?.threadItemId).toBe(second!.id);

    const timeline = await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } });
    expect(timeline.status).toBe(200);
    const timelineBody = await timeline.json() as {
      encounters: Array<{ id: string; threadItem: { id: string; position: number; text: string } | null }>;
    };
    expect(timelineBody.encounters.find((encounter) => encounter.id === anchoredBody.encounter.id)?.threadItem).toEqual({
      id: second!.id,
      position: 2,
      text: "Second paragraph.",
    });
    expect(timelineBody.encounters.find((encounter) => encounter.id === pageLevelBody.encounter.id)?.threadItem).toBeNull();

    const deleted = await app.request(`/api/v1/captures/${capture.id}/thread/${second!.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(deleted.status).toBe(200);
    const deletedBody = await deleted.json() as { capture: CaptureJson };
    expect(deletedBody.capture.threadItems).toEqual([
      expect.objectContaining({ id: first!.id, position: 1, text: "First paragraph." }),
    ]);
    expect(deletedBody.capture.encounters).toHaveLength(2);
    expect(deletedBody.capture.encounters.find((encounter) => encounter.id === anchoredBody.encounter.id)?.threadItemId).toBeNull();

    const fallbackTimeline = await (await app.request(`/api/v1/terms/${term.id}`, { headers: { cookie } })).json() as {
      encounters: Array<{ id: string; threadItem: unknown }>;
    };
    expect(fallbackTimeline.encounters.find((encounter) => encounter.id === anchoredBody.encounter.id)?.threadItem).toBeNull();

    expect((await app.request(`/api/v1/captures/${capture.id}/thread/${second!.id}`, {
      method: "DELETE",
      headers: { cookie },
    })).status).toBe(404);
    expect((await app.request(`/api/v1/captures/${capture.id}/thread/${crypto.randomUUID()}`, {
      method: "DELETE",
      headers: { cookie },
    })).status).toBe(404);

    const otherCapture = await createTextCapture();
    const otherSaved = await putThread(otherCapture.id, [{ text: "Another capture paragraph." }]);
    const otherItem = (await otherSaved.json() as { capture: CaptureJson }).capture.threadItems[0]!;
    expect((await app.request(`/api/v1/captures/${capture.id}/thread/${otherItem.id}`, {
      method: "DELETE",
      headers: { cookie },
    })).status).toBe(404);

    const cleared = await putThread(capture.id, []);
    expect(cleared.status).toBe(200);
    const clearedBody = await cleared.json() as { capture: CaptureJson };
    expect(clearedBody.capture.threadItems).toEqual([]);
    expect(clearedBody.capture.encounters).toHaveLength(2);
  });
});
