import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY,
  CAPTURE_ACTION_RAIL_STORAGE_KEY,
  DEFAULT_CAPTURE_ACTION_RAIL_DOCK,
  clampRailCoordinate,
  clampRailFraction,
  parseCaptureActionRailDock,
  parseCaptureActionRailOpen,
  railDockX,
  railFractionFromTop,
  railTopFromFraction,
  readCaptureActionRailDock,
  readCaptureActionRailOpen,
  snapCaptureActionRailSide,
  writeCaptureActionRailDock,
  writeCaptureActionRailOpen,
} from "./capture-action-rail-dock";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("capture action rail dock storage", () => {
  test("defaults to the right edge at mid height", () => {
    expect(readCaptureActionRailDock()).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
    expect(DEFAULT_CAPTURE_ACTION_RAIL_DOCK).toEqual({ side: "right", y: 0.5 });
  });

  test("round-trips a side and vertical fraction", () => {
    writeCaptureActionRailDock({ side: "left", y: 0.25 });

    expect(JSON.parse(window.localStorage.getItem(CAPTURE_ACTION_RAIL_STORAGE_KEY) ?? "null")).toEqual({ side: "left", y: 0.25 });
    expect(readCaptureActionRailDock()).toEqual({ side: "left", y: 0.25 });
  });

  test("clamps stored or passed fractions into the travel range", () => {
    expect(parseCaptureActionRailDock(JSON.stringify({ side: "left", y: 4 }))).toEqual({ side: "left", y: 1 });
    expect(parseCaptureActionRailDock(JSON.stringify({ side: "right", y: -2 }))).toEqual({ side: "right", y: 0 });
    expect(clampRailFraction(Number.NaN)).toBe(0.5);
    expect(clampRailFraction(0.3)).toBe(0.3);
  });

  test("falls back for malformed or unknown stored values", () => {
    expect(parseCaptureActionRailDock(null)).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
    expect(parseCaptureActionRailDock("{")).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
    expect(parseCaptureActionRailDock(JSON.stringify({ side: "top", y: 0.2 }))).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
    expect(parseCaptureActionRailDock(JSON.stringify({ side: "left", y: "high" }))).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
  });

  test("keeps working when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });

    expect(readCaptureActionRailDock()).toEqual(DEFAULT_CAPTURE_ACTION_RAIL_DOCK);
    expect(() => writeCaptureActionRailDock({ side: "left", y: 0.1 })).not.toThrow();
  });
});

describe("capture action rail open storage", () => {
  test("defaults the desktop rail to expanded and round-trips a collapse", () => {
    expect(readCaptureActionRailOpen()).toBe(true);

    writeCaptureActionRailOpen(false);
    expect(window.localStorage.getItem(CAPTURE_ACTION_RAIL_OPEN_STORAGE_KEY)).toBe("closed");
    expect(readCaptureActionRailOpen()).toBe(false);

    writeCaptureActionRailOpen(true);
    expect(readCaptureActionRailOpen()).toBe(true);
  });

  test("keeps unknown values expanded", () => {
    expect(parseCaptureActionRailOpen(null)).toBe(true);
    expect(parseCaptureActionRailOpen("open")).toBe(true);
    expect(parseCaptureActionRailOpen("false")).toBe(false);
    expect(parseCaptureActionRailOpen("closed")).toBe(false);
  });

  test("keeps working when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });

    expect(readCaptureActionRailOpen()).toBe(true);
    expect(() => writeCaptureActionRailOpen(false)).not.toThrow();
  });
});

describe("capture action rail geometry", () => {
  test("snaps to the closest edge and breaks centre ties to the right", () => {
    expect(snapCaptureActionRailSide(10, 80, 1000)).toBe("left");
    expect(snapCaptureActionRailSide(500, 80, 1000)).toBe("right");
    expect(snapCaptureActionRailSide(460, 80, 1000)).toBe("right");
    expect(snapCaptureActionRailSide(459, 80, 1000)).toBe("left");
  });

  test("converts between top pixels and vertical fraction within the viewport", () => {
    const viewportHeight = 800;
    const railHeight = 100;
    const top = railTopFromFraction(0.25, viewportHeight, railHeight);

    expect(top).toBe(8 + 0.25 * (800 - 100 - 16));
    expect(railFractionFromTop(top, viewportHeight, railHeight)).toBeCloseTo(0.25, 6);
    expect(railTopFromFraction(1, viewportHeight, railHeight)).toBe(692);
    expect(railTopFromFraction(0, viewportHeight, railHeight)).toBe(8);
  });

  test("clamps rail coordinates to keep the whole rail onscreen", () => {
    expect(clampRailCoordinate(-40, 80, 1024)).toBe(8);
    expect(clampRailCoordinate(2000, 80, 1024)).toBe(936);
    expect(clampRailCoordinate(200, 80, 1024)).toBe(200);
    expect(clampRailCoordinate(200, 80, 60)).toBe(8);
    expect(railDockX("left", 80, 1024)).toBe(8);
    expect(railDockX("right", 80, 1024)).toBe(936);
  });
});
