import { afterEach, describe, expect, test, vi } from "vitest";
import { deleteSessions, listAllSessionTerms } from "./session-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("deleteSessions", () => {
  test("dedupes ids and splits more than 200 into API-sized batches", async () => {
    const batches: string[][] = [];
    const dispositions: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      expect(path).toBe("/api/v1/capture-sessions/bulk-delete");
      expect(init?.method).toBe("POST");
      const body = JSON.parse(String(init?.body)) as { sessionIds: string[]; captureDisposition: string };
      batches.push(body.sessionIds);
      dispositions.push(body.captureDisposition);
      return new Response(JSON.stringify({ deletedCount: body.sessionIds.length }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }));
    const ids = Array.from({ length: 450 }, (_, index) => `session-${index}`);

    const result = await deleteSessions([...ids, "session-0", "session-1"], "detach");

    expect(batches.map((batch) => batch.length)).toEqual([200, 200, 50]);
    expect(batches.flat()).toEqual(ids);
    expect(dispositions).toEqual(["detach", "detach", "detach"]);
    expect(result).toEqual({ deletedCount: 450 });
  });
});

describe("listAllSessionTerms", () => {
  test("walks every cursor with the alphabetical prompt page size and passes the search query and signal", async () => {
    const requests: string[] = [];
    const signals: AbortSignal[] = [];
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      requests.push(path);
      if (init?.signal) signals.push(init.signal);
      const url = new URL(path, "http://localhost");
      const cursor = url.searchParams.get("cursor");
      if (!cursor) return jsonResponse({ entries: [{ id: "enc-1" }], counts: { termCount: 3, encounterCount: 3, captureCount: 1 }, nextCursor: "cursor-1" });
      if (cursor === "cursor-1") return jsonResponse({ entries: [{ id: "enc-2" }], counts: null, nextCursor: "cursor-2" });
      return jsonResponse({ entries: [{ id: "enc-3" }], counts: null, nextCursor: null });
    }));

    const entries = await listAllSessionTerms({ sessionId: "session-1", query: "alpha", signal: controller.signal });

    expect(entries.map(entry => entry.id)).toEqual(["enc-1", "enc-2", "enc-3"]);
    expect(requests[0]).toBe("/api/v1/capture-sessions/session-1/terms?sort=alpha&limit=50&query=alpha");
    expect(requests[1]).toContain("cursor=cursor-1");
    expect(requests[2]).toContain("cursor=cursor-2");
    expect(signals).toEqual([controller.signal, controller.signal, controller.signal]);
  });

  test("omits the query when loading all session terms", async () => {
    let request = "";
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      request = path;
      return jsonResponse({ entries: [], counts: null, nextCursor: null });
    }));

    await listAllSessionTerms({ sessionId: "session-1" });

    expect(request).toBe("/api/v1/capture-sessions/session-1/terms?sort=alpha&limit=50");
  });

  test("fails instead of looping when a cursor repeats", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ entries: [], counts: null, nextCursor: "same-cursor" })));

    await expect(listAllSessionTerms({ sessionId: "session-1" })).rejects.toThrow("the page cursor repeated");
  });
});
