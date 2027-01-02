import { afterEach, describe, expect, test, vi } from "vitest";
import { deleteSessions } from "./session-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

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
