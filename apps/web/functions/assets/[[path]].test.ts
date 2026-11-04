import { describe, expect, test, vi } from "vitest";
import { onRequest } from "./[[path]]";

function context(assetResponse: Response, path = "/assets/capture-page-oldhash.js") {
  return {
    request: new Request(`https://wordkeep.my.id${path}`),
    env: { ASSETS: { fetch: vi.fn(async () => assetResponse) } },
  } as never;
}

describe("asset fallback", () => {
  test("serves an existing asset with its cache headers intact", async () => {
    const asset = new Response("console.log(1)", {
      headers: {
        "Content-Type": "application/javascript",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });

    const response = await onRequest(context(asset));

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/javascript");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  test("turns the SPA fallback for a missing chunk into an uncacheable 404", async () => {
    const fallback = new Response("<!doctype html><html></html>", {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });

    const response = await onRequest(context(fallback));

    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).toContain("text/plain");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  test("keeps a genuine 404 uncacheable", async () => {
    const response = await onRequest(context(new Response(null, { status: 404 })));

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
