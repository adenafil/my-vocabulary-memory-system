import { describe, expect, test } from "vitest";
import { formatCalendarDate, formatSavedAt, formatSubtitleRange, fromDateTimeLocalValue, toDateTimeLocalValue } from "./utils";

describe("datetime-local conversion", () => {
  test("round-trips an instant without changing it", () => {
    const instant = "2026-09-22T12:34:00.000Z";
    expect(fromDateTimeLocalValue(toDateTimeLocalValue(instant))).toBe(instant);
  });
});

describe("formatCalendarDate", () => {
  test("formats a WIB calendar date without timezone drift", () => {
    expect(formatCalendarDate("2024-01-01")).toBe("Jan 1, 2024");
    expect(formatCalendarDate("2026-10-12")).toBe("Oct 12, 2026");
  });
});

describe("formatSubtitleRange", () => {
  test("formats cue timestamps as a zero-padded clock range", () => {
    expect(formatSubtitleRange(0, 1_000)).toBe("00:00:00–00:00:01");
    expect(formatSubtitleRange(165_120, 166_120)).toBe("00:02:45–00:02:46");
    expect(formatSubtitleRange(3_600_000, 3_661_000)).toBe("01:00:00–01:01:01");
  });
});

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
