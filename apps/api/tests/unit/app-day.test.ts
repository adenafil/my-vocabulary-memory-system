import { describe, expect, test } from "bun:test";
import { APP_TIME_ZONE, APP_UTC_OFFSET_MS, DAY_MS, startOfAppDay, toAppDateString } from "../../src/lib/app-day";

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
});
