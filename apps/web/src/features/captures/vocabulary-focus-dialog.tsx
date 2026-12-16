import { Plus, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isImeComposing, isImeConfirmingEnter } from "@/lib/ime";
import { useFinePointer } from "@/lib/use-fine-pointer";
import { MAX_VOCABULARY_ITEMS, mergeVocabularyItems, parseVocabularyItems, suggestVocabularyItems } from "./vocabulary-focus";

type VocabularyFocusDialogProps = {
  open: boolean;
  sourceText: string | null;
  /**
   * Image captures get a second step that chooses between the screenshot
   * prompt and a text-only prompt. Omit it for text and moment captures, which
   * copy immediately after the word selection.
   */
  imagePrompt?: { textAvailable: boolean } | null;
  /**
   * Image captures only. Copies a token-friendly screenshot to the clipboard
   * before the prompt. Returning false falls back to the prompt-only path.
   */
  onCopyScreenshot?: () => Promise<boolean>;
  onOpenChange: (open: boolean) => void;
  onCopy: (items: string[], options: { includeImage: boolean; screenshotCopied?: boolean }) => Promise<boolean>;
};

/**
 * Section 2 is the only part of the AI prompt that names the vocabulary to
 * analyze, so this dialog lets the user choose that list before copying.
 * Image captures then choose whether the prompt should assume an attached
 * screenshot or work from the saved text only.
 */
