import { describe, expect, test } from "bun:test";
import type { CaptureWithCuration } from "../../src/modules/captures/capture.repository";
import {
  canReviewCapture,
  dismissPatch,
  normalizeReviewText,
  parseOptions,
  snapshotForUndo,
  undoPatch,
} from "../../scripts/ocr-review";

type ReviewFields = Pick<
  CaptureWithCuration,
  "kind" | "ocrStatus" | "ocrText" | "contextText"
>;

function fields(overrides: Partial<ReviewFields> = {}): ReviewFields {
  return {
    kind: "image",
    ocrStatus: "suggested",
    ocrText: "I need a new plan.",
    contextText: null,
    ...overrides,
  };
}

function capture(overrides: Partial<CaptureWithCuration> = {}): CaptureWithCuration {
  return {
    id: "2f6a1f6e-6d4a-4d5e-8f0a-5f3b8a2c9d10",
    kind: "image",
    status: "curated",
    ocrStatus: "suggested",
    ocrText: "I need a new plan.",
    contextText: null,
    contextSource: null,
    curatedAt: new Date("2026-10-01T10:00:00.000Z"),
    ...overrides,
  } as CaptureWithCuration;
}

describe("canReviewCapture", () => {
  test("accepts an image capture with an unaccepted suggestion and empty context", () => {
    expect(canReviewCapture(fields())).toBe(true);
    expect(canReviewCapture(fields({ contextText: "   " }))).toBe(true);
  });

  test("rejects captures that already left the suggestion queue", () => {
    expect(canReviewCapture(fields({ ocrStatus: "applied" }))).toBe(false);
    expect(canReviewCapture(fields({ ocrStatus: "skipped" }))).toBe(false);
    expect(canReviewCapture(fields({ contextText: "Existing context." }))).toBe(false);
    expect(canReviewCapture(fields({ ocrText: "  " }))).toBe(false);
    expect(canReviewCapture(fields({ ocrText: null }))).toBe(false);
    expect(canReviewCapture(fields({ kind: "text" }))).toBe(false);
  });
});

describe("normalizeReviewText", () => {
  test("trims edges and normalizes CRLF line endings", () => {
    expect(normalizeReviewText("  first line\r\nsecond line  ")).toBe("first line\nsecond line");
  });

  test("rejects empty, non-string, and oversized input", () => {
    expect(normalizeReviewText("")).toBeNull();
    expect(normalizeReviewText("   \n  ")).toBeNull();
    expect(normalizeReviewText(null)).toBeNull();
    expect(normalizeReviewText(42)).toBeNull();
    expect(normalizeReviewText("x".repeat(10_001))).toBeNull();
  });

  test("accepts text at the character ceiling", () => {
    const text = "x".repeat(10_000);
    expect(normalizeReviewText(text)).toBe(text);
  });
});

describe("dismissPatch", () => {
  test("keeps a curated capture curated", () => {
    expect(dismissPatch({ status: "curated" })).toEqual({ ocrStatus: "dismissed" });
  });

  test("moves an inbox capture to in_progress", () => {
    expect(dismissPatch({ status: "inbox" })).toEqual({
      ocrStatus: "dismissed",
      status: "in_progress",
    });
  });
});

describe("undo snapshot", () => {
  test("preserves the previous context, status, and curated timestamp", () => {
    const previous = capture();
    const snapshot = snapshotForUndo(previous);
    const patch = undoPatch(snapshot);

    expect(patch).toEqual({
      contextText: null,
      contextSource: null,
      ocrStatus: "suggested",
      status: "curated",
      curatedAt: previous.curatedAt,
    });
  });

  test("restores an in-progress capture to inbox", () => {
    const snapshot = snapshotForUndo(capture({
      status: "inbox",
      ocrStatus: "suggested",
      curatedAt: null,
    }));

    expect(undoPatch(snapshot).status).toBe("inbox");
    expect(undoPatch(snapshot).curatedAt).toBeNull();
  });
});

describe("parseOptions", () => {
  test("uses safe loopback defaults and a generated token", () => {
    const options = parseOptions([], {});
    expect(options.host).toBe("127.0.0.1");
    expect(options.port).toBe(4319);
    expect(options.queueLimit).toBe(500);
    expect(options.readOnly).toBe(false);
    expect(options.token).toHaveLength(64);
  });

  test("reads flags and the token from the environment", () => {
    const options = parseOptions(["--read-only", "--port", "4519", "--queue", "30"], {
      OCR_REVIEW_TOKEN: "0123456789abcdef0123456789abcdef",
    });
    expect(options.port).toBe(4519);
    expect(options.queueLimit).toBe(30);
    expect(options.readOnly).toBe(true);
    expect(options.token).toBe("0123456789abcdef0123456789abcdef");
  });

  test("refuses to bind a public interface", () => {
    expect(() => parseOptions(["--host", "0.0.0.0"], {})).toThrow("--host");
    expect(() => parseOptions(["--port", "80"], {})).toThrow("--port");
    expect(() => parseOptions(["--queue", "0"], {})).toThrow("--queue");
  });

  test("requires a long enough token", () => {
    expect(() => parseOptions(["--token", "short"], {})).toThrow("--token");
  });

  test("reports help without requiring a token", () => {
    expect(parseOptions(["--help"], {}).help).toBe(true);
  });
});
