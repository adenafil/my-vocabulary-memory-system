import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { VocabularyFocusDialog } from "./vocabulary-focus-dialog";

type CopyOptions = { includeImage: boolean; mcp: { name: string | null } | null };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(options: {
  sourceText?: string | null;
  imagePrompt?: { textAvailable: boolean };
  mcp?: { name: string | null; useByDefault: boolean } | null;
  onCopy?: (items: string[], options: CopyOptions) => Promise<boolean>;
  onOpenChange?: (open: boolean) => void;
  onMcpEnabledChange?: (enabled: boolean) => void;
} = {}) {
  return render(
    <VocabularyFocusDialog
      open
      sourceText={options.sourceText === undefined ? "Towel and robe upstairs. Go." : options.sourceText}
      {...(options.imagePrompt ? { imagePrompt: options.imagePrompt } : {})}
      {...(options.mcp !== undefined ? { mcp: options.mcp } : {})}
      onOpenChange={options.onOpenChange ?? (() => {})}
      onCopy={options.onCopy ?? (async () => true)}
      {...(options.onMcpEnabledChange ? { onMcpEnabledChange: options.onMcpEnabledChange } : {})}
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

    await user.click(screen.getByRole("button", { name: /^next \(2\)$/i }));
    expect(screen.getByRole("heading", { name: "Use a dictionary MCP?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel", "set aside"], { includeImage: true, mcp: null }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("splits pasted lists into separate items", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    const input = screen.getByLabelText("Words or phrases");
    await user.click(input);
    await user.paste("set aside, keep up\nloaf of bread");
    await user.click(screen.getByRole("button", { name: /^next \(3\)$/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["set aside", "keep up", "loaf of bread"], { includeImage: true, mcp: null }));
  });

  test("skips the focus list when the user changes their mind", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /skip/i }));
    expect(screen.getByRole("heading", { name: "Use a dictionary MCP?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: null }));
    expect(onCopy).not.toHaveBeenCalledWith(["towel"], expect.anything());
  });

  test("stays open with the selection when copying fails", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    renderDialog({ onCopy, onOpenChange });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the prompt. Try again.");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByText("Section 2 will use 1 word or phrase.")).toBeInTheDocument();
  });

  test("offers manual entry when the capture has no source text", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ sourceText: null, onCopy });

    expect(screen.getByText(/no source text is saved/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Words or phrases"), "keep up{Enter}");
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["keep up"], { includeImage: true, mcp: null }));
  });

  test("removes a chip without removing the suggestion", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("button", { name: "Add robe" }));
    await user.click(screen.getByRole("button", { name: "Remove robe" }));
    expect(screen.getByRole("button", { name: "Add robe" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: null }));
  });

  test("asks whether to include the screenshot after choosing words", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));

    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    expect(onCopy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^text only/i }));
    expect(screen.getByRole("heading", { name: "Use a dictionary MCP?" })).toBeInTheDocument();
    expect(screen.getByText(/Section 2 will use 1 word or phrase\. The prompt uses saved text only\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: false, mcp: null }));
  });

  test("copies with the screenshot when the user chooses it", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith(["towel"], { includeImage: true, mcp: null }));
  });

  test("carries a skipped word list into the screenshot and MCP choices", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^skip/i }));

    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    expect(screen.getByText("Section 2 will let the AI choose the vocabulary.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    expect(screen.getByRole("heading", { name: "Use a dictionary MCP?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: null }));
  });

  test("disables text only when the capture has no saved text", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: false }, onCopy });

    await user.click(screen.getByRole("button", { name: /^next$/i }));

    expect(screen.getByRole("button", { name: /^text only/i })).toBeDisabled();
    expect(screen.getByText(/Text only needs saved Context text/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^with attached screenshot/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: null }));
  });

  test("keeps the MCP choice open when copying fails", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy, onOpenChange });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^text only/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not copy the prompt. Try again.");
    expect(screen.getByRole("heading", { name: "Use a dictionary MCP?" })).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("returns to the word selection from the screenshot choice", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ imagePrompt: { textAvailable: true }, onCopy });

    await user.click(screen.getByRole("button", { name: "Add towel" }));
    await user.click(screen.getByRole("button", { name: /^next \(1\)$/i }));
    await user.click(screen.getByRole("button", { name: /^back$/i }));

    expect(screen.getByRole("heading", { name: "Choose words for section 2" })).toBeInTheDocument();
    expect(screen.getByText("towel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^next \(1\)$/i })).toBeInTheDocument();
  });

  test("returns through the screenshot choice to the word selection", async () => {
    const user = userEvent.setup();
    renderDialog({ imagePrompt: { textAvailable: true } });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^text only/i }));
    await user.click(screen.getByRole("button", { name: /^back$/i }));

    expect(screen.getByRole("heading", { name: "Use the screenshot?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^back$/i }));
    expect(screen.getByRole("heading", { name: "Choose words for section 2" })).toBeInTheDocument();
  });

  test("starts the MCP step on and names the configured server", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ mcp: { name: "lexicon", useByDefault: true }, onCopy });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    const toggle = screen.getByRole("switch", { name: "Use a dictionary MCP" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("lexicon")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: { name: "lexicon" } }));
  });

  test("copies generic MCP wording when the user turns it on without a configured name", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    renderDialog({ onCopy });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    const toggle = screen.getByRole("switch", { name: "Use a dictionary MCP" });
    expect(toggle).toHaveAttribute("aria-checked", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/No server name is configured/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: { name: null } }));
  });

  test("turns MCP off for a single copy without changing the default", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValue(true);
    const onMcpEnabledChange = vi.fn();
    renderDialog({ mcp: { name: "lexicon", useByDefault: true }, onCopy, onMcpEnabledChange });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("switch", { name: "Use a dictionary MCP" }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onCopy).toHaveBeenCalledWith([], { includeImage: true, mcp: null }));
    expect(onMcpEnabledChange).toHaveBeenCalledWith(false);
  });

  test("remembers the MCP choice only after a successful copy", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onMcpEnabledChange = vi.fn();
    renderDialog({ onCopy, onMcpEnabledChange });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("switch", { name: "Use a dictionary MCP" }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onMcpEnabledChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));
    await waitFor(() => expect(onMcpEnabledChange).toHaveBeenCalledWith(true));
  });

  test("does not save the MCP choice when it matches the default", async () => {
    const user = userEvent.setup();
    const onMcpEnabledChange = vi.fn();
    renderDialog({ mcp: { name: "lexicon", useByDefault: true }, onMcpEnabledChange });

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^copy prompt/i }));

    await waitFor(() => expect(onMcpEnabledChange).not.toHaveBeenCalled());
  });

  test("links to the MCP settings without leaving the copy flow", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /^next$/i }));
    const link = screen.getByRole("link", { name: "Change MCP settings" });
    expect(link).toHaveAttribute("href", "/settings?tab=general");
    expect(link).toHaveAttribute("target", "_blank");
  });
});
