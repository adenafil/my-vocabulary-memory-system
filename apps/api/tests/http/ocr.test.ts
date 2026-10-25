import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import sharp from "sharp";
import { createApp } from "../../src/app";
import { AuthService } from "../../src/modules/auth/auth.service";
import { CaptureService } from "../../src/modules/captures/capture.service";
import { OcrService, type TesseractRunner } from "../../src/modules/captures/ocr.service";
import { StaticReadinessCheck } from "../../src/modules/health/health.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeImageProcessor } from "../helpers/fake-image-processor";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import { testConfig } from "../helpers/test-config";

const authRepository = new FakeAuthRepository();
const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const authService = new AuthService(authRepository, 3600);
const captureService = new CaptureService(captures, storage, new FakeImageProcessor(), 60);

const runnerCalls: Array<{ psm: number; lang: string }> = [];
const runner: TesseractRunner = async (_image, options) => {
  runnerCalls.push({ psm: options.psm, lang: options.lang });
  return options.psm === 7
    ? { text: "Isn't that swell?", confidence: 96, weakWords: 2 }
    : { text: "Isn't that swell?", confidence: 80, weakWords: 0 };
};
const ocrService = new OcrService({ repository: captures, storage }, { runner });
const app = createApp({
  config: testConfig,
  authService,
  captureService,
  ocrService,
  readiness: new StaticReadinessCheck(),
  writeLog: () => {},
});

let cookie = "";
let imageCaptureId = "";
let textCaptureId = "";

const region = { x: 0.2, y: 0.86, width: 0.6, height: 0.1 };

beforeAll(async () => {
  authRepository.users.set("owner", {
    id: crypto.randomUUID(),
    username: "owner",
    passwordHash: await Bun.password.hash("correct horse battery staple", { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 }),
  });
  const login = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "owner", password: "correct horse battery staple" }),
  });
  cookie = login.headers.get("set-cookie") ?? "";
});

beforeEach(async () => {
  captures.captures.clear();
  storage.reset();
  runnerCalls.length = 0;
  const image = new Uint8Array(await sharp({
    create: { width: 200, height: 100, channels: 3, background: "#101010" },
  }).webp().toBuffer());
  storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/webp" } });
  imageCaptureId = (await captures.create({
    id: crypto.randomUUID(),
    kind: "image",
    textContent: null,
    objectKey: "display.webp",
    thumbnailObjectKey: null,
    originalFilename: null,
    mimeType: "image/webp",
    byteSize: image.byteLength,
    width: 200,
    height: 100,
    mediaVersion: 1,
    contentHash: crypto.randomUUID(),
  })).id;
  textCaptureId = (await captures.create({
    id: crypto.randomUUID(),
    kind: "text",
    textContent: "A saved passage",
    objectKey: null,
    thumbnailObjectKey: null,
    originalFilename: null,
    mimeType: null,
    byteSize: null,
    width: null,
    height: null,
    mediaVersion: 1,
    contentHash: crypto.randomUUID(),
  })).id;
});

function postOcr(captureId: string, body: unknown, withCookie = true) {
  return app.request(`/api/v1/captures/${captureId}/ocr`, {
    method: "POST",
    headers: { ...(withCookie ? { cookie } : {}), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("OCR API", () => {
  test("requires a session", async () => {
    const response = await postOcr(imageCaptureId, { region }, false);
    expect(response.status).toBe(401);
  });

  test("extracts text from a cropped image capture", async () => {
    const response = await postOcr(imageCaptureId, { region });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 96, weakWords: 2 });
    expect(runnerCalls.map(call => call.psm)).toEqual([6, 6, 7]);
    expect(runnerCalls[0]?.lang).toBe("eng");
  });

  test("accepts an explicit language", async () => {
    const response = await postOcr(imageCaptureId, { region, lang: "eng+ind" });
    expect(response.status).toBe(200);
    expect(runnerCalls[0]?.lang).toBe("eng+ind");
  });

  test("rejects a crop that leaves the image", async () => {
    const response = await postOcr(imageCaptureId, { region: { x: 0.8, y: 0.9, width: 0.4, height: 0.2 } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  test("rejects a malformed region", async () => {
    expect((await postOcr(imageCaptureId, { region: { x: 0.2, y: 0.8, width: 0, height: 0.1 } })).status).toBe(400);
    expect((await postOcr(imageCaptureId, { region: { x: "left", y: 0.8, width: 0.6, height: 0.1 } })).status).toBe(400);
  });

  test("rejects text captures", async () => {
    const response = await postOcr(textCaptureId, { region });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_IMAGE_NOT_FOUND" } });
  });

  test("rejects an unknown capture", async () => {
    const response = await postOcr(crypto.randomUUID(), { region });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "CAPTURE_NOT_FOUND" } });
  });
});
