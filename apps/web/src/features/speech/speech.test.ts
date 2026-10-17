import { describe, expect, test } from "vitest";
import { pickEnglishVoice } from "./speech";

function voice(overrides: Partial<SpeechSynthesisVoice> & Pick<SpeechSynthesisVoice, "name" | "lang">): SpeechSynthesisVoice {
  return { default: false, localService: false, voiceURI: overrides.name, ...overrides };
}

describe("pickEnglishVoice", () => {
  test("prefers a US English voice over other English variants", () => {
    const british = voice({ name: "Daniel", lang: "en-GB", localService: true });
    const american = voice({ name: "Microsoft Zira", lang: "en-US" });
    expect(pickEnglishVoice([british, american])).toBe(american);
  });

  test("prefers the best-known US English voice", () => {
    const zira = voice({ name: "Microsoft Zira - English (United States)", lang: "en-US" });
    const google = voice({ name: "Google US English", lang: "en-US" });
    expect(pickEnglishVoice([zira, google])).toBe(google);
  });

  test("falls back to any English voice when no en-US voice exists", () => {
    const indonesian = voice({ name: "Google Bahasa Indonesia", lang: "id-ID" });
    const british = voice({ name: "Daniel", lang: "en-GB" });
    expect(pickEnglishVoice([indonesian, british])).toBe(british);
  });

  test("never returns a non-English voice", () => {
    expect(pickEnglishVoice([voice({ name: "Google Bahasa Indonesia", lang: "id-ID" })])).toBeNull();
  });

  test("prefers local voices when names are equally unknown", () => {
    const remote = voice({ name: "Custom Voice B", lang: "en-US" });
    const local = voice({ name: "Custom Voice A", lang: "en-US", localService: true });
    expect(pickEnglishVoice([remote, local])).toBe(local);
  });

  test("treats underscore language tags as en-US", () => {
    const custom = voice({ name: "Custom", lang: "en_US" });
    const british = voice({ name: "Daniel", lang: "en-GB" });
    expect(pickEnglishVoice([british, custom])).toBe(custom);
  });

  test("returns null for an empty voice list", () => {
    expect(pickEnglishVoice([])).toBeNull();
  });
});