export function VocabularyFocusDialog({ open, sourceText, imagePrompt, onCopyScreenshot, onOpenChange, onCopy }: VocabularyFocusDialogProps) {
  const finePointer = useFinePointer();
  const [items, setItems] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [step, setStep] = useState<"words" | "image-context" | "screenshot">("words");
  const [chosenItems, setChosenItems] = useState<string[]>([]);
  const [copying, setCopying] = useState<"copy" | "skip" | "image" | "text" | "screenshot" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep("words");
    setCopying(null);
    setError(null);
  }, [open]);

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
    if (isImeComposing(event)) return;
    if (event.key === "Enter") {
      if (isImeConfirmingEnter(event)) return;
      event.preventDefault();
      addItems(draft);
      return;
    }
    if (event.key === ",") {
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

  const runCopy = async (
    selection: string[],
    includeImage: boolean,
    source: "copy" | "skip" | "image" | "text",
    screenshotCopied = false,
  ) => {
    setCopying(source);
    setError(null);
    try {
      const copied = await onCopy(selection, screenshotCopied ? { includeImage, screenshotCopied } : { includeImage });
      if (copied) onOpenChange(false);
      else setError("Could not copy the prompt. Try again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy the prompt.");
    } finally {
      setCopying(null);
    }
  };

  const copy = async (
    selection: string[],
    includeImage: boolean,
    source: "copy" | "skip" | "image" | "text",
    screenshotCopied = false,
  ) => {
    if (copying !== null) return;
    await runCopy(selection, includeImage, source, screenshotCopied);
  };

  const prepareScreenshot = async () => {
    if (copying !== null) return;
    if (!onCopyScreenshot) {
      await runCopy(chosenItems, true, "image");
      return;
    }
    setCopying("screenshot");
    setError(null);
    let prepared = false;
    try {
      prepared = await onCopyScreenshot();
    } catch {
      prepared = false;
    } finally {
      setCopying(null);
    }
    if (prepared) {
      setStep("screenshot");
      return;
    }
    // The clipboard rejected the image (or this browser cannot write images),
    // so keep the old flow: copy the prompt and let the user attach the image.
    await runCopy(chosenItems, true, "image");
  };

  const recopyScreenshot = async () => {
    if (copying !== null || !onCopyScreenshot) return;
    setCopying("screenshot");
    setError(null);
    try {
      if (!(await onCopyScreenshot())) {
        setError("Could not copy the screenshot. Attach the image manually or try again.");
      }
    } catch {
      setError("Could not copy the screenshot. Attach the image manually or try again.");
    } finally {
      setCopying(null);
    }
  };

  const advance = (selection: string[], source: "copy" | "skip") => {
    if (copying !== null) return;
    if (imagePrompt) {
      setChosenItems(selection);
      setError(null);
      setStep("image-context");
      return;
    }
    void copy(selection, true, source);
  };

  const handleOpenChange = (next: boolean) => {
    if (copying !== null) return;
    onOpenChange(next);
  };

  const askingImage = step === "image-context" && imagePrompt !== undefined;
  const askingScreenshot = step === "screenshot";
  const textAvailable = imagePrompt?.textAvailable === true;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{askingScreenshot ? "Screenshot copied" : askingImage ? "Use the screenshot?" : "Choose words for section 2"}</DialogTitle>
          <DialogDescription>
            {askingScreenshot
              ? "Paste the screenshot into your AI chat first, then come back here for the prompt."
              : askingImage
                ? "Choose whether the copied prompt should tell the AI to read the screenshot you attach, or analyze only the text saved in this capture. No image is uploaded automatically."
                : "Section 2 breaks down vocabulary. Add the exact words or phrases you want analyzed, or skip and let the AI choose."}
          </DialogDescription>
        </DialogHeader>

        {askingScreenshot ? (
          <>
            <DialogBody className="space-y-4">
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
                <li>Switch to your AI chat and paste the screenshot.</li>
                <li>Return here and copy the prompt.</li>
              </ol>
              <p className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm leading-relaxed text-muted-foreground">
                The screenshot is resized to keep image tokens low. If the subtitles look too small to read, attach the original image from this capture instead.
              </p>
              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button type="button" variant="ghost" onClick={() => { setError(null); setStep("image-context"); }} disabled={copying !== null}>
                  Back
                </Button>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button type="button" variant="secondary" onClick={() => void recopyScreenshot()} disabled={copying !== null}>
                    {copying === "screenshot" ? "Copying…" : "Copy screenshot again"}
                  </Button>
                  <Button type="button" onClick={() => void copy(chosenItems, true, "image", true)} disabled={copying !== null}>
                    {copying === "image" ? "Copying…" : "Copy prompt"}
                  </Button>
                </div>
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
                  onClick={() => void prepareScreenshot()}
                  disabled={copying !== null}
                >
                  <span>{copying === "screenshot" ? "Copying…" : "With attached screenshot"}</span>
                  <span className="text-xs font-normal leading-relaxed text-muted-foreground">Copies a smaller screenshot to your clipboard first, then the prompt.</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="h-auto min-h-0 flex-col items-start justify-start gap-1 whitespace-normal px-4 py-3 text-left"
                  onClick={() => void copy(chosenItems, false, "text")}
                  disabled={copying !== null || !textAvailable}
                >
                  <span>{copying === "text" ? "Copying…" : "Text only"}</span>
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
                <Button type="button" variant="ghost" onClick={() => { setError(null); setStep("words"); }} disabled={copying !== null}>
                  Back
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {chosenItems.length > 0
                    ? `Section 2 will use ${chosenItems.length} ${chosenItems.length === 1 ? "word or phrase" : "words or phrases"}.`
                    : "Section 2 will let the AI choose the vocabulary."}
                </p>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogBody className="space-y-5">
              <div>
                <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Source text</p>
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
                  <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">{items.length}/{MAX_VOCABULARY_ITEMS}</span>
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
                          <X strokeWidth={2.25} className="size-3" />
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
                    autoFocus={finePointer}
                    disabled={copying !== null || items.length >= MAX_VOCABULARY_ITEMS}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => addItems(draft)}
                    disabled={copying !== null || !draft.trim() || items.length >= MAX_VOCABULARY_ITEMS}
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
                  <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <Sparkles strokeWidth={2.25} className="size-3" /> Words from this capture
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map(word => (
                      <button
                        key={word}
                        type="button"
                        onClick={() => addItems(word)}
                        aria-label={`Add ${word}`}
                        disabled={copying !== null || items.length >= MAX_VOCABULARY_ITEMS}
                        className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-card px-3 py-1 text-sm font-semibold shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard active:translate-y-0 active:shadow-none disabled:pointer-events-none disabled:opacity-45"
                      >
                        <Plus strokeWidth={2.25} className="size-3" /> {word}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={() => advance([], "skip")} disabled={copying !== null}>
                  {copying === "skip" ? "Copying…" : "Skip — let AI choose"}
                </Button>
                <Button type="button" onClick={() => advance(items, "copy")} disabled={copying !== null}>
                  {imagePrompt
                    ? items.length > 0 ? `Next (${items.length})` : "Next"
                    : copying === "copy"
                      ? "Copying…"
                      : items.length > 0
                        ? `Copy prompt (${items.length})`
                        : "Copy prompt"}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
