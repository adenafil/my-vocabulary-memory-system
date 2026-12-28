import { afterEach, describe, expect, test, vi } from "vitest";
import { getSpeechVoicesSnapshot, preloadSpeechVoices, subscribeSpeechVoices } from "./speech-voices";

const english: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
const british: SpeechSynthesisVoice = { name: "Daniel", lang: "en-GB", voiceURI: "Daniel", localService: true, default: false };

function createSynth(initial: SpeechSynthesisVoice[]) {
  let voices = initial;
  const handlers = new Set<() => void>();
  const getVoices = vi.fn(() => voices);
  const addEventListener = vi.fn((type: string, handler: () => void) => {
    if (type === "voiceschanged") handlers.add(handler);
  });
  const removeEventListener = vi.fn((type: string, handler: () => void) => {
    if (type === "voiceschanged") handlers.delete(handler);
  });
  const synth = { getVoices, addEventListener, removeEventListener } as unknown as SpeechSynthesis;
  return {
    synth,
    getVoices,
    addEventListener,
    removeEventListener,
    handlerCount: () => handlers.size,
    update(next: SpeechSynthesisVoice[]) {
      voices = next;
      for (const handler of [...handlers]) handler();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("shared speech voice catalogue", () => {
  test("preloading warms the voices and listens for late arrivals", () => {
    const engine = createSynth([]);
    vi.stubGlobal("speechSynthesis", engine.synth);

    const unsubscribe = preloadSpeechVoices();
    expect(engine.getVoices).toHaveBeenCalledTimes(1);
    expect(engine.addEventListener).toHaveBeenCalledWith("voiceschanged", expect.any(Function));
    expect(getSpeechVoicesSnapshot()).toEqual([]);

    engine.update([english, british]);
    expect(getSpeechVoicesSnapshot()).toEqual([english, british]);

    unsubscribe();
    expect(engine.removeEventListener).toHaveBeenCalledWith("voiceschanged", expect.any(Function));
    expect(engine.handlerCount()).toBe(0);
  });

  test("shares one engine listener across every speech control", () => {
    const engine = createSynth([english]);
    vi.stubGlobal("speechSynthesis", engine.synth);
    const first = vi.fn();
    const second = vi.fn();

    const unsubscribeFirst = subscribeSpeechVoices(first);
    const unsubscribeSecond = subscribeSpeechVoices(second);
    expect(engine.addEventListener).toHaveBeenCalledTimes(1);

    engine.update([english, british]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(getSpeechVoicesSnapshot()).toEqual([english, british]);

    unsubscribeFirst();
    expect(engine.handlerCount()).toBe(1);
    unsubscribeSecond();
    expect(engine.handlerCount()).toBe(0);
  });

  test("re-reads the catalogue when the browser engine is swapped", () => {
    const firstEngine = createSynth([english]);
    vi.stubGlobal("speechSynthesis", firstEngine.synth);
    expect(getSpeechVoicesSnapshot()).toEqual([english]);

    const secondEngine = createSynth([british]);
    vi.stubGlobal("speechSynthesis", secondEngine.synth);
    expect(getSpeechVoicesSnapshot()).toEqual([british]);
    expect(secondEngine.getVoices).toHaveBeenCalledTimes(1);
  });
});
