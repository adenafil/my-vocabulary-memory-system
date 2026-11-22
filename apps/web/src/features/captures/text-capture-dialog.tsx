import { zodResolver } from "@hookform/resolvers/zod";
import { TextAlignLeft } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, fieldA11y, focusFirstError } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { emptyToNull } from "@/lib/utils";
import { createTextCapture, createTextCaptures, type TextCaptureBatchChunk } from "./capture-api";
import { MAX_CARD_CHARS, MAX_SPLIT_CARDS, MAX_SPLIT_INPUT_CHARS, splitTextIntoCaptures, type TextSplitMode } from "./text-split";

const schema = z.object({
  mode: z.enum(["single", "split"]),
  textContent: z.string(),
  splitSource: z.string(),
  sourceType: z.string().trim().max(100),
  sourceTitle: z.string().trim().max(500),
  sourceUrl: z.string().trim().max(2_000).refine(value => value === "" || URL.canParse(value), { message: "Enter a valid URL." }),
}).superRefine((values, context) => {
  if (values.mode === "single") {
    const text = values.textContent.trim();
    if (!text) {
      context.addIssue({ code: "custom", path: ["textContent"], message: "Enter the text you found." });
    } else if (text.length > MAX_CARD_CHARS) {
      context.addIssue({ code: "custom", path: ["textContent"], message: "One card holds up to 10,000 characters. Use Split into cards." });
    }
    return;
  }
  if (values.splitSource.length > MAX_SPLIT_INPUT_CHARS) {
    context.addIssue({ code: "custom", path: ["splitSource"], message: `Paste up to ${MAX_SPLIT_INPUT_CHARS.toLocaleString("en-US")} characters at a time.` });
  }
});
type Values = z.infer<typeof schema>;

type DraftCard = {
  id: string;
  position: number;
  textContent: string;
  included: boolean;
};

type BatchMutationInput = {
  values: Values;
  batchId: string;
  chunks: TextCaptureBatchChunk[];
};

const emptyValues: Values = {
  mode: "single",
  textContent: "",
  splitSource: "",
  sourceType: "",
  sourceTitle: "",
  sourceUrl: "",
};

