import { describe, expect, test } from "vitest";
import { DEFAULT_SKIN, isSkinId, SKINS } from "./skins";

describe("skin registry", () => {
  test("registers every skin with a complete palette in both registers", () => {
    expect(SKINS.map(skin => skin.id)).toEqual(["terminal", "album", "garden", "editorial"]);

    for (const skin of SKINS) {
      expect(skin.name).not.toBe("");
      expect(skin.tagline).not.toBe("");
      expect(skin.description).not.toBe("");

      for (const mode of ["light", "dark"] as const) {
        const palette = skin.palette[mode];
        for (const value of Object.values(palette)) {
          expect(value).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  test("keeps Terminal as the default and recognizes Garden and Editorial", () => {
    expect(DEFAULT_SKIN).toBe("terminal");
    expect(isSkinId("garden")).toBe(true);
    expect(isSkinId("editorial")).toBe(true);
    expect(isSkinId("unknown")).toBe(false);
    expect(isSkinId(null)).toBe(false);
  });
});
