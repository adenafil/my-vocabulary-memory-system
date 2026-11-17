import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LoopContextButton } from "./loop-context-button";
import { getLoopingSpeech, stopLoopingSpeech } from "./looping-speech-session";

function installSpeechSupport() {
  vi.stubGlobal("speechSynthesis", { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] });
}

afterEach(() => {
  cleanup();
  stopLoopingSpeech();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("loop context button", () => {
  test("starts and stops the looping reader", async () => {
    installSpeechSupport();
    render(<LoopContextButton captureId="cap-1" text="The rain stopped." />);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(screen.getByRole("button", { name: "Stop looping context" })).toHaveAttribute("aria-pressed", "true");
    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "The rain stopped." });

    await userEvent.click(screen.getByRole("button", { name: "Stop looping context" }));

    expect(screen.getByRole("button", { name: "Loop context aloud" })).toHaveAttribute("aria-pressed", "false");
    expect(getLoopingSpeech()).toBeNull();
  });

  test("reads the context without its markdown syntax", async () => {
    installSpeechSupport();
    render(<LoopContextButton captureId="cap-1" text="**The rain stopped.**" />);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(getLoopingSpeech()).toEqual({ id: "cap-1", text: "The rain stopped." });
  });

  test("uses the supplied label in its accessible name", async () => {
    installSpeechSupport();
    render(<LoopContextButton captureId="cap-1" text="The rain stopped." label="saved context" />);

    expect(screen.getByRole("button", { name: "Loop saved context aloud" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Loop saved context aloud" }));
    expect(screen.getByRole("button", { name: "Stop looping saved context" })).toBeInTheDocument();
  });

  test("keeps its click away from a clickable parent", async () => {
    installSpeechSupport();
    const parentClick = vi.fn();
    render(<div onClick={parentClick}><LoopContextButton captureId="cap-1" text="The rain stopped." /></div>);

    await userEvent.click(screen.getByRole("button", { name: "Loop context aloud" }));

    expect(parentClick).not.toHaveBeenCalled();
    expect(getLoopingSpeech()).not.toBeNull();
  });

  test("renders nothing for empty Context", () => {
    installSpeechSupport();
    render(<LoopContextButton captureId="cap-1" text="   " />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("renders nothing when the browser cannot speak", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    render(<LoopContextButton captureId="cap-1" text="The rain stopped." />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("keeps an active loop visible instead of hiding it on hover", async () => {
    installSpeechSupport();
    render(<LoopContextButton captureId="cap-1" text="The rain stopped." revealOnHover />);
    const idle = screen.getByRole("button", { name: "Loop context aloud" });
    expect(idle.className).toContain("[@media(hover:hover)]:opacity-0");

    await userEvent.click(idle);

    const active = screen.getByRole("button", { name: "Stop looping context" });
    expect(active.className).not.toContain("[@media(hover:hover)]:opacity-0");
  });
});
