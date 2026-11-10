import { Plus, Sparkle, X } from "@phosphor-icons/react";
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SwitchRow } from "@/components/ui/switch-row";
import type { AiPromptMcp } from "./ai-prompt";
import { MAX_VOCABULARY_ITEMS, mergeVocabularyItems, parseVocabularyItems, suggestVocabularyItems } from "./vocabulary-focus";

type McpSettings = {
  name: string | null;
  useByDefault: boolean;
};

type VocabularyFocusDialogProps = {
  open: boolean;
  sourceText: string | null;
  /**
   * Image captures get a second step that chooses between the screenshot
   * prompt and a text-only prompt. Every capture then chooses whether the
   * copied prompt should use a dictionary MCP.
   */
  imagePrompt?: { textAvailable: boolean } | null;
  mcp?: McpSettings | null;
  onOpenChange: (open: boolean) => void;
  onCopy: (items: string[], options: { includeImage: boolean; mcp: AiPromptMcp | null }) => Promise<boolean>;
  onMcpEnabledChange?: (enabled: boolean) => void;
};

/**
 * Section 2 is the only part of the AI prompt that names the vocabulary to
 * analyze, so this dialog lets the user choose that list before copying.
 * Image captures then choose whether the prompt should assume an attached
 * screenshot or work from the saved text only. Every capture ends on the MCP
 * step, where the prompt can point at a dictionary server before falling back
 * to the model's own knowledge.
 */
