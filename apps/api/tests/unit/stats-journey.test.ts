import { describe, expect, test } from "bun:test";
import { isForgottenJourney, isLearnedJourney } from "../../src/modules/stats/stats.service";

describe("recognition journey classification", () => {
  test("learned requires an unknown start and a known end", () => {
    expect(isLearnedJourney(["unknown", "familiar", "known"])).toBe(true);
    expect(isLearnedJourney(["unknown", "known"])).toBe(true);
    expect(isLearnedJourney(["familiar", "known"])).toBe(false);
    expect(isLearnedJourney(["unknown", "familiar"])).toBe(false);
    expect(isLearnedJourney([])).toBe(false);
    expect(isLearnedJourney(["known"])).toBe(false);
  });

  test("forgotten requires a past known and a lower latest rating", () => {
    expect(isForgottenJourney(["unknown", "known", "familiar"])).toBe(true);
    expect(isForgottenJourney(["known", "uncertain"])).toBe(true);
    expect(isForgottenJourney(["known", "unknown"])).toBe(true);
    expect(isForgottenJourney(["unknown", "known"])).toBe(false);
    expect(isForgottenJourney(["unknown", "familiar"])).toBe(false);
    expect(isForgottenJourney([])).toBe(false);
  });

  test("an empty recognition sequence is never learned or forgotten", () => {
    expect(isLearnedJourney([])).toBe(false);
    expect(isForgottenJourney([])).toBe(false);
  });
});
