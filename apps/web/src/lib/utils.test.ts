import { describe, expect, test, vi } from "vitest";
import { formatBylineDate, formatCalendarDate, formatEditionDate, formatSavedAt, formatSubtitleRange, formatSubtitleTimecode, fromDateTimeLocalValue, parseSubtitleTimecode, todayInAppTimeZone, toDateTimeLocalValue } from "./utils";

describe("edition dates", () => {
  test("sets a compact byline date", () => {
    expect(formatBylineDate("2026-11-30T12:00:00.000Z")).toBe("Nov. 30, 2026");
  });

  test("sets the full dateline", () => {
    expect(formatEditionDate("2026-11-30T12:00:00.000Z")).toBe("Monday, November 30, 2026");
  });

  test("rolls the dateline at midnight WIB", () => {
    expect(formatEditionDate("2026-11-30T16:59:00.000Z")).toBe("Monday, November 30, 2026");
    expect(formatEditionDate("2026-11-30T17:00:00.000Z")).toBe("Tuesday, December 1, 2026");
  });
});

describe("todayInAppTimeZone", () => {
  test("uses the WIB calendar day", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-30T16:59:00.000Z"));
      expect(todayInAppTimeZone()).toBe("2026-11-30");
      vi.setSystemTime(new Date("2026-11-30T17:00:00.000Z"));
      expect(todayInAppTimeZone()).toBe("2026-12-01");
    } finally {
      vi.useRealTimers();
    }
  });
});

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

describe("subtitle timecode editing", () => {
  test("parses second, minute, and hour clocks with an optional fraction", () => {
    expect(parseSubtitleTimecode("45")).toBe(45_000);
    expect(parseSubtitleTimecode("02:45")).toBe(165_000);
    expect(parseSubtitleTimecode("00:02:45.120")).toBe(165_120);
    expect(parseSubtitleTimecode("00:02:45,120")).toBe(165_120);
    expect(parseSubtitleTimecode("1:02:03.5")).toBe(3_723_500);
  });

  test("rejects malformed or out-of-range clocks", () => {
    expect(parseSubtitleTimecode("")).toBeNull();
    expect(parseSubtitleTimecode("soon")).toBeNull();
    expect(parseSubtitleTimecode("1:60")).toBeNull();
    expect(parseSubtitleTimecode("1:2:3:4")).toBeNull();
  });

  test("formats milliseconds without losing a partial second", () => {
    expect(formatSubtitleTimecode(165_120)).toBe("00:02:45.120");
    expect(formatSubtitleTimecode(165_000)).toBe("00:02:45");
    expect(formatSubtitleTimecode(3_723_500)).toBe("01:02:03.500");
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
