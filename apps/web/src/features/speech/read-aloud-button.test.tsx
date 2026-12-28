import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { PASSAGE_CHUNK_MAX_CHARS } from "./passage-speech";
import { ReadAloudButton } from "./read-aloud-button";
import { READ_ALOUD_RATE_STORAGE_KEY, SPEECH_VOICE_STORAGE_KEY } from "./speech";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
const britishEnglish: SpeechSynthesisVoice = { name: "Daniel", lang: "en-GB", voiceURI: "Daniel", localService: true, default: false };
const localUSEnglish: SpeechSynthesisVoice = { ...googleUSEnglish, name: "Local US English", voiceURI: "Local US English", localService: true };

class MockUtterance {
  lang = "";
  rate = 1;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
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
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  return { speak, cancel, pause, resume, utterances, synth };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("read aloud button", () => {
  test("renders nothing when the browser cannot speak", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    render(<ReadAloudButton text="The rain stopped." />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("renders nothing for an empty passage", () => {
    installSpeechMock();
    render(<ReadAloudButton text="   " />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("reads the passage in US English at normal speed", async () => {
    const { speak, utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.text).toBe("The rain stopped.");
    expect(utterances[0]!.lang).toBe("en-US");
    expect(utterances[0]!.rate).toBe(1);
    expect(utterances[0]!.voice).toBe(googleUSEnglish);
  });

  test("queues a long passage as short chunks", async () => {
    const { speak, utterances } = installSpeechMock();
    const text = "x".repeat(450);
    render(<ReadAloudButton text={text} />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(3);
    expect(utterances.every(utterance => utterance.text.length <= PASSAGE_CHUNK_MAX_CHARS)).toBe(true);
    expect(utterances.map(utterance => utterance.text).join("")).toBe(text);
  });

  test("shows pending feedback until the first utterance starts", async () => {
    const { utterances } = installSpeechMock();
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    const starting = screen.getByRole("button", { name: "Starting…" });
    expect(starting).toBeDisabled();
    expect(starting).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    act(() => utterances[0]!.onstart?.());
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  test("pauses, resumes, and stops playback", async () => {
    const { cancel, pause, resume, utterances } = installSpeechMock();
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(pause).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(resume).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
  });

  test("clears a paused engine on stop so the next tap still plays", async () => {
    const { cancel, resume, speak, utterances, synth } = installSpeechMock();
    resume.mockImplementation(() => {
      synth.paused = false;
    });
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    synth.paused = true;

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalled();
    expect(synth.paused).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(speak).toHaveBeenCalledTimes(2);
  });

  test("remembers the chosen reading speed", async () => {
    const { speak, utterances } = installSpeechMock();
    const user = userEvent.setup();
    render(<ReadAloudButton text="The rain stopped." />);

    await user.click(screen.getByRole("button", { name: "Reading speed 1×" }));
    await user.click(screen.getByRole("button", { name: "1.25×" }));

    expect(window.localStorage.getItem(READ_ALOUD_RATE_STORAGE_KEY)).toBe("1.25");
    expect(screen.getByRole("button", { name: "Reading speed 1.25×" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(speak).toHaveBeenCalledTimes(1);
    expect(utterances[0]!.rate).toBe(1.25);
  });

  test("starts on the saved reading speed", async () => {
    const { utterances } = installSpeechMock();
    window.localStorage.setItem(READ_ALOUD_RATE_STORAGE_KEY, "1.5");
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(utterances[0]!.rate).toBe(1.5);
  });

  test("restarts the current sentence synchronously when the speed changes mid-read", async () => {
    const { cancel, speak, utterances, synth } = installSpeechMock();
    const user = userEvent.setup();
    render(<ReadAloudButton text="First sentence. Second sentence." />);

    await user.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    synth.speaking = true;

    await user.click(screen.getByRole("button", { name: "Reading speed 1×" }));
    await user.click(screen.getByRole("button", { name: "1.5×" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(utterances[1]!.rate).toBe(1.5);
  });

  test("uses the pronunciation voice the reader chose", async () => {
    const { utterances } = installSpeechMock([britishEnglish, googleUSEnglish]);
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Daniel");
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(utterances[0]!.voice).toBe(britishEnglish);
  });

  test("stays quiet when playback is interrupted by another voice", async () => {
    const { utterances } = installSpeechMock();
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onerror?.({ error: "interrupted" }));

    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
  });

  test("reports a real failure with a toast", async () => {
    const { cancel, utterances } = installSpeechMock();
    render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onerror?.({ error: "synthesis-failed" }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Read aloud" })).toBeInTheDocument();
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Couldn't read this text on this device.");
  });

  test("stops playback when the button unmounts", async () => {
    const { cancel } = installSpeechMock();
    const { unmount } = render(<ReadAloudButton text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(cancel).not.toHaveBeenCalled();

    unmount();

    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test("unmounting an unrelated reader never cancels active speech", async () => {
    const { cancel, utterances } = installSpeechMock();
    const first = render(<ReadAloudButton text="The first passage." />);
    const second = render(<ReadAloudButton text="The second passage." />);

    await userEvent.click(within(first.container).getByRole("button", { name: "Read aloud" }));
    act(() => utterances[0]!.onstart?.());
    second.unmount();

    expect(cancel).not.toHaveBeenCalled();

    first.unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  test("resumes a paused speech engine before starting", () => {
    const { resume, speak, synth } = installSpeechMock();
    synth.paused = true;
    render(<ReadAloudButton text="The rain stopped." />);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));

    expect(resume).toHaveBeenCalled();
    expect(resume.mock.invocationCallOrder[0]!).toBeLessThan(speak.mock.invocationCallOrder[0]!);
  });

  test("retries once when the first utterance never starts", () => {
    vi.useFakeTimers();
    const { speak, cancel, utterances } = installSpeechMock([localUSEnglish]);
    render(<ReadAloudButton text="The rain stopped." />);

    fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    expect(speak).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(1_500));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(2);

    act(() => utterances[0]!.onstart?.());
    expect(screen.getByRole("button", { name: "Starting…" })).toBeInTheDocument();

    act(() => utterances[1]!.onstart?.());
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });
});
