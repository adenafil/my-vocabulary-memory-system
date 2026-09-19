import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError, api } from "./api-client";

describe("api client", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("keeps browser credentials on same-origin requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: { id: "one" } }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await api("/api/v1/auth/session");
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/session", expect.objectContaining({ credentials: "include" }));
  });

  test("turns API failures into typed errors without hiding the request id", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "CAPTURE_NOT_FOUND", message: "Capture was not found.", requestId: "request-123" } }), { status: 404, headers: { "content-type": "application/json" } })));
    const request = api("/api/v1/captures/missing").catch(error => error as ApiError);
    await expect(request).resolves.toMatchObject({ status: 404, code: "CAPTURE_NOT_FOUND", requestId: "request-123" });
  });
});
