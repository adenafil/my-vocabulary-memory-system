import { describe, expect, test } from "vitest";
import { fitWithin, isBlankFrame, retryTimeMs } from "./frame-extractor";
import { getFrameContext, type FrameCanvas } from "./frame-utils";

describe("fitWithin", () => {
  test("scales a landscape frame to the maximum edge", () => {
    expect(fitWithin(1_920, 1_080, 1_280)).toEqual({ width: 1_280, height: 720 });
  });

  test("scales a portrait frame by its longest edge", () => {
    expect(fitWithin(1_080, 1_920, 1_280)).toEqual({ width: 720, height: 1_280 });
  });

  test("never upscales small frames", () => {
    expect(fitWithin(640, 360, 1_280)).toEqual({ width: 640, height: 360 });
  });

  test("returns a safe fallback for invalid dimensions", () => {
    expect(fitWithin(0, 0, 1_280)).toEqual({ width: 1, height: 1 });
  });
});

describe("getFrameContext", () => {
  test("requests willReadFrequently for repeated probe readbacks", () => {
    const calls: unknown[][] = [];
    const canvas = {
      getContext: (...args: unknown[]) => {
        calls.push(args);
        return null;
      },
    } as unknown as FrameCanvas;

    getFrameContext(canvas, false, true);

    expect(calls).toEqual([["2d", { alpha: false, willReadFrequently: true }]]);
  });
});

describe("isBlankFrame", () => {
  test("detects an opaque black frame", () => {
    expect(isBlankFrame(new Uint8ClampedArray(32 * 32 * 4).fill(0))).toBe(true);
  });

  test("detects a transparent frame", () => {
    expect(isBlankFrame(new Uint8ClampedArray(32 * 32 * 4))).toBe(true);
  });

  test("accepts a frame with real detail", () => {
    const pixels = new Uint8ClampedArray(32 * 32 * 4);
    for (let index = 0; index < pixels.length; index += 4) {
      const bright = (index / 4) % 2 === 0;
      pixels[index] = bright ? 240 : 10;
      pixels[index + 1] = bright ? 210 : 20;
      pixels[index + 2] = bright ? 160 : 30;
      pixels[index + 3] = 255;
    }
    expect(isBlankFrame(pixels)).toBe(false);
  });
});

describe("retryTimeMs", () => {
  test("moves 150 ms later while staying inside the cue", () => {
    expect(retryTimeMs(1_000, 3_000)).toBe(1_150);
  });

  test("clamps to 50 ms before the end of the cue", () => {
    expect(retryTimeMs(2_980, 3_000)).toBeNull();
    expect(retryTimeMs(2_800, 3_000)).toBe(2_950);
  });

  test("stops when the retry would not advance", () => {
    expect(retryTimeMs(295, 200)).toBeNull();
  });
});
