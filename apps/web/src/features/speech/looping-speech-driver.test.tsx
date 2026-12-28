import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { LoopContextButton } from "./loop-context-button";
import { LoopingSpeechDriver } from "./looping-speech-driver";
import { getLoopingSpeech, getLoopingSpeechPlayback, stopLoopingSpeech } from "./looping-speech-session";
import { claimReadAloud, getActiveReaderId, releaseReadAloud } from "./read-aloud-session";
import { SPEECH_VOICE_STORAGE_KEY } from "./speech";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
const britishEnglish: SpeechSynthesisVoice = { name: "Daniel", lang: "en-GB", voiceURI: "Daniel", localService: true, default: false };

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: { name?: string; charIndex: number }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

function installSpeechMock(voices: SpeechSynthesisVoice[] = [googleUSEnglish]) {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const cancel = vi.fn();
  const synth = { speak, cancel, speaking: false, pending: false, getVoices: () => voices, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, cancel, utterances, synth };
}

function renderLoop(captureId = "cap-1", text = "The rain stopped over the city.") {
  return render(<><LoopingSpeechDriver /><LoopContextButton captureId={captureId} text={text} /></>);
}

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  releaseReadAloud("looping-context");
  releaseReadAloud("another-reader");
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("looping speech driver", () => {
  test("reads the Context once and loops it after the gap", () => {
    vi.useFakeTimers();
    const { speak, utterances } = installSpeechMock();
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("The rain stopped over the city.");
    expect(utterances[0]!.lang).toBe("en-US");
    expect(utterances[0]!.voice).toBe(googleUSEnglish);

    act(() => utterances[0]!.onend?.());
    act(() => vi.advanceTimersByTime(349));
    expect(speak).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(1));
    expect(speak).toHaveBeenCalledTimes(2);
    expect(utterances[1]!.text).toBe("The rain stopped over the city.");
  });

  test("stops looping when the same control is clicked again", () => {
    vi.useFakeTimers();
    const { speak, cancel } = installSpeechMock();
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop looping context" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getLoopingSpeech()).toBeNull();

    act(() => vi.advanceTimersByTime(2_000));
    expect(speak).toHaveBeenCalledTimes(1);
  });

  test("starts the newer capture when another card is chosen", () => {
    const { speak, cancel, utterances } = installSpeechMock();
    render(<>
      <LoopingSpeechDriver />
      <LoopContextButton captureId="cap-1" text="The first passage." />
      <LoopContextButton captureId="cap-2" text="The second passage." />
    </>);

    fireEvent.click(screen.getAllByRole("button", { name: "Loop context aloud" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(utterances[1]!.text).toBe("The second passage.");
    expect(screen.getAllByRole("button", { name: "Loop context aloud" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Stop looping context" })).toBeInTheDocument();
  });

  test("replaces another reader's speech on the first tap and owns the queue", () => {
    const { speak, cancel, synth } = installSpeechMock();
    synth.speaking = true;
    claimReadAloud("another-reader");
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(getActiveReaderId()).toBe("looping-context");
  });

  test("uses the pronunciation voice saved in Settings", () => {
    const { utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Daniel");
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(utterances[0]!.voice).toBe(britishEnglish);
  });

  test("stops quietly when another reader claims the speech queue", () => {
    const { cancel } = installSpeechMock();
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(getLoopingSpeech()).not.toBeNull();

    act(() => claimReadAloud("another-reader"));

    expect(getLoopingSpeech()).toBeNull();
    expect(screen.getByRole("button", { name: "Loop context aloud" })).toBeInTheDocument();
    // The new reader owns the queue; the loop must not cancel its audio.
    expect(cancel).not.toHaveBeenCalled();
  });

  test("stops when the driver unmounts", () => {
    const { cancel } = installSpeechMock();
    const { unmount } = renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    unmount();

    expect(getLoopingSpeech()).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test("reports a real failure and stops the loop", () => {
    const { utterances } = installSpeechMock();
    renderLoop();

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    act(() => utterances[0]!.onerror?.({ error: "synthesis-failed" }));

    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Couldn't read this context on this device.");
    expect(getLoopingSpeech()).toBeNull();
  });

  test("publishes the spoken word range and clears it between passes", () => {
    vi.useFakeTimers();
    const { utterances } = installSpeechMock();
    renderLoop("cap-1", "The rain stopped.");

    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-1", status: "idle", range: null });

    act(() => utterances[0]!.onstart?.());
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-1", status: "playing", range: { start: 0, end: 3 } });

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-1", status: "playing", range: { start: 4, end: 8 } });

    act(() => utterances[0]!.onend?.());
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-1", status: "idle", range: null });
    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "The rain stopped." });

    act(() => vi.advanceTimersByTime(350));
    expect(utterances).toHaveLength(2);
    act(() => utterances[1]!.onstart?.());
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-1", status: "playing", range: { start: 0, end: 3 } });
  });

  test("drops stale highlight updates after stopping or switching cards", () => {
    const { utterances } = installSpeechMock();
    render(<>
      <LoopingSpeechDriver />
      <LoopContextButton captureId="cap-1" text="The first passage." />
      <LoopContextButton captureId="cap-2" text="The second passage." />
    </>);

    fireEvent.click(screen.getAllByRole("button", { name: "Loop context aloud" })[0]!);
    act(() => utterances[0]!.onstart?.());
    fireEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-2", status: "idle", range: null });

    act(() => utterances[0]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(getLoopingSpeechPlayback()).toEqual({ id: "cap-2", status: "idle", range: null });

    act(() => utterances[1]!.onstart?.());
    expect(getLoopingSpeechPlayback()?.range).toEqual({ start: 0, end: 3 });
    fireEvent.click(screen.getByRole("button", { name: "Stop looping context" }));
    act(() => utterances[1]!.onboundary?.({ name: "word", charIndex: 4 }));
    expect(getLoopingSpeechPlayback()).toBeNull();
  });
});
