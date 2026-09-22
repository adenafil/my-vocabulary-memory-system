import { afterEach, describe, expect, test, vi } from "vitest";
import { onRequest } from "./[[path]]";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API proxy", () => {
  test("authenticates the original client address forwarded to the API", async () => {
    let upstreamRequest: Request | undefined;
    vi.stubGlobal("fetch", vi.fn(async (request: Request) => {
      upstreamRequest = request;
      return Response.json({ ok: true });
    }));

    const response = await onRequest({
      request: new Request("https://wordkeep.my.id/api/v1/auth/session", {
        method: "GET",
        headers: {
          "cf-connecting-ip": "203.0.113.10",
          "x-wordkeep-client-ip": "198.51.100.50",
          "x-wordkeep-proxy-secret": "attacker-controlled-value-that-is-long",
        },
      }),
      env: {
        API_ORIGIN: "https://api.wordkeep.my.id",
        API_PROXY_SECRET: "test-proxy-secret-that-is-long-enough",
      },
    } as never);

    expect(response.status).toBe(200);
    expect(upstreamRequest?.headers.get("x-wordkeep-client-ip")).toBe("203.0.113.10");
    expect(upstreamRequest?.headers.get("x-wordkeep-proxy-secret")).toBe("test-proxy-secret-that-is-long-enough");
  });
});
