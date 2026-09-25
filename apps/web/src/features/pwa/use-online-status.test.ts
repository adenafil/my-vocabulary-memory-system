import { describe, expect, test } from "vitest";
import { isNetworkError } from "./use-online-status";

describe("isNetworkError", () => {
  test("treats fetch TypeErrors as network failures", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
  });

  test("matches common offline messages without claiming the server is down", () => {
    expect(isNetworkError(new Error("Network request failed"))).toBe(true);
    expect(isNetworkError(new Error("Failed to fetch dynamically imported module"))).toBe(true);
    expect(isNetworkError(new Error("You appear to be offline"))).toBe(true);
  });

  test("does not mistake server errors for network failures", () => {
    expect(isNetworkError(new Error("Could not start the upload."))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
