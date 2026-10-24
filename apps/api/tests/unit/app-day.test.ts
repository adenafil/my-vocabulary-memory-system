import { describe, expect, test } from "bun:test";
import { APP_TIME_ZONE, APP_UTC_OFFSET_MS, DAY_MS, startOfAppDay, startOfAppWeek, toAppDateString } from "../../src/lib/app-day";

describe("WIB calendar helpers", () => {
  test("uses Asia/Jakarta with a fixed UTC+7 offset", () => {
    expect(APP_TIME_ZONE).toBe("Asia/Jakarta");
    expect(APP_UTC_OFFSET_MS).toBe(7 * 60 * 60 * 1_000);
    expect(DAY_MS).toBe(24 * 60 * 60 * 1_000);
  });

  test("rolls the date over at midnight WIB, not midnight UTC", () => {
    expect(toAppDateString(new Date("2026-10-20T16:59:59.999Z"))).toBe("2026-10-20");
    expect(toAppDateString(new Date("2026-10-20T17:00:00.000Z"))).toBe("2026-10-21");
  });

  test("returns the instant of the most recent midnight WIB", () => {
    expect(startOfAppDay(new Date("2026-10-20T17:30:00.000Z")).toISOString()).toBe("2026-10-20T17:00:00.000Z");
    expect(startOfAppDay(new Date("2026-10-20T10:00:00.000Z")).toISOString()).toBe("2026-10-19T17:00:00.000Z");
  });

  test("anchors weeks to Monday midnight WIB", () => {
    // Wednesday 21 Oct 2026, 19:00 WIB.
    expect(startOfAppWeek(new Date("2026-10-21T12:00:00.000Z")).toISOString()).toBe("2026-10-18T17:00:00.000Z");
    // Monday 19 Oct 2026, 00:00 WIB is the boundary itself.
    expect(startOfAppWeek(new Date("2026-10-18T17:00:00.000Z")).toISOString()).toBe("2026-10-18T17:00:00.000Z");
    // Sunday 25 Oct 2026, 23:59 WIB still belongs to the same week.
    expect(startOfAppWeek(new Date("2026-10-25T16:59:00.000Z")).toISOString()).toBe("2026-10-18T17:00:00.000Z");
  });
});
