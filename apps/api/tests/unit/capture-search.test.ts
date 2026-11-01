import { describe, expect, test } from "bun:test";
import { captureSearchTokens, normalizeCaptureSearch } from "../../src/modules/captures/capture-search";

describe("capture context search", () => {
  test("splits words and drops punctuation copied around them", () => {
    expect(captureSearchTokens("Well, Miss FANCY School?")).toEqual(["Well", "Miss", "FANCY", "School"]);
    expect(captureSearchTokens("  “chatty” — today!  ")).toEqual(["chatty", "today"]);
    expect(captureSearchTokens("don't foo-bar")).toEqual(["don't", "foo-bar"]);
  });

  test("stores a canonical query form for cursors", () => {
    expect(normalizeCaptureSearch(" beta, alpha! ")).toBe("beta alpha");
    expect(normalizeCaptureSearch("Fancy   School?")).toBe("Fancy School");
    expect(normalizeCaptureSearch("")).toBeUndefined();
    expect(normalizeCaptureSearch("?!")).toBeUndefined();
  });
});