export function VocabularyFocusDialog({ open, sourceText, imagePrompt, mcp, onOpenChange, onCopy, onMcpEnabledChange }: VocabularyFocusDialogProps) {
  const [items, setItems] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [step, setStep] = useState<"words" | "image-context" | "mcp">("words");
  const [chosenItems, setChosenItems] = useState<string[]>([]);
  const [includeImage, setIncludeImage] = useState(true);
  const [useMcp, setUseMcp] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mcpSettings = mcp ?? { name: null, useByDefault: false };

  useEffect(() => {
    if (!open) return;
    setStep("words");
    setCopying(false);
    setError(null);
    setChosenItems([]);
    setIncludeImage(true);
    setUseMcp(mcpSettings.useByDefault);
  }, [open, mcpSettings.useByDefault]);

  const suggestions = useMemo(() => {
    const selected = new Set(items.map(item => item.toLowerCase()));
    return suggestVocabularyItems(sourceText).filter(word => !selected.has(word));
  }, [items, sourceText]);

  const addItems = (value: string) => {
    const parsed = parseVocabularyItems(value);
    if (parsed.length === 0) return;
    setItems(current => mergeVocabularyItems(current, parsed));
    setDraft("");
    setError(null);
  };

  const removeItem = (item: string) => {
    setItems(current => current.filter(value => value !== item));
    setError(null);
  };

  const handleDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addItems(draft);
      return;
    }
    if (event.key === "Backspace" && draft.length === 0 && items.length > 0) {
      event.preventDefault();
      setItems(current => current.slice(0, -1));
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    if (!/[\n,;]/.test(pasted)) return;
    event.preventDefault();
    addItems(draft.trim() ? `${draft},${pasted}` : pasted);
  };

  const copy = async () => {
    if (copying) return;
    setCopying(true);
    setError(null);
    try {
      const copied = await onCopy(chosenItems, {
        includeImage,
        mcp: useMcp ? { name: mcpSettings.name } : null,
      });
      if (!copied) {
        setError("Could not copy the prompt. Try again.");
        return;
      }
      if (useMcp !== mcpSettings.useByDefault) onMcpEnabledChange?.(useMcp);
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy the prompt.");
    } finally {
      setCopying(false);
    }
  };

  const advance = (selection: string[]) => {
    if (copying) return;
    setChosenItems(selection);
    setError(null);
    setStep(imagePrompt ? "image-context" : "mcp");
  };

  const chooseImage = (withImage: boolean) => {
    if (copying) return;
    setIncludeImage(withImage);
    setError(null);
    setStep("mcp");
  };

  const back = () => {
    if (copying) return;
    setError(null);
    setStep(step === "mcp" && imagePrompt ? "image-context" : "words");
  };

  const handleOpenChange = (next: boolean) => {
    if (copying) return;
    onOpenChange(next);
  };

  const askingImage = step === "image-context" && imagePrompt !== undefined;
  const askingMcp = step === "mcp";
  const textAvailable = imagePrompt?.textAvailable === true;
  const mcpName = mcpSettings.name?.trim() || null;
  const selectionSummary = chosenItems.length > 0
    ? `Section 2 will use ${chosenItems.length} ${chosenItems.length === 1 ? "word or phrase" : "words or phrases"}.`
    : "Section 2 will let the AI choose the vocabulary.";
  const imageSummary = imagePrompt
    ? includeImage ? "The prompt assumes the screenshot is attached." : "The prompt uses saved text only."
    : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{askingMcp ? "Use a dictionary MCP?" : askingImage ? "Use the screenshot?" : "Choose words for section 2"}</DialogTitle>
          <DialogDescription>
            {askingMcp
              ? "Choose whether the copied prompt should ask your AI app to check a dictionary MCP before using its own knowledge."
              : askingImage
                ? "Choose whether the copied prompt should tell the AI to read the screenshot you attach, or analyze only the text saved in this capture. No image is uploaded automatically."
                : "Section 2 breaks down vocabulary. Add the exact words or phrases you want analyzed, or skip and let the AI choose."}
          </DialogDescription>
        </DialogHeader>

        {askingMcp ? (
          <>
            <DialogBody className="space-y-4">
              <div className="rounded-xl border-2 border-ink/20 bg-muted/20 p-3">
                <SwitchRow
                  label="Use a dictionary MCP"
                  help="The prompt calls lookup_word first, then search_terms for misspellings. Make sure the server is connected in your AI app."
                  checked={useMcp}
                  onChange={setUseMcp}
                  disabled={copying}
                />
              </div>

              <p className="text-sm leading-relaxed text-muted-foreground">
                {useMcp
                  ? mcpName
                    ? <>The prompt will name <span className="font-mono font-bold text-foreground">{mcpName}</span> and ask for a lookup before any definition.</>
                    : "No server name is configured, so the prompt will refer to the connected dictionary MCP and name the lookup_word and search_terms tools."
                  : "The prompt will use the AI's own dictionary knowledge and mark claims it cannot verify."}
              </p>

              <p className="text-xs leading-relaxed text-muted-foreground">
                {selectionSummary}{imageSummary ? ` ${imageSummary}` : ""}{" "}
                <a href="/settings?tab=general" target="_blank" rel="noreferrer" className="font-bold underline underline-offset-2 hover:text-foreground">Change MCP settings</a>
              </p>

              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button type="button" variant="ghost" onClick={back} disabled={copying}>Back</Button>
                <Button type="button" onClick={() => void copy()} disabled={copying}>{copying ? "Copying…" : "Copy prompt"}</Button>
              </div>
            </DialogFooter>
          </>
        ) : askingImage ? (
          <>
            <DialogBody className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="h-auto min-h-0 flex-col items-start justify-start gap-1 whitespace-normal px-4 py-3 text-left"
                  onClick={() => chooseImage(true)}
                  disabled={copying}
                >
                  <span>With attached screenshot</span>
                  <span className="text-xs font-normal leading-relaxed text-muted-foreground">Paste the prompt, then attach this capture in your AI chat.</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-auto min-h-0 flex-col items-start justify-start gap-1 whitespace-normal px-4 py-3 text-left"
                  onClick={() => chooseImage(false)}
                  disabled={copying || !textAvailable}
                >
                  <span>Text only</span>
                  <span className="text-xs font-normal leading-relaxed text-muted-foreground">No screenshot needed. The prompt includes the saved text.</span>
                </Button>
              </div>

              {!textAvailable && (
                <p className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm leading-relaxed text-muted-foreground">
                  Text only needs saved Context text. Add it in Curation details or use Copy AI prompt + OCR first.
                </p>
              )}

              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button type="button" variant="ghost" onClick={back} disabled={copying}>
                  Back
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">{selectionSummary}</p>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogBody className="space-y-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Source text</p>
                {sourceText ? (
                  <p className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm leading-relaxed">{sourceText}</p>
                ) : (
                  <p className="mt-2 rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm text-muted-foreground">
                    No source text is saved for this capture. Type the words you want below.
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <Label htmlFor="vocabulary-focus-input">Words or phrases</Label>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{items.length}/{MAX_VOCABULARY_ITEMS}</span>
                </div>
                {items.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {items.map(item => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 rounded-full border-2 border-sticker-ink bg-sticker-yellow px-3 py-1 text-sm font-semibold text-sticker-ink"
                      >
                        {item}
                        <button
                          type="button"
                          onClick={() => removeItem(item)}
                          aria-label={`Remove ${item}`}
                          className="grid size-5 place-items-center rounded-full transition-colors hover:bg-sticker-ink/15"
                        >
                          <X weight="bold" className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    id="vocabulary-focus-input"
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    onKeyDown={handleDraftKeyDown}
                    onPaste={handlePaste}
                    placeholder="Type a word or phrase, then press Enter"
                    autoFocus
                    disabled={copying || items.length >= MAX_VOCABULARY_ITEMS}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => addItems(draft)}
                    disabled={copying || !draft.trim() || items.length >= MAX_VOCABULARY_ITEMS}
                  >
                    Add
                  </Button>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Up to {MAX_VOCABULARY_ITEMS} items. Phrases like &quot;set aside&quot; work too. Leave this empty or skip to let the AI choose.
                </p>
              </div>

              {suggestions.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <Sparkle weight="bold" className="size-3" /> Words from this capture
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map(word => (
                      <button
                        key={word}
                        type="button"
                        onClick={() => addItems(word)}
                        aria-label={`Add ${word}`}
                        disabled={copying || items.length >= MAX_VOCABULARY_ITEMS}
                        className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-card px-3 py-1 text-sm font-semibold shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard active:translate-y-0 active:shadow-none disabled:pointer-events-none disabled:opacity-45"
                      >
                        <Plus weight="bold" className="size-3" /> {word}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={() => advance([])} disabled={copying}>
                  Skip — let AI choose
                </Button>
                <Button type="button" onClick={() => advance(items)} disabled={copying}>
                  {items.length > 0 ? `Next (${items.length})` : "Next"}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
