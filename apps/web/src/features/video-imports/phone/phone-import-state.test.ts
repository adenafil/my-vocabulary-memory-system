import { beforeEach, describe, expect, test } from "vitest";
import {
  clearPhoneImportRequest,
  loadPhoneImportRequest,
  loadPhoneImportState,
  requestMatchesFile,
  savePhoneImportRequest,
  savePhoneImportState,
  stateMatchesFile,
} from "./phone-import-state";

const file = new File(["film"], "film.mkv", { type: "video/x-matroska" });

beforeEach(() => {
  window.localStorage.clear();
});

describe("phone import state", () => {
  test("round-trips the resume state and checks the file identity", () => {
    savePhoneImportState({
      importId: "import-1",
      filename: file.name,
      size: file.size,
      lastModified: file.lastModified,
      sourceTitle: "Film",
      savedAt: "2026-11-01T00:00:00.000Z",
    });

    const state = loadPhoneImportState();
    expect(state).toMatchObject({
      importId: "import-1",
      sourceTitle: "Film",
      savedAt: "2026-11-01T00:00:00.000Z",
    });
    expect(state && stateMatchesFile(state, file)).toBe(true);
    expect(state && stateMatchesFile(state, new File(["other"], "film.mkv"))).toBe(false);
  });

  test("keeps a pending create request until the response arrives", () => {
    savePhoneImportRequest({
      clientRequestId: "a".repeat(32),
      filename: file.name,
      size: file.size,
      lastModified: file.lastModified,
      deviceName: "Android PWA",
      savedAt: "2026-11-01T00:00:00.000Z",
    });

    const request = loadPhoneImportRequest();
    expect(request?.clientRequestId).toBe("a".repeat(32));
    expect(request && requestMatchesFile(request, file, "Android PWA")).toBe(true);
    expect(request && requestMatchesFile(request, file, "Browser PWA")).toBe(false);

    clearPhoneImportRequest();
    expect(loadPhoneImportRequest()).toBeNull();
  });

  test("ignores malformed stored data", () => {
    window.localStorage.setItem("wordkeep:phone-video-import", "{");
    window.localStorage.setItem("wordkeep:phone-video-import-request", JSON.stringify({ filename: "film.mkv" }));
    expect(loadPhoneImportState()).toBeNull();
    expect(loadPhoneImportRequest()).toBeNull();
  });
});
