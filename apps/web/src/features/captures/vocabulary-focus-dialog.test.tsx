import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MAX_VOCABULARY_ITEMS } from "./vocabulary-focus";
import { VocabularyFocusDialog } from "./vocabulary-focus-dialog";

type CopyOptions = { includeImage: boolean };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(options: {
  sourceText?: string | null;
  imagePrompt?: { textAvailable: boolean };
  onCopyScreenshot?: () => Promise<boolean>;
  onCopy?: (items: string[], options: CopyOptions) => Promise<boolean>;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  return render(
    <VocabularyFocusDialog
      open
      sourceText={options.sourceText === undefined ? "Towel and robe upstairs. Go." : options.sourceText}
      {...(options.imagePrompt ? { imagePrompt: options.imagePrompt } : {})}
      {...(options.onCopyScreenshot ? { onCopyScreenshot: options.onCopyScreenshot } : {})}
      onOpenChange={options.onOpenChange ?? (() => {})}
      onCopy={options.onCopy ?? (async () => true)}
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
    await user.click(screen.getByRole("option", { name: "towel" }));
    expect(screen.queryByRole("option", { name: "towel" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Words or phrases"), "set aside{Enter}");
    expect(screen.getByText("set aside")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel", "set aside"], { includeImage: true }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("keeps comma entry and Backspace chip removal working with suggestions open", async () => {
    const user = userEvent.setup();
    renderDialog();

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.type(input, "keep");
    await user.keyboard(",");
    await user.type(input, "up");
    await user.keyboard(",");
    expect(screen.getByRole("button", { name: "Remove keep" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove up" })).toBeInTheDocument();

    await user.keyboard("{Backspace}");
    expect(screen.queryByRole("button", { name: "Remove up" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove keep" })).toBeInTheDocument();
  });

  test("uses controlled selections supplied by the page", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [items, setItems] = useState(["robe"]);
      return (
        <VocabularyFocusDialog
          open
          sourceText="Towel and robe upstairs. Go."
          selectedItems={items}
          onSelectedItemsChange={setItems}
          onOpenChange={() => {}}
          onCopy={async () => true}
        />
      );
    }
    render(<Harness />);
    const highlights = () => Array.from(document.querySelectorAll("[data-vocabulary-highlight]")).map(node => node.textContent);

    expect(highlights()).toEqual(["robe"]);
    expect(screen.getByRole("button", { name: "Remove robe" })).toBeInTheDocument();
    await user.click(screen.getByLabelText("Words or phrases"));
    expect(screen.queryByRole("option", { name: "robe" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "towel" }));
    expect(highlights()).toEqual(["Towel", "robe"]);
    expect(screen.getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove robe" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove robe" }));
    expect(highlights()).toEqual(["Towel"]);
    expect(screen.queryByRole("button", { name: "Remove robe" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
  });

  test("highlights selected chips in the source text and clears them when removed", async () => {
    const user = userEvent.setup();
    renderDialog({ sourceText: "Towel and robe upstairs. Towel." });
    const highlights = () => Array.from(document.querySelectorAll("[data-vocabulary-highlight]")).map(node => node.textContent);

    await user.click(screen.getByRole("option", { name: "towel" }));
    expect(highlights()).toEqual(["Towel", "Towel"]);

    await user.type(screen.getByLabelText("Words or phrases"), "set aside{Enter}");
    expect(highlights()).toEqual(["Towel", "Towel"]);

    await user.click(screen.getByRole("button", { name: "Remove towel" }));
    expect(highlights()).toEqual([]);
    expect(screen.getByText("Towel and robe upstairs. Towel.")).toBeInTheDocument();
  });

  test("lets an IME finish composing before treating Enter, commas, arrows, or Escape as delimiters", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    renderDialog({ onCopy, onOpenChange });

    const input = screen.getByLabelText("Words or phrases");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
    expect(screen.getByRole("option", { name: "towel" })).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.type(input, "keep up");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: ",", isComposing: true });

    expect(screen.queryByRole("button", { name: "Remove keep up" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true }));
  });

  test("splits pasted lists into separate items", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.paste("set aside, keep up\nloaf of bread");
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["set aside", "keep up", "loaf of bread"], { includeImage: true }));
  });

  test("skips the focus list when the user changes their mind", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /skip/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true }));
    expect(onCopy).not.toHaveBeenCalledWith(["towel"], expect.anything());
  });

  test("stays open with the selection when copying fails", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    renderDialog({ onCopy, onOpenChange });

    await user.click(screen.getByRole("option", { name: "towel" }));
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

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["keep up"], { includeImage: true }));
  });

  test("removes a chip without removing the suggestion", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("option", { name: "robe" }));
    await user.click(screen.getByRole("button", { name: "Remove robe" }));
    expect(screen.getByRole("option", { name: "robe" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true }));
  });

  test("asks whether to include the screenshot after choosing words", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));

    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    expect(onCopy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^text only/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: false }));
  });

  test("copies with the screenshot when the user chooses it", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: true }));
  });

  test("copies the screenshot before the prompt when the clipboard path is available", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onCopyScreenshot = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy, onCopyScreenshot });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(onCopyScreenshot).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("heading", { name: "Screenshot copied" })).toBeInTheDocument();
    expect(onCopy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^copy prompt$/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: true, screenshotCopied: true }));
  });

  test("falls back to copying the prompt when the screenshot cannot be copied", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onCopyScreenshot = vi.fn().mockResolvedValue(false);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy, onCopyScreenshot });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: true }));
    expect(screen.queryByRole("heading", { name: "Screenshot copied" })).not.toBeInTheDocument();
  });

  test("offers another screenshot copy when the first paste is lost", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onCopyScreenshot = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy, onCopyScreenshot });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    expect(await screen.findByRole("heading", { name: "Screenshot copied" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /copy screenshot again/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the screenshot");
    expect(onCopyScreenshot).toHaveBeenCalledTimes(2);
  });

  test("carries a skipped word list into the screenshot choice", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^skip/i }));

    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    expect(screen.getByText("Section 2 will let the AI choose the vocabulary.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true }));
  });

  test("disables text only when the capture has no saved text", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: false }, onCopy });

    await user.click(screen.getByRole("button", { name: /^next$/i }));

    expect(screen.getByRole("button", { name: /^text only/i })).toBeDisabled();
    expect(screen.getByText(/Text only needs saved Context text/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true }));
  });

  test("keeps the screenshot choice open when copying fails", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy, onOpenChange });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^text only/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the prompt. Try again.");
    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("returns to the word selection from the screenshot choice", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("option", { name: "towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^back$/i }));

    expect(screen.getByRole("heading", { name: "Choose words for section 2" })).toBeInTheDocument();
    expect(screen.getByText("towel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^next \(1\)$/i })).toBeInTheDocument();
  });

  test("opens as a full-screen sheet on mobile", () => {
    renderDialog();
    expect(screen.getByRole("dialog")).toHaveClass("h-dvh", "w-full");
  });

  test("collapses a long source text behind Show more, in the sheet body", async () => {
    const user = userEvent.setup();
    const longSource = "The quick brown fox jumps over the lazy dog. ".repeat(12).trim();
    renderDialog({ sourceText: longSource });

    await waitFor(() => expect(screen.getByText(longSource)).toHaveClass("overflow-hidden"));
    const source = screen.getByText(longSource);
    expect(source).not.toHaveClass("overflow-y-auto");
    expect(screen.queryByRole("button", { name: "Show less" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(source).not.toHaveClass("overflow-hidden");
    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getByText(longSource)).toHaveClass("overflow-hidden");
  });

  test("does not offer Show more for a short source text", () => {
    renderDialog();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  test("opens source suggestions on focus and searches the full source for words and phrases", async () => {
    const user = userEvent.setup();
    renderDialog({ sourceText: "Towel and robe upstairs. She set aside the loaf of bread for later." });

    const input = screen.getByLabelText("Words or phrases");
    expect(input).toHaveAttribute("role", "combobox");
    await user.click(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox", { name: "Suggestions from this capture" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "towel" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "robe" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "upstairs" })).toBeInTheDocument();

    await user.type(input, "loaf");
    expect(screen.getByRole("option", { name: "loaf" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "loaf of bread" })).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, "aside");
    expect(screen.getByRole("option", { name: "set aside" })).toBeInTheDocument();
  });

  test("navigates suggestions with the arrow keys and adds the active suggestion or typed draft on Enter", async () => {
    const user = userEvent.setup();
    renderDialog({ sourceText: "Towel and robe upstairs. Towel." });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    expect(screen.getByRole("option", { name: "towel" })).toHaveAttribute("aria-selected", "false");

    await user.keyboard("{ArrowDown}");
    const towelOption = screen.getByRole("option", { name: "towel" });
    expect(towelOption).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute("aria-activedescendant", towelOption.id);

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: "robe" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("option", { name: "towel" })).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "towel" })).not.toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.type(input, "set aside{Enter}");
    expect(screen.getByRole("button", { name: "Remove set aside" })).toBeInTheDocument();
  });

  test("shows a no-match hint that still adds free text on Enter", async () => {
    const user = userEvent.setup();
    renderDialog({ sourceText: "Towel and robe upstairs." });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.type(input, "zephyr");

    const hint = screen.getByRole("status");
    expect(hint).toHaveTextContent("No matches in this capture");
    expect(hint).toHaveTextContent("zephyr");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Remove zephyr" })).toBeInTheDocument();
  });

  test("keeps focus in the combobox and the panel open when clicking suggestions", async () => {
    const user = userEvent.setup();
    renderDialog({ sourceText: "Towel and robe upstairs. Towel." });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.click(screen.getByRole("option", { name: "towel" }));

    expect(screen.getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "towel" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "robe" }));
    expect(screen.getByRole("button", { name: "Remove robe" })).toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  test("closes the suggestions on Escape before closing the sheet", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <VocabularyFocusDialog
          open={open}
          sourceText="Towel and robe upstairs."
          onOpenChange={next => { onOpenChange(next); setOpen(next); }}
          onCopy={async () => true}
        />
      );
    }
    render(<Harness />);

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Choose words for section 2" })).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  test("keeps the 20-item cap and closes the suggestions when the list is full", async () => {
    const user = userEvent.setup();
    renderDialog();

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.paste(Array.from({ length: MAX_VOCABULARY_ITEMS - 1 }, (_, index) => `item ${index}`).join(","));
    expect(screen.getByText(`19/${MAX_VOCABULARY_ITEMS}`)).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "towel" }));
    expect(screen.getByText(`${MAX_VOCABULARY_ITEMS}/${MAX_VOCABULARY_ITEMS}`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove towel" })).toBeInTheDocument();
    expect(input).toBeDisabled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("returns focus to the trigger when the sheet closes", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(true);
      const triggerRef = useRef<HTMLButtonElement>(null);
      return <>
        <button ref={triggerRef} type="button">Open vocabulary picker</button>
        <VocabularyFocusDialog
          open={open}
          sourceText="Towel and robe upstairs. Go."
          onOpenChange={setOpen}
          onCopy={async () => true}
          returnFocus={triggerRef}
        />
      </>;
    }
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Close vocabulary picker" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Open vocabulary picker" })).toHaveFocus());
  });
});
