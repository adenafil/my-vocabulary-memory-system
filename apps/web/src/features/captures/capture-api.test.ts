import { afterEach, describe, expect, test, vi } from "vitest";
import { deleteCaptures, requestCaptureFrames, setCaptureSession, uniqueCaptures, uploadCapture } from "./capture-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestCaptureFrames", () => {
  test("splits more than 50 ids into API-sized batches and totals the results", async () => {
    const batches: string[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { captureIds: string[] };
      batches.push(body.captureIds);
      return new Response(JSON.stringify({ requestedCount: body.captureIds.length, skippedCount: 0 }), {
        status: 202,
        headers: { "content-type": "application/json" },
      });
    }));
    const ids = Array.from({ length: 120 }, (_, index) => `capture-${index}`);

    const result = await requestCaptureFrames(ids);

    expect(batches.map((batch) => batch.length)).toEqual([50, 50, 20]);
    expect(batches.flat()).toEqual(ids);
    expect(result).toEqual({ requestedCount: 120, skippedCount: 0 });
  });
});

describe("deleteCaptures", () => {
  test("splits more than 200 ids into API-sized batches and totals the results", async () => {
    const batches: string[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { captureIds: string[] };
      batches.push(body.captureIds);
      return new Response(JSON.stringify({ deletedCount: body.captureIds.length }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }));
    const ids = Array.from({ length: 450 }, (_, index) => `capture-${index}`);

    const result = await deleteCaptures(ids);

    expect(batches.map((batch) => batch.length)).toEqual([200, 200, 50]);
    expect(batches.flat()).toEqual(ids);
    expect(result).toEqual({ deletedCount: 450 });
  });
});

describe("setCaptureSession", () => {
  test("splits more than 200 ids into API-sized batches and totals the results", async () => {
    const batches: string[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { captureIds: string[]; captureSessionId: string | null; sourceStrategy: string };
      batches.push(body.captureIds);
      expect(body.captureSessionId).toBeNull();
      expect(body.sourceStrategy).toBe("preserve_current");
      return new Response(JSON.stringify({ updatedCount: body.captureIds.length }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }));
    const ids = Array.from({ length: 201 }, (_, index) => `capture-${index}`);

    const result = await setCaptureSession(ids, null, "preserve_current");

    expect(batches.map((batch) => batch.length)).toEqual([200, 1]);
    expect(batches.flat()).toEqual(ids);
    expect(result).toEqual({ updatedCount: 201 });
  });
});

describe("uploadCapture", () => {
  test("sends PDF page metadata as multipart fields alongside the batch", async () => {
    let body: unknown;
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      body = init?.body;
      return new Response(JSON.stringify({ capture: { id: "cap-1" }, duplicate: false }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }));
    const spans = [{ x: 0.1, y: 0.1, width: 0.2, height: 0.05, text: "Hello" }];

    await uploadCapture(
      new File(["png"], "page-2.png", { type: "image/png" }),
      { id: "batch-1", position: 0 },
      { pageNumber: 2, pageCount: 5, documentName: "Annual Report", pageText: "Hello", textSpans: spans },
    );

    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    expect(form.get("pdfPageNumber")).toBe("2");
    expect(form.get("pdfPageCount")).toBe("5");
    expect(form.get("pdfDocumentName")).toBe("Annual Report");
    expect(form.get("pdfPageText")).toBe("Hello");
    expect(JSON.parse(String(form.get("pdfTextSpans")))).toEqual(spans);
    expect(form.get("uploadBatchId")).toBe("batch-1");
    expect(form.get("batchPosition")).toBe("0");
  });

  test("omits PDF fields for ordinary screenshot uploads", async () => {
    let body: unknown;
    vi.stubGlobal("fetch", vi.fn(async (_path: string, init?: RequestInit) => {
      body = init?.body;
      return new Response(JSON.stringify({ capture: { id: "cap-1" }, duplicate: false }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }));

    await uploadCapture(new File(["png"], "shot.png", { type: "image/png" }), { id: "batch-1", position: 0 });

    const form = body as FormData;
    expect(form.get("pdfPageNumber")).toBeNull();
    expect(form.get("pdfTextSpans")).toBeNull();
  });
});

describe("uniqueCaptures", () => {
  test("collapses a repeated row while keeping first-seen order", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "b" }, { id: "c" }];
    expect(uniqueCaptures(items).map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("returns an empty array untouched", () => {
    expect(uniqueCaptures([])).toEqual([]);
  });
});
