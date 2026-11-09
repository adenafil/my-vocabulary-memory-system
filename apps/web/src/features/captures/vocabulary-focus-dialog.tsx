import { Plus, Sparkle, X } from "@phosphor-icons/react";
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_VOCABULARY_ITEMS, mergeVocabularyItems, parseVocabularyItems, suggestVocabularyItems } from "./vocabulary-focus";

type VocabularyFocusDialogProps = {
  open: boolean;
  sourceText: string | null;
  onOpenChange: (open: boolean) => void;
  onCopy: (items: string[]) => Promise<boolean>;
  onSkip: () => Promise<boolean>;
};

/**
 * Section 2 is the only part of the AI prompt that names the vocabulary to
 * analyze, so this dialog lets the user choose that list before copying.
 * Closing without copying leaves the current selection in place for next time.
 */
export function VocabularyFocusDialog({ open, sourceText, onOpenChange, onCopy, onSkip }: VocabularyFocusDialogProps) {
  const [items, setItems] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [copying, setCopying] = useState<"copy" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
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

  const copy = async (includeItems: boolean) => {
    if (copying !== null) return;
    setCopying(includeItems ? "copy" : "skip");
    setError(null);
    try {
      const copied = includeItems ? await onCopy(items) : await onSkip();
      if (copied) onOpenChange(false);
      else setError("Could not copy the prompt. Try again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy the prompt.");
    } finally {
      setCopying(null);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (copying !== null) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose words for section 2</DialogTitle>
          <DialogDescription>
            Section 2 breaks down vocabulary. Add the exact words or phrases you want analyzed, or copy the prompt and let the AI choose.
          </DialogDescription>
        </DialogHeader>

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
              Up to {MAX_VOCABULARY_ITEMS} items. Phrases like &quot;set aside&quot; work too. Leave this empty to let the AI choose.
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
                    disabled={copying !== null || items.length >= MAX_VOCABULARY_ITEMS}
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
            {items.length > 0 && (
              <Button type="button" variant="ghost" onClick={() => void copy(false)} disabled={copying !== null}>
                {copying === "skip" ? "Copying…" : "Skip — let AI choose"}
              </Button>
            )}
            <Button type="button" onClick={() => void copy(true)} disabled={copying !== null}>
              {copying === "copy" ? "Copying…" : items.length > 0 ? `Copy prompt (${items.length})` : "Copy prompt"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
