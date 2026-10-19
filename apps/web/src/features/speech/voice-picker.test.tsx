import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SPEECH_VOICE_STORAGE_KEY } from "./speech";
import { VOICE_SAMPLE_TEXT, VoicePicker } from "./voice-picker";

const googleUSEnglish: SpeechSynthesisVoice = { name: "Google US English", lang: "en-US", voiceURI: "Google US English", localService: false, default: true };
const daniel: SpeechSynthesisVoice = { name: "Daniel", lang: "en-GB", voiceURI: "Daniel", localService: true, default: false };
const indonesian: SpeechSynthesisVoice = { name: "Google Bahasa Indonesia", lang: "id-ID", voiceURI: "Google Bahasa Indonesia", localService: false, default: false };

class MockUtterance {
  lang = "";
  rate = 0;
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

function installSpeechMock(voices: SpeechSynthesisVoice[] = [googleUSEnglish, daniel, indonesian]) {
  const utterances: MockUtterance[] = [];
  const speak = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const synth = { speak, cancel: vi.fn(), speaking: false, pending: false, getVoices: () => voices, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  return { speak, cancel: synth.cancel, utterances, synth };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function openVoicePicker() {
  await userEvent.click(screen.getByRole("button", { name: "Pronunciation voice" }));
  return screen.findByText("Pronunciation voice");
}

describe("voice picker", () => {
  test("renders nothing when the browser cannot speak", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    render(<VoicePicker />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("offers Automatic plus every English voice, hiding other languages", async () => {
    installSpeechMock();
    render(<VoicePicker />);
    await openVoicePicker();

    expect(screen.getByRole("button", { name: /automatic/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /google us english/i })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /daniel/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /bahasa/i })).not.toBeInTheDocument();
  });

  test("saves a chosen voice and plays a sample through it", async () => {
    const { utterances } = installSpeechMock();
    render(<VoicePicker />);
    await openVoicePicker();

    await userEvent.click(screen.getByRole("button", { name: /daniel/i }));

    expect(window.localStorage.getItem(SPEECH_VOICE_STORAGE_KEY)).toBe("Daniel");
    expect(utterances[0]!.voice).toBe(daniel);
    expect(utterances[0]!.text).toBe(VOICE_SAMPLE_TEXT);
    expect(screen.getByRole("button", { name: /daniel/i })).toHaveAttribute("aria-pressed", "true");
  });

  test("starts on the saved voice when it is still installed", async () => {
    installSpeechMock();
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Daniel");
    render(<VoicePicker />);
    await openVoicePicker();

    expect(screen.getByRole("button", { name: /daniel/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /automatic/i })).toHaveAttribute("aria-pressed", "false");
  });

  test("returns to automatic and clears the saved choice", async () => {
    const { utterances } = installSpeechMock();
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Daniel");
    render(<VoicePicker />);
    await openVoicePicker();

    await userEvent.click(screen.getByRole("button", { name: /automatic/i }));

    expect(window.localStorage.getItem(SPEECH_VOICE_STORAGE_KEY)).toBeNull();
    expect(utterances[0]!.voice).toBe(googleUSEnglish);
    expect(screen.getByRole("button", { name: /automatic/i })).toHaveAttribute("aria-pressed", "true");
  });

  test("falls back to automatic when the saved voice is gone", async () => {
    installSpeechMock();
    window.localStorage.setItem(SPEECH_VOICE_STORAGE_KEY, "Removed Voice");
    render(<VoicePicker />);
    await openVoicePicker();

    expect(screen.getByText(/not installed right now/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /automatic/i })).toHaveAttribute("aria-pressed", "true");
  });

  test("explains when the device has no English voices yet", async () => {
    installSpeechMock([indonesian]);
    render(<VoicePicker />);
    await openVoicePicker();

    expect(screen.getByText(/no english voices/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /bahasa/i })).not.toBeInTheDocument();
  });

  test("caps the panel height and scrolls a long voice list", async () => {
    const manyVoices = Array.from({ length: 24 }, (_, index): SpeechSynthesisVoice => ({
      name: `Microsoft Voice ${index + 1} - English (United States)`,
      lang: "en-US",
      voiceURI: `Microsoft Voice ${index + 1}`,
      localService: true,
      default: false,
    }));
    installSpeechMock(manyVoices);
    render(<VoicePicker />);
    await openVoicePicker();

    const list = screen.getByRole("group", { name: "Installed English voices" });
    expect(list).toHaveClass("overflow-y-auto", "min-h-0");
    expect(list.closest("[role='dialog']")).toHaveClass("overflow-hidden", "flex-col");
    expect(screen.getByRole("button", { name: /microsoft voice 24/i })).toBeInTheDocument();
  });
});