export function TextCaptureDialog({ captureSessionId = null }: { captureSessionId?: string | null }) {
  const [open, setOpen] = useState(false);
  const [splitMode, setSplitMode] = useState<TextSplitMode>("sentence");
  const [cards, setCards] = useState<DraftCard[]>([]);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [splitSnapshot, setSplitSnapshot] = useState<{ text: string; mode: TextSplitMode } | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: emptyValues });
  const mode = form.watch("mode");
  const splitSource = form.watch("splitSource");
  const includedCards = cards.filter(card => card.included);
  const includedCount = includedCards.length;
  const isStale = splitSnapshot !== null && (splitSnapshot.text !== splitSource || splitSnapshot.mode !== splitMode);

  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["captures"] }),
    queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
    queryClient.invalidateQueries({ queryKey: ["sessions"] }),
    queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
  ]);

  const reset = () => {
    form.reset(emptyValues);
    setSplitMode("sentence");
    setCards([]);
    setBatchId(null);
    setSplitSnapshot(null);
    setSplitError(null);
    singleMutation.reset();
    batchMutation.reset();
  };

  const finish = async (message: string) => {
    await invalidate();
    toast.success(message);
    setOpen(false);
    reset();
  };

  const singleMutation = useMutation({
    mutationFn: (values: Values) => createTextCapture({
      textContent: values.textContent.trim(),
      sourceType: emptyToNull(values.sourceType),
      sourceTitle: emptyToNull(values.sourceTitle),
      sourceUrl: emptyToNull(values.sourceUrl),
      ...(captureSessionId ? { captureSessionId } : {}),
    }),
    onSuccess: async () => finish(captureSessionId ? "Text saved to this Session." : "Text saved to your inbox."),
  });

  const batchMutation = useMutation({
    mutationFn: (input: BatchMutationInput) => createTextCaptures({
      batchId: input.batchId,
      chunks: input.chunks,
      sourceType: emptyToNull(input.values.sourceType),
      sourceTitle: emptyToNull(input.values.sourceTitle),
      sourceUrl: emptyToNull(input.values.sourceUrl),
      ...(captureSessionId ? { captureSessionId } : {}),
    }),
    onSuccess: async (result) => {
      const where = captureSessionId ? "this Session" : "your inbox";
      if (result.createdCount === 0) {
        await finish("These cards were already saved.");
        return;
      }
      await finish(`Saved ${result.createdCount} card${result.createdCount === 1 ? "" : "s"} to ${where}.`);
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) reset();
  };

  const switchMode = (next: string) => {
    if (next !== "single" && next !== "split") return;
    const text = form.getValues("textContent");
    const page = form.getValues("splitSource");
    if (next === "split" && !page.trim() && text.trim()) form.setValue("splitSource", text);
    if (next === "single" && !text.trim() && page.trim()) form.setValue("textContent", page);
    form.setValue("mode", next);
    form.clearErrors();
    setSplitError(null);
  };

  const split = () => {
    const text = form.getValues("splitSource");
    if (!text.trim()) {
      setSplitError("Paste the page you want to split.");
      return;
    }
    if (text.length > MAX_SPLIT_INPUT_CHARS) {
      setSplitError(`Paste up to ${MAX_SPLIT_INPUT_CHARS.toLocaleString("en-US")} characters at a time.`);
      return;
    }
    const parts = splitTextIntoCaptures(text, splitMode);
    if (parts.length === 0) {
      setSplitError("No text was found to split.");
      return;
    }
    if (parts.length > MAX_SPLIT_CARDS) {
      setSplitError(`This would create ${parts.length} cards. Split up to ${MAX_SPLIT_CARDS} at a time — try Paragraph mode or a smaller section.`);
      return;
    }
    setCards(parts.map((textContent, position) => ({
      id: crypto.randomUUID(),
      position,
      textContent,
      included: true,
    })));
    setBatchId(crypto.randomUUID());
    setSplitSnapshot({ text, mode: splitMode });
    setSplitError(null);
  };

  const updateCard = (id: string, textContent: string) => {
    setCards(current => current.map(card => card.id === id ? { ...card, textContent } : card));
  };

  const toggleCard = (id: string) => {
    setCards(current => current.map(card => card.id === id ? { ...card, included: !card.included } : card));
  };

  const mergeUp = (index: number) => {
    if (index <= 0) return;
    const previous = cards[index - 1];
    const card = cards[index];
    if (!previous || !card) return;
    const textContent = `${previous.textContent} ${card.textContent}`.trim();
    if (textContent.length > MAX_CARD_CHARS) {
      setSplitError(`Merging these cards would make one card over ${MAX_CARD_CHARS.toLocaleString("en-US")} characters. Edit them down first.`);
      return;
    }
    setSplitError(null);
    setCards(current => current.flatMap((item, itemIndex) => {
      if (itemIndex === index) return [];
      if (itemIndex === index - 1) return [{ ...item, textContent, included: item.included || card.included }];
      return [item];
    }));
  };

  const submit = form.handleSubmit((values) => {
    if (values.mode === "single") {
      singleMutation.mutate(values);
      return;
    }
    if (cards.length === 0) {
      setSplitError("Split the page into cards before saving.");
      return;
    }
    if (includedCards.length === 0) {
      setSplitError("Keep at least one card before saving.");
      return;
    }
    const overLimit = includedCards.find(card => card.textContent.trim().length > MAX_CARD_CHARS);
    if (overLimit) {
      setSplitError("One card is over 10,000 characters. Merge less text or exclude that card.");
      return;
    }
    const totalCharacters = includedCards.reduce((total, card) => total + card.textContent.trim().length, 0);
    if (totalCharacters > MAX_SPLIT_INPUT_CHARS) {
      setSplitError(`Keep the selected cards under ${MAX_SPLIT_INPUT_CHARS.toLocaleString("en-US")} characters in total.`);
      return;
    }
    setSplitError(null);
    const currentBatchId = batchId ?? crypto.randomUUID();
    if (!batchId) setBatchId(currentBatchId);
    batchMutation.mutate({
      values,
      batchId: currentBatchId,
      chunks: includedCards.map(card => ({
        id: card.id,
        position: card.position,
        textContent: card.textContent.trim(),
      })),
    });
  }, errors => focusFirstError(form, errors));

  const mutation = mode === "single" ? singleMutation : batchMutation;
  const saving = mutation.isPending;

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild><Button variant="secondary" className="w-full sm:w-auto"><TextAlignLeft weight="bold" /> Add text</Button></SheetTrigger>
    <SheetContent className={mode === "split" ? "sm:w-[min(760px,calc(100%-2rem))]" : undefined}>
      <SheetHeader>
        <SheetTitle>{mode === "split" ? "Split a page into cards" : "Save a text"}</SheetTitle>
        <SheetDescription>{mode === "split" ? "Paste a page, split it by sentence or paragraph, then keep only the cards worth saving. Each card joins the same inbox and curation flow as a screenshot." : "Paste a headline, quote, or passage you can copy — no screenshot needed. It joins the same inbox and curation flow as screenshots."}</SheetDescription>
      </SheetHeader>
      <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <SheetBody className="grid content-start gap-5">
        <Tabs value={mode} onValueChange={switchMode} className="w-full">
          <TabsList className="flex w-full" aria-label="Text capture mode">
            <TabsTrigger type="button" value="single" className="flex-1">One card</TabsTrigger>
            <TabsTrigger type="button" value="split" className="flex-1">Split into cards</TabsTrigger>
          </TabsList>
        </Tabs>

        {mode === "single"
          ? <div className="space-y-2"><HelpLabel htmlFor="text-content" label="text" help="The exact words you found, in the original language. Up to 10,000 characters.">Text</HelpLabel><Textarea id="text-content" rows={6} placeholder="Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless…" {...form.register("textContent")} {...fieldA11y("text-content", form.formState.errors.textContent)} /><FieldError id="text-content" error={form.formState.errors.textContent} /></div>
          : <div className="grid gap-4">
            <div className="space-y-2">
              <HelpLabel htmlFor="split-source" label="page text" help="Paste one page, article, or chapter section. The text stays on this device until you save the cards.">Page text</HelpLabel>
              <Textarea id="split-source" rows={7} placeholder="Paste the page here. Paragraphs can be separated by blank lines…" {...form.register("splitSource")} {...fieldA11y("split-source", form.formState.errors.splitSource)} />
              <FieldError id="split-source" error={form.formState.errors.splitSource} />
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Tabs value={splitMode} onValueChange={(value) => setSplitMode(value as TextSplitMode)} className="w-full sm:w-auto">
                <TabsList className="flex w-full sm:inline-flex sm:w-auto" aria-label="Split granularity">
                  <TabsTrigger type="button" value="sentence" className="flex-1 sm:flex-none">By sentence</TabsTrigger>
                  <TabsTrigger type="button" value="paragraph" className="flex-1 sm:flex-none">By paragraph</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button type="button" variant="secondary" onClick={split}>{cards.length > 0 ? "Split again" : "Split text"}</Button>
            </div>
            {cards.length > 0 && <div className="grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold">{includedCount} of {cards.length} card{cards.length === 1 ? "" : "s"} selected</p>
                {isStale && <p className="text-xs text-muted-foreground">Page text changed. Split again to refresh the cards.</p>}
              </div>
              <div className="grid gap-3">
                {cards.map((card, index) => <div key={card.id} className={`rounded-xl border-2 border-ink p-3 transition-opacity ${card.included ? "bg-card" : "bg-muted/50 opacity-60"}`}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.1em]">
                      <input type="checkbox" checked={card.included} onChange={() => toggleCard(card.id)} className="size-4 accent-ink" aria-label={`Include card ${index + 1}`} />
                      Card {index + 1}
                    </label>
                    <div className="flex items-center gap-2">
                      {index > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => mergeUp(index)} aria-label={`Merge card ${index + 1} into card ${index}`}>Merge up</Button>}
                      <span className="font-mono text-[0.6875rem] text-muted-foreground">{card.textContent.length.toLocaleString("en-US")}</span>
                    </div>
                  </div>
                  <Textarea aria-label={`Card ${index + 1} text`} rows={3} className="min-h-20" value={card.textContent} onChange={(event) => updateCard(card.id, event.target.value)} />
                  {card.textContent.trim().length > MAX_CARD_CHARS && <p className="mt-1 text-sm font-semibold text-destructive">This card is over 10,000 characters. Exclude it or edit it down.</p>}
                </div>)}
              </div>
            </div>}
          </div>}

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2"><HelpLabel htmlFor="text-source-type" label="source type" help="What kind of source this is — article, book, conversation, and so on.">Source type</HelpLabel><Input id="text-source-type" placeholder="Article, book…" {...form.register("sourceType")} /></div>
          <div className="space-y-2"><HelpLabel htmlFor="text-source-title" label="source title" help="The title of the source, for example the article headline or book name.">Source title</HelpLabel><Input id="text-source-title" placeholder="Football news" {...form.register("sourceTitle")} /></div>
        </div>
        <div className="space-y-2"><HelpLabel htmlFor="text-source-url" label="source URL" help="Optional link back to the source. It applies to every card in a split.">Source URL</HelpLabel><Input id="text-source-url" type="url" placeholder="https://…" {...form.register("sourceUrl")} {...fieldA11y("text-source-url", form.formState.errors.sourceUrl)} /><FieldError id="text-source-url" error={form.formState.errors.sourceUrl} /></div>
        </SheetBody>
        <SheetFooter>
          {splitError && <Alert className="mb-3">{splitError}</Alert>}
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex justify-end gap-3">
            <SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : mode === "split" ? `Save ${includedCount} card${includedCount === 1 ? "" : "s"}` : "Save text"}</Button>
          </div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
