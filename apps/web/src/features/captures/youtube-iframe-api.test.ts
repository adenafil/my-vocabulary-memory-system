import { afterEach, describe, expect, test } from "vitest";
import { shouldWarmYouTubePlayback } from "./youtube-iframe-api";

function setConnection(value: { saveData?: boolean; effectiveType?: string } | undefined) {
  Object.defineProperty(navigator, "connection", { configurable: true, value });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "connection");
});

describe("shouldWarmYouTubePlayback", () => {
  test("warms when the browser reports no connection hints", () => {
    setConnection(undefined);
    expect(shouldWarmYouTubePlayback()).toBe(true);
  });

  test("warms on a normal connection", () => {
    setConnection({ saveData: false, effectiveType: "4g" });
    expect(shouldWarmYouTubePlayback()).toBe(true);
  });

  test("skips warming when Save-Data is on", () => {
    setConnection({ saveData: true, effectiveType: "4g" });
    expect(shouldWarmYouTubePlayback()).toBe(false);
  });

  test("skips warming on 2G and slow-2G connections", () => {
    setConnection({ effectiveType: "2g" });
    expect(shouldWarmYouTubePlayback()).toBe(false);
    setConnection({ effectiveType: "slow-2g" });
    expect(shouldWarmYouTubePlayback()).toBe(false);
  });
});
