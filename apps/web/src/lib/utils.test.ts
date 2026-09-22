import { describe, expect, test } from "vitest";
import { formatSavedAt } from "./utils";

describe("formatSavedAt", () => {
  test("says just now within the first minute", () => {
    const now = new Date("2026-09-22T20:32:00");
    expect(formatSavedAt("2026-09-22T20:31:30", now)).toBe("Saved just now");
  });

  test("counts minutes within the first hour", () => {
    const now = new Date("2026-09-22T20:32:00");
    expect(formatSavedAt("2026-09-22T20:20:00", now)).toBe("Saved 12 min ago");
  });

  test("falls back to just now for future timestamps", () => {
    const now = new Date("2026-09-22T20:32:00");
    expect(formatSavedAt("2026-09-22T20:33:00", now)).toBe("Saved just now");
  });

  test("names today, yesterday, and older dates", () => {
    const now = new Date("2026-09-22T20:32:00");
    expect(formatSavedAt("2026-09-22T08:15:00", now)).toMatch(/^Saved today at /);
    expect(formatSavedAt("2026-09-21T20:32:00", now)).toMatch(/^Saved yesterday at /);
    expect(formatSavedAt("2026-09-10T20:32:00", now)).toMatch(/^Saved .+ at .+/);
    expect(formatSavedAt("2025-09-22T20:32:00", now)).toMatch(/^Saved .*2025.* at .+/);
  });
});
