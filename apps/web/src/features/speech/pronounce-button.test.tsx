import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { PronounceButton } from "./pronounce-button";
import { SPEECH_VOICE_STORAGE_KEY } from "./speech";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
const britishEnglish: SpeechSynthesisVoice = { name: "Daniel", lang: "en-GB", voiceURI: "Daniel", localService: true, default: false };
const localUSEnglish: SpeechSynthesisVoice = { ...googleUSEnglish, name: "Local US English", voiceURI: "Local US English", localService: true };

class MockUtterance {
  text: string;
  lang = "";
  rate = 0;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function installSpeechMock(voices: SpeechSynthesisVoice[] = [googleUSEnglish]) {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const cancel = vi.fn();
  const pause = vi.fn();
  const resume = vi.fn();
  const synth = { speak, cancel, pause, resume, speaking: false, pending: false, paused: false, getVoices: () => voices, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  return { speak, cancel, pause, resume, utterances, synth };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("pronounce button", () => {
  test("speaks an idle term in US English without cancelling anything", async () => {
    const { speak, cancel, utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: "Play pronunciation of “Cut out”" }));

    expect(cancel).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("Cut out");
    expect(utterances[0]!.lang).toBe("en-US");
    expect(utterances[0]!.voice).toBe(googleUSEnglish);
  });

  test("replaces the active term synchronously inside the tap", () => {
    const { speak, cancel, utterances, synth } = installSpeechMock([googleUSEnglish]);
    synth.speaking = true;
    render(<PronounceButton text="Cut out" />);

    fireEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(cancel.mock.invocationCallOrder[0]!).toBeLessThan(speak.mock.invocationCallOrder[0]!);
    expect(utterances[0]!.text).toBe("Cut out");
  });

  test("ignores repeated taps while the first utterance is starting", () => {
    const { speak, cancel } = installSpeechMock();
    render(<PronounceButton text="Cut out" />);
    const button = screen.getByRole("button", { name: /play pronunciation/i });

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(cancel).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("data-starting", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  test("stops playback when the button unmounts", async () => {
    const { speak, cancel } = installSpeechMock();
    const { unmount } = render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();

    unmount();

    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test("unmounting another pronunciation button never cancels active speech", () => {
    const { cancel, utterances } = installSpeechMock();
    const first = render(<PronounceButton text="First term" />);
    const second = render(<PronounceButton text="Second term" />);

    fireEvent.click(within(first.container).getByRole("button", { name: /play pronunciation/i }));
    act(() => utterances[0]!.onstart?.());
    second.unmount();

    expect(cancel).not.toHaveBeenCalled();

    first.unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test("resumes a paused speech engine before speaking", () => {
    const { speak, resume, synth } = installSpeechMock();
    synth.paused = true;
    render(<PronounceButton text="Cut out" />);

    fireEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(resume).toHaveBeenCalled();
    expect(resume.mock.invocationCallOrder[0]!).toBeLessThan(speak.mock.invocationCallOrder[0]!);
  });

  test("retries once when the first utterance never starts", () => {
    vi.useFakeTimers();
    try {
      const { speak, cancel, utterances } = installSpeechMock([localUSEnglish]);
      render(<PronounceButton text="Cut out" />);
      const button = screen.getByRole("button", { name: /play pronunciation/i });

      fireEvent.click(button);
      expect(speak).toHaveBeenCalledTimes(1);

      act(() => vi.advanceTimersByTime(1_499));
      expect(speak).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(1));
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(speak).toHaveBeenCalledTimes(2);

      // An event from the dropped first attempt must not clear pending state.
      act(() => utterances[0]!.onstart?.());
      expect(button).toHaveAttribute("data-starting", "true");

      act(() => utterances[1]!.onstart?.());
      expect(button).not.toHaveAttribute("data-starting");
      expect(button).toHaveAttribute("data-speaking", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  test("reports a failure when neither attempt starts", () => {
    vi.useFakeTimers();
    try {
      const { speak, cancel } = installSpeechMock([localUSEnglish]);
      render(<PronounceButton text="Cut out" />);
      const button = screen.getByRole("button", { name: /play pronunciation/i });

      fireEvent.click(button);
      act(() => vi.advanceTimersByTime(3_000));

      expect(speak).toHaveBeenCalledTimes(2);
      expect(cancel).toHaveBeenCalledTimes(2);
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Couldn't play pronunciation on this device.");
      expect(button).not.toHaveAttribute("data-starting");
      expect(button).not.toHaveAttribute("aria-busy");
    } finally {
      vi.useRealTimers();
    }
  });

  test("keeps its click away from a clickable parent", async () => {
    const { speak } = installSpeechMock();
    const parentClick = vi.fn();
    render(<div onClick={parentClick}><PronounceButton text="Cut out" /></div>);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(parentClick).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
  });

  test("shows an active state while the term is being spoken", async () => {
    const { utterances } = installSpeechMock();
    render(<PronounceButton text="Cut out" />);
    const button = screen.getByRole("button", { name: /play pronunciation/i });

    await userEvent.click(button);
    expect(button).not.toHaveAttribute("data-speaking");

    act(() => utterances[0]!.onstart?.());
    expect(button).toHaveAttribute("data-speaking", "true");

    act(() => utterances[0]!.onend?.());
    expect(button).not.toHaveAttribute("data-speaking");
  });

  test("still asks for US English when no English voice exists on the device", async () => {
    const { speak, utterances } = installSpeechMock([]);
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.lang).toBe("en-US");
    expect(utterances[0]!.voice).toBeNull();
  });

  test("uses the voice saved by the pronunciation picker", async () => {
    const { utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Daniel");
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(utterances[0]!.voice).toBe(britishEnglish);
  });

  test("falls back to the best installed voice when the saved voice is gone", async () => {
    const { utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Removed Voice");
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));

    expect(utterances[0]!.voice).toBe(googleUSEnglish);
  });

  test("stays compact beside list text", () => {
    installSpeechMock();
    render(<PronounceButton text="Cut out" />);

    expect(screen.getByRole("button", { name: /play pronunciation/i })).toHaveClass("size-9", "min-h-9");
  });

  test("reports a real failure with a toast", async () => {
    const { utterances } = installSpeechMock();
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));
    act(() => utterances[0]!.onerror?.({ error: "synthesis-failed" }));

    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Couldn't play pronunciation on this device.");
  });

  test("stays quiet when the browser reports its own cancellation", async () => {
    const { utterances } = installSpeechMock();
    render(<PronounceButton text="Cut out" />);

    await userEvent.click(screen.getByRole("button", { name: /play pronunciation/i }));
    act(() => utterances[0]!.onerror?.({ error: "interrupted" }));

    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
  });

  test("renders nothing when the browser cannot speak", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    render(<PronounceButton text="Cut out" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
