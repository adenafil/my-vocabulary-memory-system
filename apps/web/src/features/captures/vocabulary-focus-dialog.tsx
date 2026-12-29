import { ChevronDown, Plus, Sparkles, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { isImeComposing, isImeConfirmingEnter } from "@/lib/ime";
import { cn } from "@/lib/utils";
import { useFinePointer } from "@/lib/use-fine-pointer";
import { MAX_VOCABULARY_ITEMS, mergeVocabularyItems, parseVocabularyItems, splitVocabularyHighlights, suggestVocabularyMatches } from "./vocabulary-focus";

/** jsdom reports zero heights, so long test content still gets a toggle. */
const COLLAPSED_SOURCE_TEXT_LENGTH = 320;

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
  /** Control that opened the sheet; focus returns here when it closes. */
  returnFocus?: RefObject<HTMLElement | null>;
  /**
   * Selections can be kept by the page so closing and reopening the picker
   * restores them. When omitted, the dialog keeps its own selection state.
   */
  selectedItems?: string[];
  onSelectedItemsChange?: (items: string[]) => void;
};

/**
 * Section 2 is the only part of the AI prompt that names the vocabulary to
 * analyze, so this dialog lets the user choose that list before copying.
 * Image captures then choose whether the prompt should assume an attached
 * screenshot or work from the saved text only.
 */
