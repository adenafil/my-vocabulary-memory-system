import { afterEach, describe, expect, test, vi } from "vitest";
import { cancelSpeech, getStoredReadAloudRate, getStoredVoiceURI, listEnglishVoices, pickEnglishVoice, READ_ALOUD_RATE_STORAGE_KEY, resumeSpeechIfPaused, setStoredReadAloudRate, setStoredVoiceURI, SPEECH_VOICE_STORAGE_KEY } from "./speech";

function voice(overrides: Partial<SpeechSynthesisVoice> & Pick<SpeechSynthesisVoice, "name" | "lang">): SpeechSynthesisVoice {
  return { default: false, localService: false, voiceURI: overrides.name, ...overrides };
}

afterEach(() => window.localStorage.clear());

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

  test("uses the voice saved by the picker when it is installed", () => {
    const daniel = voice({ name: "Daniel", lang: "en-GB" });
    const google = voice({ name: "Google US English", lang: "en-US" });
    expect(pickEnglishVoice([daniel, google], "Daniel")).toBe(daniel);
  });

  test("falls back to the best automatic voice when the saved voice is gone", () => {
    const google = voice({ name: "Google US English", lang: "en-US" });
    const zira = voice({ name: "Microsoft Zira", lang: "en-US" });
    expect(pickEnglishVoice([zira, google], "Removed Voice")).toBe(google);
  });

  test("never adopts a saved non-English voice", () => {
    const indonesian = voice({ name: "Google Bahasa Indonesia", lang: "id-ID" });
    expect(pickEnglishVoice([indonesian], "Google Bahasa Indonesia")).toBeNull();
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

describe("listEnglishVoices", () => {
  test("keeps English voices only, best-known first", () => {
    const indonesian = voice({ name: "Google Bahasa Indonesia", lang: "id-ID" });
    const zira = voice({ name: "Microsoft Zira - English (United States)", lang: "en-US" });
    const google = voice({ name: "Google US English", lang: "en-US" });
    expect(listEnglishVoices([indonesian, zira, google])).toEqual([google, zira]);
  });

  test("falls back to other English variants when no en-US voice exists", () => {
    const daniel = voice({ name: "Daniel", lang: "en-GB", localService: true });
    const indonesian = voice({ name: "Google Bahasa Indonesia", lang: "id-ID" });
    expect(listEnglishVoices([indonesian, daniel])).toEqual([daniel]);
  });
});

describe("stored voice preference", () => {
  test("round-trips the picker's choice", () => {
    setStoredVoiceURI("Daniel");
    expect(window.localStorage.getItem(SPEECH_VOICE_STORAGE_KEY)).toBe("Daniel");
    expect(getStoredVoiceURI()).toBe("Daniel");
  });

  test("clears back to automatic", () => {
    setStoredVoiceURI("Daniel");
    setStoredVoiceURI(null);
    expect(getStoredVoiceURI()).toBeNull();
  });

  test("treats blank stored values as automatic", () => {
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "   ");
    expect(getStoredVoiceURI()).toBeNull();
  });

  test("stays silent when storage is blocked", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => setStoredVoiceURI("Daniel")).not.toThrow();
    expect(getStoredVoiceURI()).toBeNull();
    setItem.mockRestore();
    getItem.mockRestore();
  });
});

describe("stored read-aloud speed", () => {
  test("defaults to normal speed", () => {
    expect(getStoredReadAloudRate()).toBe(1);
  });

  test("round-trips a supported speed", () => {
    setStoredReadAloudRate(1.25);
    expect(window.localStorage.getItem(READ_ALOUD_RATE_STORAGE_KEY)).toBe("1.25");
    expect(getStoredReadAloudRate()).toBe(1.25);
  });

  test("ignores an unsupported stored speed", () => {
    window.localStorage.setItem(READ_ALOUD_RATE_STORAGE_KEY, "3");
    expect(getStoredReadAloudRate()).toBe(1);
  });
});

describe("speech engine recovery", () => {
  test("cancel clears a paused engine so the next speak is heard", () => {
    const cancel = vi.fn();
    const resume = vi.fn();
    const synth = { cancel, resume, paused: true } as unknown as SpeechSynthesis;

    cancelSpeech(synth);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(cancel.mock.invocationCallOrder[0]!).toBeLessThan(resume.mock.invocationCallOrder[0]!);
  });

  test("cancel leaves an unpaused engine alone", () => {
    const cancel = vi.fn();
    const resume = vi.fn();
    const synth = { cancel, resume, paused: false } as unknown as SpeechSynthesis;

    cancelSpeech(synth);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(resume).not.toHaveBeenCalled();
  });

  test("tolerates engines without pause state or resume support", () => {
    const cancel = vi.fn();
    const synth = { cancel } as unknown as SpeechSynthesis;

    expect(() => resumeSpeechIfPaused(synth)).not.toThrow();
    expect(() => cancelSpeech(synth)).not.toThrow();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
