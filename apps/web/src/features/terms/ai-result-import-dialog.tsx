import { useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardPaste, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { cn } from "@/lib/utils";
import type { Encounter, Term } from "@/types/api";
import { AI_IMPORT_MAX_TRANSLATION, looksLikeAiVocabularyResult, parseAiVocabularyResult, unrecognizedPartOfSpeechWarning } from "./ai-result-parser";
import { partOfSpeechOptions } from "./part-of-speech";
import { importEncounters, searchTerms, type ImportEncountersItem } from "./term-api";

const MAX_CANONICAL = 200;
const MAX_SURFACE = 200;
const MAX_MEANING = 10_000;
const MAX_NOTE = 10_000;

type TermChoice = "auto" | "new" | string;

type Draft = {
  included: boolean;
  canonicalForm: string;
  surfaceForm: string;
  partOfSpeech: string;
  rawPartOfSpeech: string | null;
  meaningInContext: string;
  note: string;
  warnings: string[];
  termChoice: TermChoice;
};

function normalizeTermInput(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

function draftErrors(draft: Draft): string[] {
  const errors: string[] = [];
  const canonical = draft.canonicalForm.trim();
  if (!canonical) errors.push("Canonical form is missing.");
  else if (canonical.length > MAX_CANONICAL) errors.push(`Canonical form is longer than ${MAX_CANONICAL} characters.`);
  if (draft.surfaceForm.trim().length > MAX_SURFACE) errors.push(`Form shown is longer than ${MAX_SURFACE} characters.`);
  if (draft.meaningInContext.trim().length > MAX_MEANING) errors.push(`Meaning is longer than ${MAX_MEANING.toLocaleString("en-US")} characters.`);
  if (draft.note.trim().length > MAX_NOTE) errors.push(`Encounter note is longer than ${MAX_NOTE.toLocaleString("en-US")} characters.`);
  return errors;
}

function resolveSelectedTerm(draft: Draft, candidates: Term[]): Term | null {
  if (draft.termChoice === "new") return null;
  if (draft.termChoice !== "auto") return candidates.find((term) => term.id === draft.termChoice) ?? null;
  return candidates.find((term) => term.partOfSpeech === draft.partOfSpeech) ?? null;
}

function badgeClass(status: "new" | "existing" | "duplicate" | "invalid" | "excluded"): string {
  if (status === "invalid") return "border-destructive bg-destructive/10 text-destructive";
  if (status === "duplicate") return "border-ink bg-sticker-yellow/60 text-sticker-ink";
  if (status === "existing") return "border-ink bg-sticker-cyan/40 text-ink";
  if (status === "excluded") return "border-ink/30 bg-muted text-muted-foreground";
  return "border-ink bg-sticker-lime/60 text-sticker-ink";
}

export function AiResultImportDialog({
  captureId,
  frameId,
  threadItemId,
  encounters,
  currentTranslation,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  captureId: string;
  frameId?: string | null;
  /** Anchors imported encounters to one Thread paragraph. */
  threadItemId?: string | null;
  /** Encounters already on this capture, used to flag duplicates at the same anchor. */
  encounters: Encounter[];
  /** Saved translation at this anchor, used to warn before replacing it. */
  currentTranslation?: string | null;
  /** Optional custom trigger. Pass null when controlled from the parent. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const fieldPrefix = useId();
  const queryClient = useQueryClient();
  const [rawText, setRawText] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [translationDraft, setTranslationDraft] = useState<string | null>(null);
  const [translationIncluded, setTranslationIncluded] = useState(false);
  const [clipboardStatus, setClipboardStatus] = useState<string | null>(null);
  const rawTextRef = useRef("");

  const termMatches = useQueries({
    queries: drafts.map((draft) => {
      const normalized = normalizeTermInput(draft.canonicalForm);
      return {
        queryKey: ["terms", "ai-import-match", normalized],
        queryFn: ({ signal }) => searchTerms(draft.canonicalForm.trim(), signal),
        enabled: open && normalized.length > 0,
        staleTime: 60_000,
      };
    }),
  });

  const mutation = useMutation({
    mutationFn: (input: { items: ImportEncountersItem[]; translation?: string }) => importEncounters(captureId, {
      ...(frameId ? { captureMediaId: frameId } : {}),
      ...(threadItemId ? { threadItemId } : {}),
      ...(input.translation ? { translation: input.translation } : {}),
      items: input.items,
    }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
        queryClient.invalidateQueries({ queryKey: ["terms"] }),
      ]);
      if (result.createdEncounters > 0) {
        const linked = result.createdEncounters;
        const detail = [
          result.createdTerms > 0 ? `${result.createdTerms} new ${result.createdTerms === 1 ? "term" : "terms"}` : null,
          result.skipped > 0 ? `${result.skipped} skipped` : null,
        ].filter(Boolean);
        toast.success(`Imported ${linked} ${linked === 1 ? "encounter" : "encounters"}${detail.length ? ` (${detail.join(", ")})` : ""}${result.translationSaved ? " and saved translation" : ""}.`);
      } else if (result.translationSaved) {
        toast.success(result.skipped > 0 ? `Saved translation — ${result.skipped} already linked here.` : "Saved translation.");
      } else {
        toast.success(result.skipped > 0 ? `No new encounters — ${result.skipped} already linked here.` : "Nothing was imported.");
      }
      handleOpenChange(false);
    },
  });

  function reset() {
    rawTextRef.current = "";
    setRawText("");
    setIssues([]);
    setDrafts([]);
    setTranslationDraft(null);
    setTranslationIncluded(false);
    setClipboardStatus(null);
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  const applyParsedText = useCallback((value: string) => {
    rawTextRef.current = value;
    setRawText(value);
    const result = parseAiVocabularyResult(value);
    setIssues(result.issues);
    setTranslationDraft(result.translation);
    setTranslationIncluded(result.translation !== null);
    setDrafts(result.items.map((item) => ({
      included: item.errors.length === 0,
      canonicalForm: item.canonicalForm,
      surfaceForm: item.surfaceForm ?? "",
      partOfSpeech: item.partOfSpeech,
      rawPartOfSpeech: item.rawPartOfSpeech,
      meaningInContext: item.meaningInContext ?? "",
      note: item.note ?? "",
      warnings: item.warnings,
      termChoice: "auto",
    })));
  }, []);

  function handleTextChange(value: string) {
    setClipboardStatus(null);
    applyParsedText(value);
  }

  // Offer the copied AI answer as soon as the dialog opens, but only when the
  // clipboard really looks like one. Plain text, denied permissions, or a
  // browser without the Clipboard API all fall back to manual paste.
  useEffect(() => {
    if (!open) return;
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.readText !== "function") return;
    let cancelled = false;
    void clipboard.readText().then((text) => {
      if (cancelled || rawTextRef.current.trim().length > 0) return;
      if (!text.trim()) return;
      if (!looksLikeAiVocabularyResult(text)) {
        setClipboardStatus("Clipboard text isn't a formatted AI answer — paste it manually.");
        return;
      }
      applyParsedText(text);
      setClipboardStatus("AI answer pasted from your clipboard.");
    }).catch(() => {
      // Clipboard access can be denied or unavailable; manual paste still works.
    });
    return () => {
      cancelled = true;
    };
  }, [open, applyParsedText]);

  function updateDraft(index: number, patch: Partial<Draft>) {
    setDrafts((current) => current.map((draft, draftIndex) => draftIndex === index ? { ...draft, ...patch } : draft));
  }

  const anchorFrameId = frameId ?? null;
  const anchorThreadItemId = threadItemId ?? null;
  const seenBatch = new Set<string>();
  const evaluated = drafts.map((draft, index) => {
    const normalized = normalizeTermInput(draft.canonicalForm);
    const allCandidates = termMatches[index]?.data?.terms ?? [];
    const candidates = allCandidates.filter((term) => term.normalizedForm === normalized);
    const selectedTerm = resolveSelectedTerm(draft, candidates);
    const errors = draftErrors(draft);
    const duplicateExisting = selectedTerm !== null && encounters.some((encounter) =>
      encounter.termId === selectedTerm.id
      && (encounter.captureMediaId ?? null) === anchorFrameId
      && (encounter.threadItemId ?? null) === anchorThreadItemId,
    );
    const batchKey = selectedTerm ? `term:${selectedTerm.id}` : `new:${normalized}|${draft.partOfSpeech}`;
    const wouldImport = draft.included && errors.length === 0 && !duplicateExisting;
    const duplicateInBatch = wouldImport && seenBatch.has(batchKey);
    if (wouldImport && !duplicateInBatch) seenBatch.add(batchKey);
    const duplicate = duplicateExisting || duplicateInBatch;
    const searching = termMatches[index]?.isFetching === true;
    return { draft, candidates, selectedTerm, errors, duplicate, duplicateExisting, duplicateInBatch, searching };
  });

  const actionable = evaluated.filter(({ draft, errors, duplicate }) => draft.included && errors.length === 0 && !duplicate);
  const existingTranslation = currentTranslation?.trim() || null;
  const translationError = translationDraft !== null && translationDraft.trim().length > AI_IMPORT_MAX_TRANSLATION
    ? `Translation is longer than ${AI_IMPORT_MAX_TRANSLATION.toLocaleString("en-US")} characters.`
    : null;
  const includedTranslation = translationDraft !== null && translationIncluded && translationError === null
    ? translationDraft.trim()
    : "";
  const translationWillSave = includedTranslation.length > 0;
  const anchorLabel = threadItemId ? "paragraph" : "capture";

  const submit = () => {
    if ((actionable.length === 0 && !translationWillSave) || mutation.isPending) return;
    const items: ImportEncountersItem[] = actionable.map(({ draft, selectedTerm }) => ({
      ...(selectedTerm ? { termId: selectedTerm.id } : {}),
      canonicalForm: draft.canonicalForm.trim(),
      partOfSpeech: draft.partOfSpeech || null,
      surfaceForm: draft.surfaceForm.trim() || null,
      meaningInContext: draft.meaningInContext.trim() || null,
      recognition: "unknown",
      note: draft.note.trim() || null,
    }));
    mutation.mutate({
      items,
      ...(translationWillSave ? { translation: includedTranslation } : {}),
    });
  };

  const description = threadItemId
    ? "Paste an AI answer to add several terms and save the section 1 translation for this paragraph at once."
    : "Paste an AI answer to add several terms and save the section 1 translation for this capture at once.";
  const actionLabel = actionable.length > 0
    ? `Import ${actionable.length} ${actionable.length === 1 ? "term" : "terms"}${translationWillSave ? " & translation" : ""}`
    : translationDraft !== null
      ? "Save translation"
      : `Import ${actionable.length} terms`;
  const submitLabel = mutation.isPending
    ? actionable.length > 0 ? "Importing…" : "Saving…"
    : actionLabel;
  const summary = drafts.length > 0
    ? `${actionable.length} of ${drafts.length} ready · recognition stays Unknown${translationWillSave ? " · translation included" : ""}`
    : translationDraft !== null
      ? translationWillSave ? "Translation ready to save." : "Check the translation box to save it."
      : "Paste an answer to preview items.";

  return <Sheet open={open} onOpenChange={handleOpenChange}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button type="button" variant="secondary"><ClipboardPaste strokeWidth={2.25} /> Paste AI result</Button>}</SheetTrigger>}
    <SheetContent data-capture-shortcut-layer="ai-import" className="sm:w-[min(780px,calc(100%-2rem))]">
      <SheetHeader>
        <SheetTitle>Paste AI result</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>
      <SheetBody className="space-y-5">
        <div className="space-y-2">
          <label htmlFor={`${fieldPrefix}-paste`} className="block font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">AI answer</label>
          <Textarea
            id={`${fieldPrefix}-paste`}
            rows={9}
            value={rawText}
            placeholder="Paste the copied AI answer here…"
            onChange={(event) => handleTextChange(event.target.value)}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">Copy the whole answer — section 1 fills the translation and the <strong>## 2.</strong> vocabulary items become terms. Code fences are optional.</p>
          {clipboardStatus && <p role="status" className="text-xs font-semibold leading-relaxed text-muted-foreground">{clipboardStatus}</p>}
        </div>

        {issues.length > 0 && <Alert>{issues.join(" ")}</Alert>}

        {translationDraft !== null && <section aria-label="Translation preview" className="rounded-2xl border-2 border-ink bg-sticker-sky/15 p-4 shadow-hard-sm">
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={translationIncluded}
              disabled={mutation.isPending}
              onChange={(event) => setTranslationIncluded(event.target.checked)}
              className="mt-1 size-4 shrink-0 accent-ink"
              aria-label={`Save section 1 as ${anchorLabel} translation`}
            />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[0.625rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Section 1 · Translation</p>
                  <h3 className="text-lg font-black tracking-[-0.02em]">{threadItemId ? "Paragraph translation" : "Capture translation"}</h3>
                </div>
                <span className={cn("shrink-0 rounded-full border-2 px-2 py-0.5 font-mono text-[0.625rem] font-bold uppercase tracking-[0.08em]", translationError ? "border-destructive bg-destructive/10 text-destructive" : translationIncluded ? "border-ink bg-sticker-lime/60 text-sticker-ink" : "border-ink/30 bg-muted text-muted-foreground")}>
                  {translationError ? "Needs fixing" : translationIncluded ? "Will save" : "Excluded"}
                </span>
              </div>
              {existingTranslation && translationIncluded && <p className="text-xs leading-relaxed text-muted-foreground">This replaces the translation already saved on this {anchorLabel}.</p>}
              <div className="space-y-2">
                <label htmlFor={`${fieldPrefix}-translation`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Translation Markdown</label>
                <MarkdownTextarea
                  id={`${fieldPrefix}-translation`}
                  rows={7}
                  initialMode="preview"
                  disabled={mutation.isPending}
                  value={translationDraft}
                  previewValue={translationDraft}
                  previewFallback="No translation yet."
                  onChange={(event) => setTranslationDraft(event.target.value)}
                />
              </div>
              {translationError && <p className="text-xs font-semibold text-destructive">{translationError}</p>}
            </div>
          </div>
        </section>}

        {drafts.length > 0 && <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Preview · {drafts.length} {drafts.length === 1 ? "item" : "items"}</p>
            <p className="text-xs text-muted-foreground">{actionable.length} ready to import</p>
          </div>
          <div className="grid gap-4">
            {evaluated.map(({ draft, candidates, selectedTerm, errors, duplicate, duplicateExisting, duplicateInBatch, searching }, index) => {
              const canonical = draft.canonicalForm.trim();
              const rawPosWarning = unrecognizedPartOfSpeechWarning(draft.rawPartOfSpeech);
              const posWarning = draft.rawPartOfSpeech && !draft.partOfSpeech ? rawPosWarning : null;
              const parserWarnings = draft.warnings.filter((warning) => warning !== rawPosWarning);
              const status = errors.length > 0 || !canonical
                ? "invalid"
                : duplicate
                  ? "duplicate"
                  : !draft.included
                    ? "excluded"
                    : selectedTerm
                      ? "existing"
                      : "new";
              const excluded = status === "invalid" || status === "duplicate";
              const statusLabel = status === "invalid" ? "Needs fixing" : status === "duplicate" ? (duplicateInBatch ? "Duplicate in paste" : "Already linked") : status === "excluded" ? "Excluded" : status === "existing" ? "Existing term" : "New term";
              const idPrefix = `${fieldPrefix}-item-${index}`;
              return <article key={index} className={cn("rounded-2xl border-2 border-ink bg-card p-4 shadow-hard-sm", status === "excluded" && "opacity-75")}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={draft.included && !excluded}
                    disabled={excluded || mutation.isPending}
                    onChange={(event) => updateDraft(index, { included: event.target.checked })}
                    className="mt-1 size-4 shrink-0 accent-ink"
                    aria-label={`Include ${canonical || `item ${index + 1}`}`}
                  />
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[0.625rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Item {index + 1}</p>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words text-lg font-black tracking-[-0.02em]">{canonical || "Untitled item"}</h3>
                          {canonical && <PronounceButton text={canonical} />}
                        </div>
                      </div>
                      <span className={cn("shrink-0 rounded-full border-2 px-2 py-0.5 font-mono text-[0.625rem] font-bold uppercase tracking-[0.08em]", badgeClass(status))}>{statusLabel}</span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label htmlFor={`${idPrefix}-canonical`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Canonical term</label>
                        <Input
                          id={`${idPrefix}-canonical`}
                          value={draft.canonicalForm}
                          disabled={mutation.isPending}
                          onChange={(event) => updateDraft(index, { canonicalForm: event.target.value, termChoice: "auto" })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor={`${idPrefix}-surface`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Form shown</label>
                        <Input
                          id={`${idPrefix}-surface`}
                          value={draft.surfaceForm}
                          disabled={mutation.isPending}
                          onChange={(event) => updateDraft(index, { surfaceForm: event.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor={`${idPrefix}-pos`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Part of speech</label>
                        <Select
                          value={draft.partOfSpeech || "unspecified"}
                          onValueChange={(value) => updateDraft(index, { partOfSpeech: value === "unspecified" ? "" : value, termChoice: "auto" })}
                          disabled={mutation.isPending}
                        >
                          <SelectTrigger id={`${idPrefix}-pos`}><SelectValue placeholder="Not specified" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unspecified">Not specified</SelectItem>
                            {partOfSpeechOptions.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        {draft.rawPartOfSpeech && <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">AI label: {draft.rawPartOfSpeech}</p>}
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor={`${idPrefix}-match`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Term match</label>
                        <Select
                          value={selectedTerm ? selectedTerm.id : "__new__"}
                          onValueChange={(value) => updateDraft(index, { termChoice: value === "__new__" ? "new" : value })}
                          disabled={mutation.isPending}
                        >
                          <SelectTrigger id={`${idPrefix}-match`} aria-label={`Term match for ${canonical || `item ${index + 1}`}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {candidates.map((term) => <SelectItem key={term.id} value={term.id}>{term.canonicalForm} · {term.partOfSpeech || "unspecified"}</SelectItem>)}
                            <SelectItem value="__new__">Create new term{draft.partOfSpeech ? ` · ${draft.partOfSpeech}` : ""}</SelectItem>
                          </SelectContent>
                        </Select>
                        {searching && <p className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground"><LoaderCircle className="size-3 animate-spin" /> Checking your vocabulary…</p>}
                        {!searching && candidates.length > 0 && !selectedTerm && <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">This spelling already exists with another part of speech. Pick it above to reuse it, or keep creating a new term.</p>}
                      </div>
                    </div>

                    {parserWarnings.map((warning) => <p key={warning} className="text-xs leading-relaxed text-muted-foreground">{warning}</p>)}
                    {posWarning && <p className="text-xs leading-relaxed text-muted-foreground">{posWarning}</p>}
                    {errors.map((error) => <p key={error} className="text-xs font-semibold text-destructive">{error}</p>)}
                    {duplicateExisting && <p className="text-xs leading-relaxed text-muted-foreground">This term is already linked at this {threadItemId ? "paragraph" : "moment"}. It will be skipped.</p>}
                    {duplicateInBatch && <p className="text-xs leading-relaxed text-muted-foreground">This repeats a term earlier in this paste and will be skipped.</p>}

                    <details className="rounded-xl border-2 border-ink/20 bg-muted/25 p-3">
                      <summary className="cursor-pointer font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Meaning &amp; note{draft.note.trim() ? " · note added" : ""}</summary>
                      <div className="mt-3 space-y-4">
                        <div className="space-y-2">
                          <label htmlFor={`${idPrefix}-meaning`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Meaning in this context</label>
                          <MarkdownTextarea
                            id={`${idPrefix}-meaning`}
                            rows={8}
                            initialMode="preview"
                            disabled={mutation.isPending}
                            value={draft.meaningInContext}
                            previewValue={draft.meaningInContext}
                            previewFallback="No meaning yet."
                            onChange={(event) => updateDraft(index, { meaningInContext: event.target.value })}
                          />
                        </div>
                        <div className="space-y-2">
                          <label htmlFor={`${idPrefix}-note`} className="block font-mono text-[0.625rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Encounter note</label>
                          <MarkdownTextarea
                            id={`${idPrefix}-note`}
                            rows={3}
                            initialMode="preview"
                            disabled={mutation.isPending}
                            value={draft.note}
                            previewValue={draft.note}
                            previewFallback="No note yet."
                            onChange={(event) => updateDraft(index, { note: event.target.value })}
                          />
                        </div>
                      </div>
                    </details>
                  </div>
                </div>
              </article>;
            })}
          </div>
        </>}
      </SheetBody>
      <SheetFooter>
        {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{summary}</p>
          <div className="flex flex-wrap justify-end gap-3">
            <SheetClose asChild><Button type="button" variant="ghost" disabled={mutation.isPending}>Cancel</Button></SheetClose>
            <Button type="button" disabled={(actionable.length === 0 && !translationWillSave) || mutation.isPending} onClick={submit}>
              {submitLabel}
            </Button>
          </div>
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
