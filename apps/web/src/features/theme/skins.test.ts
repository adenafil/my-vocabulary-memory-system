import { describe, expect, test } from "vitest";
import { DEFAULT_SKIN, isSkinId, SKINS } from "./skins";

describe("skin registry", () => {
  test("registers every skin with a complete palette in both registers", () => {
    expect(SKINS.map(skin => skin.id)).toEqual(["sakura", "studio", "terminal", "album", "garden", "editorial", "cinema", "midnight"]);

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

  test("keeps the Cinema tagline exact", () => {
    expect(SKINS.find(skin => skin.id === "cinema")?.tagline).toBe("Keep the scene, keep the words");
  });

  test("keeps the Midnight tagline exact", () => {
    expect(SKINS.find(skin => skin.id === "midnight")?.tagline).toBe("Quiet hours, clear thoughts");
  });

  test("keeps the Sakura tagline exact", () => {
    expect(SKINS.find(skin => skin.id === "sakura")?.tagline).toBe("Petals by day, lanterns by night");
  });

  test("keeps Sakura as the default and recognizes every registered skin", () => {
    expect(DEFAULT_SKIN).toBe("sakura");
    expect(isSkinId("studio")).toBe(true);
    expect(isSkinId("garden")).toBe(true);
    expect(isSkinId("editorial")).toBe(true);
    expect(isSkinId("cinema")).toBe(true);
    expect(isSkinId("midnight")).toBe(true);
    expect(isSkinId("sakura")).toBe(true);
    expect(isSkinId("unknown")).toBe(false);
    expect(isSkinId(null)).toBe(false);
  });
});
