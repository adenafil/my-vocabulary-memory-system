import { describe, expect, test } from "vitest";
import { DEFAULT_SKIN, isSkinId, resolveSkinId, SKINS } from "./skins";

describe("skin registry", () => {
  test("registers every skin with a complete palette in both registers", () => {
    expect(SKINS.map(skin => skin.id)).toEqual(["sakura", "studio", "terminal", "album", "broadsheet", "cinema", "midnight"]);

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

  test("keeps the Broadsheet tagline exact", () => {
    expect(SKINS.find(skin => skin.id === "broadsheet")?.tagline).toBe("All the words fit to print");
  });

  test("keeps Album as the default and recognizes every registered skin", () => {
    expect(DEFAULT_SKIN).toBe("album");
    expect(isSkinId("studio")).toBe(true);
    expect(isSkinId("garden")).toBe(false);
    expect(isSkinId("broadsheet")).toBe(true);
    expect(isSkinId("editorial")).toBe(false);
    expect(isSkinId("cinema")).toBe(true);
    expect(isSkinId("midnight")).toBe(true);
    expect(isSkinId("sakura")).toBe(true);
    expect(isSkinId("unknown")).toBe(false);
    expect(isSkinId(null)).toBe(false);
  });

  test("moves the retired Editorial skin to Broadsheet", () => {
    expect(resolveSkinId("editorial")).toBe("broadsheet");
    expect(resolveSkinId("broadsheet")).toBe("broadsheet");
    expect(resolveSkinId("garden")).toBeNull();
    expect(resolveSkinId(null)).toBeNull();
  });
});