export function VocabularyFocusDialog({ open, sourceText, imagePrompt, onCopyScreenshot, onOpenChange, onCopy, returnFocus, selectedItems, onSelectedItemsChange }: VocabularyFocusDialogProps) {
  const finePointer = useFinePointer();
  const [uncontrolledItems, setUncontrolledItems] = useState<string[]>([]);
  const items = selectedItems ?? uncontrolledItems;
  const [draft, setDraft] = useState("");
  const [step, setStep] = useState<"words" | "image-context" | "screenshot">("words");
  const [chosenItems, setChosenItems] = useState<string[]>([]);
  const [copying, setCopying] = useState<"copy" | "skip" | "image" | "text" | "screenshot" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceExpanded, setSourceExpanded] = useState(false);
  const [sourceCanExpand, setSourceCanExpand] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const sourceTextId = useId();
  const inputId = useId();
  const listboxId = useId();
  const helperId = useId();
  // The sheet portal mounts after the first commit, so track the node in
  // state to re-measure once the text element actually exists.
  const [sourceNode, setSourceNode] = useState<HTMLParagraphElement | null>(null);
  const sourceTextValue = sourceText?.trim() ?? "";

  useEffect(() => {
    if (!open) {
      setSuggestionsOpen(false);
      setActiveIndex(-1);
      return;
    }
    setStep("words");
    setCopying(null);
    setError(null);
    setSourceExpanded(false);
  }, [open]);

  // Measure the collapsed source text so the toggle only appears when the
  // preview actually clips. Expanded text stays in the sheet's one scroller.
  useLayoutEffect(() => {
    if (sourceExpanded || !sourceTextValue || !sourceNode) return;
    const measure = () => {
      const overflows = sourceNode.clientHeight > 0
        ? sourceNode.scrollHeight > sourceNode.clientHeight + 1
        : sourceTextValue.length > COLLAPSED_SOURCE_TEXT_LENGTH;
      setSourceCanExpand(current => current === overflows ? current : overflows);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(sourceNode);
    return () => observer.disconnect();
  }, [sourceExpanded, sourceNode, sourceTextValue]);

  const suggestions = useMemo(
    () => suggestVocabularyMatches(sourceText, draft, { exclude: items }),
    [draft, items, sourceText],
  );
  const sourceSegments = useMemo(
    () => splitVocabularyHighlights(sourceText, items),
    [items, sourceText],
  );

  useEffect(() => {
    if (activeIndex >= suggestions.length) setActiveIndex(-1);
  }, [activeIndex, suggestions.length]);

  useEffect(() => {
    if (items.length < MAX_VOCABULARY_ITEMS) return;
    setSuggestionsOpen(false);
    setActiveIndex(-1);
  }, [items.length]);

  const changeItems = (update: (current: string[]) => string[]) => {
    const next = update(items);
    if (selectedItems === undefined) setUncontrolledItems(next);
    onSelectedItemsChange?.(next);
  };

  const addItems = (value: string) => {
    const parsed = parseVocabularyItems(value);
    if (parsed.length === 0) return;
    changeItems(current => mergeVocabularyItems(current, parsed));
    setDraft("");
    setActiveIndex(-1);
    setError(null);
  };

  const addSuggestion = (item: string) => {
    addItems(item);
    if (items.length + 1 < MAX_VOCABULARY_ITEMS) inputRef.current?.focus();
  };

  const removeItem = (item: string) => {
    changeItems(current => current.filter(value => value !== item));
    setActiveIndex(-1);
    setError(null);
  };

  const handleDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (suggestions.length === 0) return;
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!suggestionsOpen) {
        setSuggestionsOpen(true);
        setActiveIndex(direction === 1 ? 0 : suggestions.length - 1);
        return;
      }
      setActiveIndex(current => {
        if (current < 0 || current >= suggestions.length) return direction === 1 ? 0 : suggestions.length - 1;
        const next = current + direction;
        if (next < 0) return suggestions.length - 1;
        if (next >= suggestions.length) return 0;
        return next;
      });
      return;
    }
    if (event.key === "Escape") {
      if (suggestionsOpen) {
        event.preventDefault();
        event.stopPropagation();
        setSuggestionsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (event.key === "Enter") {
      if (isImeConfirmingEnter(event)) return;
      event.preventDefault();
      const activeSuggestion = suggestionsOpen && activeIndex >= 0 ? suggestions[activeIndex] : undefined;
      if (activeSuggestion) addSuggestion(activeSuggestion);
      else addItems(draft);
      return;
    }
    if (event.key === ",") {
      event.preventDefault();
      addItems(draft);
      return;
    }
    if (event.key === "Backspace" && draft.length === 0 && items.length > 0) {
      event.preventDefault();
      changeItems(current => current.slice(0, -1));
      setActiveIndex(-1);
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
  const inputDisabled = copying !== null || items.length >= MAX_VOCABULARY_ITEMS;
  const suggestionsVisible = suggestionsOpen && !inputDisabled && !askingImage && !askingScreenshot;
  const activeSuggestionIndex = activeIndex >= 0 && activeIndex < suggestions.length ? activeIndex : -1;
  const activeOptionId = suggestionsVisible && activeSuggestionIndex >= 0 ? `${listboxId}-option-${activeSuggestionIndex}` : undefined;
  const trimmedDraft = draft.trim();

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        closeLabel="Close vocabulary picker"
        onOpenAutoFocus={event => {
          const input = inputRef.current;
          if (!finePointer || !input || input.disabled) return;
          // Chips before the field are focusable, so keep desktop auto-focus
          // on the combobox and open its suggestions right away.
          event.preventDefault();
          input.focus();
        }}
        onEscapeKeyDown={event => {
          if (event.isComposing || event.keyCode === 229) {
            event.preventDefault();
            return;
          }
          if (step === "words" && suggestionsOpen) {
            event.preventDefault();
            setSuggestionsOpen(false);
            setActiveIndex(-1);
          }
        }}
        onCloseAutoFocus={event => { event.preventDefault(); returnFocus?.current?.focus(); }}
      >
        <SheetHeader>
          <SheetTitle>{askingScreenshot ? "Screenshot copied" : askingImage ? "Use the screenshot?" : "Choose words for section 2"}</SheetTitle>
          <SheetDescription>
            {askingScreenshot
              ? "Paste the screenshot into your AI chat first, then come back here for the prompt."
              : askingImage
                ? "Choose whether the copied prompt should tell the AI to read the screenshot you attach, or analyze only the text saved in this capture. No image is uploaded automatically."
                : "Section 2 breaks down vocabulary. Add the exact words or phrases you want analyzed, or skip and let the AI choose."}
          </SheetDescription>
        </SheetHeader>

        {askingScreenshot ? (
          <>
            <SheetBody className="space-y-4">
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
                <li>Switch to your AI chat and paste the screenshot.</li>
                <li>Return here and copy the prompt.</li>
              </ol>
              <p className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm leading-relaxed text-muted-foreground">
                The screenshot is resized to keep image tokens low. If the subtitles look too small to read, attach the original image from this capture instead.
              </p>
              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </SheetBody>

            <SheetFooter>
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
            </SheetFooter>
          </>
        ) : askingImage ? (
          <>
            <SheetBody className="space-y-4">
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
            </SheetBody>

            <SheetFooter>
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
            </SheetFooter>
          </>
        ) : (
          <>
            <SheetBody className="space-y-5">
              <div>
                <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Source text</p>
                {sourceText ? (
                  <>
                    <div className="mt-2 rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3">
                      <p
                        id={sourceTextId}
                        ref={setSourceNode}
                        className={cn(
                          "whitespace-pre-wrap break-words text-sm leading-relaxed",
                          !sourceExpanded && sourceCanExpand && "max-h-[7.125rem] overflow-hidden",
                        )}
                      >
                        {sourceSegments.map((segment, index) => segment.item === null
                          ? segment.text
                          : <mark
                            key={`${index}-${segment.item}`}
                            data-vocabulary-highlight
                            className="rounded-[0.15em] bg-sticker-yellow text-sticker-ink [box-decoration-break:clone]"
                          >{segment.text}</mark>)}
                      </p>
                    </div>
                    {sourceCanExpand && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="mt-1"
                        aria-expanded={sourceExpanded}
                        aria-controls={sourceTextId}
                        onClick={() => setSourceExpanded(current => !current)}
                      >
                        {sourceExpanded ? "Show less" : "Show more"}
                        <ChevronDown strokeWidth={2.25} className={cn("transition-transform motion-reduce:transition-none", sourceExpanded && "rotate-180")} />
                      </Button>
                    )}
                  </>
                ) : (
                  <p className="mt-2 rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm text-muted-foreground">
                    No source text is saved for this capture. Type the words you want below.
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <Label htmlFor={inputId}>Words or phrases</Label>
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
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      ref={inputRef}
                      id={inputId}
                      role="combobox"
                      aria-expanded={suggestionsVisible}
                      aria-controls={suggestionsVisible && suggestions.length > 0 ? listboxId : undefined}
                      aria-autocomplete="list"
                      aria-activedescendant={activeOptionId}
                      aria-describedby={helperId}
                      value={draft}
                      onChange={event => { setDraft(event.target.value); setActiveIndex(-1); setSuggestionsOpen(true); }}
                      onFocus={() => setSuggestionsOpen(true)}
                      onClick={() => setSuggestionsOpen(true)}
                      onKeyDown={handleDraftKeyDown}
                      onPaste={handlePaste}
                      placeholder="Type a word or phrase, then press Enter"
                      autoFocus={finePointer}
                      disabled={inputDisabled}
                    />
                    {suggestionsVisible && (
                      suggestions.length > 0 ? (
                        <div className="mt-2 rounded-xl border-2 border-ink bg-card p-1.5 shadow-hard-sm">
                          <p id={`${listboxId}-label`} className="flex items-center gap-1.5 px-2 py-1 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                            <Sparkles strokeWidth={2.25} className="size-3" /> Suggestions from this capture
                          </p>
                          <ul id={listboxId} role="listbox" aria-labelledby={`${listboxId}-label`} className="space-y-0.5">
                            {suggestions.map((suggestion, index) => (
                              <li
                                key={suggestion}
                                id={`${listboxId}-option-${index}`}
                                role="option"
                                aria-selected={index === activeSuggestionIndex}
                                onMouseDown={event => event.preventDefault()}
                                onClick={() => addSuggestion(suggestion)}
                                className={cn(
                                  "flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition-colors",
                                  index === activeSuggestionIndex ? "bg-sticker-yellow text-sticker-ink" : "hover:bg-muted/60",
                                )}
                              >
                                <Plus strokeWidth={2.25} className="size-3 shrink-0" /> {suggestion}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p role="status" className="mt-2 rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3 text-sm leading-relaxed text-muted-foreground">
                          {trimmedDraft.length > 0
                            ? <>No matches in this capture. Press Enter to add <span className="font-semibold text-foreground">“{trimmedDraft}”</span>.</>
                            : sourceTextValue
                              ? "No source words left to suggest. Type a word or phrase to add your own."
                              : "No source words to suggest. Type a word or phrase to add your own."}
                        </p>
                      )
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    className="shrink-0"
                    onClick={() => addItems(draft)}
                    disabled={copying !== null || !draft.trim() || items.length >= MAX_VOCABULARY_ITEMS}
                  >
                    Add
                  </Button>
                </div>
                <p id={helperId} className="text-xs leading-relaxed text-muted-foreground">
                  Up to {MAX_VOCABULARY_ITEMS} items. Focus for source words and phrases; ↑/↓ moves, Enter adds, Escape closes suggestions. Leave empty or skip to let the AI choose.
                </p>
              </div>

              {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </SheetBody>

            <SheetFooter>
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
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
