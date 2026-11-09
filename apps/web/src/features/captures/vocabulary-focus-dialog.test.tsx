import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { VocabularyFocusDialog } from "./vocabulary-focus-dialog";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(options: {
  sourceText?: string | null;
  onCopy?: (items: string[]) => Promise<boolean>;
  onSkip?: () => Promise<boolean>;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  return render(
    <VocabularyFocusDialog
      open
      sourceText={options.sourceText === undefined ? "Towel and robe upstairs. Go." : options.sourceText}
      onOpenChange={options.onOpenChange ?? (() => {})}
      onCopy={options.onCopy ?? (async () => true)}
      onSkip={options.onSkip ?? (async () => true)}
    />,
  );
}

describe("Vocabulary focus dialog", () => {
  test("adds a suggested word and a typed phrase, then copies both", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    renderDialog({ onCopy, onOpenChange });

    expect(screen.getByText("Towel and robe upstairs. Go.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add towel" }));
    expect(screen.queryByRole("button", { name: "Add towel" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Words or phrases"), "set aside{Enter}");
    expect(screen.getByText("set aside")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel", "set aside"]));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("splits pasted lists into separate items", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.paste("set aside, keep up\nloaf of bread");
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["set aside", "keep up", "loaf of bread"]));
  });

  test("skips the focus list when the user changes their mind", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onSkip = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy, onSkip });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /skip/i }));

    await waitFor(() => expect(onSkip).toHaveBeenCalledTimes(1));
    expect(onCopy).not.toHaveBeenCalled();
  });

  test("stays open with the selection when copying fails", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    renderDialog({ onCopy, onOpenChange });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the prompt. Try again.");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByText("towel")).toBeInTheDocument();
  });

  test("offers manual entry when the capture has no source text", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ sourceText: null, onCopy });

    expect(screen.getByText(/no source text is saved/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Words or phrases"), "keep up{Enter}");
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["keep up"]));
  });

  test("removes a chip without removing the suggestion", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("button", { name: "Add robe" }));
    await user.click(screen.getByRole("button", { name: "Remove robe" }));
    expect(screen.getByRole("button", { name: "Add robe" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([]));
  });
});
