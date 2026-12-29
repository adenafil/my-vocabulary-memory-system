import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Check, Search, Plus, LoaderCircle, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { FieldError, fieldA11y, focusFirstError } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { isImeComposing, isImeConfirmingEnter } from "@/lib/ime";
import { emptyToNull } from "@/lib/utils";
import type { Recognition, Term } from "@/types/api";
import { createEncounter, createTerm, searchTerms } from "./term-api";

const schema = z.object({
  canonicalForm: z.string().trim().min(1, "Enter a canonical term.").max(200),
  partOfSpeech: z.string().max(100),
  surfaceForm: z.string().max(200),
  meaningInContext: z.string().max(10_000),
  recognition: z.enum(["unknown", "familiar", "uncertain", "known"]),
  note: z.string().max(10_000),
});
export const partOfSpeechOptions = ["noun", "pronoun", "verb", "adjective", "adverb", "preposition", "conjunction", "interjection", "determiner", "phrasal verb"] as const;
type Values = z.infer<typeof schema>;
const minimumSearchLength = 2;

export function TermDialog({ captureId, frameId, threadItemId, trigger, open: controlledOpen, onOpenChange }: {
  captureId: string;
  frameId?: string | null;
  /** Anchors the new encounter to one Thread paragraph. */
  threadItemId?: string | null;
  /** Optional custom trigger, e.g. the capture action rail tile. Pass null when controlled. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const [selectedTerm, setSelectedTerm] = useState<Term | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const resultsId = useId();
  const canonicalFieldRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { canonicalForm: "", partOfSpeech: "", surfaceForm: "", meaningInContext: "", recognition: "unknown", note: "" } });
  const canonicalForm = form.watch("canonicalForm");

  const trimmedQuery = canonicalForm.trim();
  const canSearch = trimmedQuery.length >= minimumSearchLength;

  useEffect(() => { const timer = window.setTimeout(() => setDebouncedQuery(trimmedQuery), 250); return () => window.clearTimeout(timer); }, [trimmedQuery]);
  useEffect(() => { setActiveResultIndex(-1); }, [trimmedQuery]);
  const results = useQuery({ queryKey: ["terms", debouncedQuery], queryFn: ({ signal }) => searchTerms(debouncedQuery, signal), enabled: open && searchOpen && debouncedQuery.length >= minimumSearchLength && !selectedTerm, staleTime: 60_000 });
  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const term = selectedTerm && selectedTerm.partOfSpeech === values.partOfSpeech
        ? selectedTerm
        : (await createTerm({ canonicalForm: values.canonicalForm, partOfSpeech: emptyToNull(values.partOfSpeech) })).term;
      return createEncounter(captureId, { termId: term.id, captureMediaId: frameId ?? null, threadItemId: threadItemId ?? null, surfaceForm: emptyToNull(values.surfaceForm), meaningInContext: emptyToNull(values.meaningInContext), recognition: values.recognition as Recognition, note: emptyToNull(values.note) });
    },
    onSuccess: async () => {
      const cached = queryClient.getQueryData<{ capture: { status: string } }>(["capture", captureId]);
      const wasInbox = cached?.capture.status === "inbox";
      await queryClient.invalidateQueries({ queryKey: ["capture", captureId] });
      await queryClient.invalidateQueries({ queryKey: ["captures"] });
      await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      const target = threadItemId ? "this paragraph" : "this moment";
      toast.success(wasInbox ? `Term linked to ${target}. Moved to in progress.` : `Term linked to ${target}.`);
      setOpen(false); setSelectedTerm(null); setSearchOpen(false); form.reset();
    },
  });

  const choose = (term: Term) => {
    setSelectedTerm(term);
    setSearchOpen(false);
    form.setValue("canonicalForm", term.canonicalForm, { shouldValidate: true });
    form.setValue("partOfSpeech", term.partOfSpeech);
    form.setValue("surfaceForm", term.canonicalForm, { shouldValidate: true });
  };
  const changeTerm = () => {
    setSelectedTerm(null);
    setSearchOpen(true);
    window.requestAnimationFrame(() => document.getElementById("canonicalForm")?.focus());
  };
  const closeSearchOnFocusOutside = (event: FocusEvent<HTMLDivElement>) => {
    // Close on focus rather than blur: unmounting the results between two fields lets
    // Radix's focus scope steal focus from the next field on mobile.
    if (!canonicalFieldRef.current?.contains(event.target)) setSearchOpen(false);
  };
  const onPartOfSpeechChange = (value: string) => {
    form.setValue("partOfSpeech", value === "unspecified" ? "" : value);
    if (selectedTerm && selectedTerm.partOfSpeech !== (value === "unspecified" ? "" : value)) {
      setSelectedTerm(null);
      setSearchOpen(false);
    }
  };
  const handleOpenChange = (next: boolean) => { setOpen(next); if (!next) { setSelectedTerm(null); setSearchOpen(false); form.reset(); } };
  const visibleResults = debouncedQuery === trimmedQuery ? (results.data?.terms ?? []) : [];
  const isWaitingForResults = canSearch && (debouncedQuery !== trimmedQuery || results.isPending || results.isFetching);
  const showSearchPanel = searchOpen && canSearch && !selectedTerm;
  const chooseActiveResult = () => {
    const term = visibleResults[activeResultIndex];
    if (term) choose(term);
  };
  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "Escape") { setSearchOpen(false); return; }
    if (!showSearchPanel || visibleResults.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveResultIndex(current => current >= visibleResults.length - 1 ? 0 : current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResultIndex(current => current <= 0 ? visibleResults.length - 1 : current - 1);
    } else if (event.key === "Enter" && activeResultIndex >= 0) {
      if (isImeConfirmingEnter(event)) return;
      event.preventDefault();
      chooseActiveResult();
    }
  };

  return <Sheet open={open} onOpenChange={handleOpenChange}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button><Plus strokeWidth={2.25} /> Add term</Button>}</SheetTrigger>}
    <SheetContent data-capture-shortcut-layer="add-term" className="sm:w-[min(720px,calc(100%-2rem))]" onFocus={closeSearchOnFocusOutside}>
      <SheetHeader><SheetTitle>Link a term</SheetTitle><SheetDescription>{threadItemId ? "Choose an existing canonical term, or create one before recording how it appeared in this paragraph." : "Choose an existing canonical term, or create one before recording how it appeared here."}</SheetDescription></SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(values => mutation.mutate(values), errors => focusFirstError(form, errors))}>
        <SheetBody className="grid grid-cols-1 content-start gap-5 sm:grid-cols-2 [&>*]:min-w-0">
        <div ref={canonicalFieldRef} className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="canonicalForm" label="canonical term" help="The base form you want to remember — for example shell out for shelled out. Search your archive first, or create a new term.">Canonical term</HelpLabel>
          {selectedTerm ? <div className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border-2 border-ink bg-sticker-yellow/25 px-3 py-2" data-testid="selected-canonical-term"><span className="grid size-8 shrink-0 place-items-center rounded-lg border-2 border-sticker-ink bg-sticker-lime text-sticker-ink shadow-hard-sm"><Check strokeWidth={2.25} /></span><div className="min-w-0 flex-1"><strong className="break-words line-clamp-2">{selectedTerm.canonicalForm}</strong><span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{selectedTerm.partOfSpeech || "Unspecified"} · Existing term</span></div><Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={changeTerm}>Change</Button></div> : <>
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input id="canonicalForm" role="combobox" aria-autocomplete="list" aria-expanded={showSearchPanel} aria-controls={showSearchPanel ? resultsId : undefined} aria-activedescendant={activeResultIndex >= 0 ? `${resultsId}-${activeResultIndex}` : undefined} className="pl-10 pr-10" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Search or enter a canonical term…" {...form.register("canonicalForm", { onChange: () => { setSelectedTerm(null); setSearchOpen(true); } })} {...fieldA11y("canonicalForm", form.formState.errors.canonicalForm)} onFocus={() => setSearchOpen(true)} onKeyDown={onSearchKeyDown} />{trimmedQuery && <button type="button" className="absolute right-1 top-1 grid size-9 place-items-center text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" aria-label="Clear canonical term" onClick={() => { form.setValue("canonicalForm", "", { shouldValidate: true }); setSearchOpen(true); document.getElementById("canonicalForm")?.focus(); }}><X strokeWidth={2.25} /></button>}</div>
            {!canSearch && <p className="text-xs leading-relaxed text-muted-foreground">Type at least 2 characters to search your vocabulary.</p>}
            {showSearchPanel && <div className="overflow-hidden border-2 border-ink bg-popover shadow-hard-sm">
              <div id={resultsId} role="listbox" aria-label="Canonical term matches" className="max-h-64 overflow-y-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden" aria-live="polite">
                {isWaitingForResults ? <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground"><LoaderCircle className="animate-spin" /> Searching your vocabulary…</div>
                  : results.isError ? <div className="px-3 py-4 text-sm text-destructive">Couldn’t search your vocabulary. You can still create this as a new term.</div>
                  : visibleResults.length > 0 ? visibleResults.map((term, index) => <button id={`${resultsId}-${index}`} key={term.id} type="button" role="option" aria-selected={index === activeResultIndex} className="flex w-full items-center justify-between gap-4 border-b-2 border-border px-3 py-3 text-left last:border-b-0 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none aria-selected:bg-secondary" onMouseEnter={() => setActiveResultIndex(index)} onClick={() => choose(term)}><strong className="truncate">{term.canonicalForm}</strong><span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{term.partOfSpeech || "Unspecified"}</span></button>)
                  : <div className="px-3 py-4"><p className="text-sm font-bold">No matching canonical term</p><p className="mt-1 text-xs text-muted-foreground">Check the spelling, or create this as a new term.</p></div>}
              </div>
              {!isWaitingForResults && <button type="button" className="flex w-full items-center justify-between gap-3 border-t-2 border-ink bg-background px-3 py-3 text-left text-sm font-bold hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring/40" onClick={() => setSearchOpen(false)}><span className="min-w-0 truncate">Create “{trimmedQuery}” as a new term</span><ArrowRight className="shrink-0" strokeWidth={2.25} /></button>}
            </div>}
          </>}
          <FieldError id="canonicalForm" error={form.formState.errors.canonicalForm} />
        </div>
        <div className="space-y-2"><HelpLabel htmlFor="surfaceForm" label="form shown" help="Prefilled with the canonical form when you choose an existing term. Change it if this capture shows a different form — for example shelled out.">Form shown</HelpLabel><Input id="surfaceForm" placeholder="shelled out" {...form.register("surfaceForm")} /></div>
        <div className="space-y-2"><HelpLabel htmlFor="partOfSpeech" label="part of speech" help="Pick the grammar role of the canonical term. Changing it after picking an existing term creates a separate entry instead.">Part of speech</HelpLabel><Select value={form.watch("partOfSpeech") || "unspecified"} onValueChange={onPartOfSpeechChange}><SelectTrigger id="partOfSpeech"><SelectValue placeholder="Not specified" /></SelectTrigger><SelectContent><SelectItem value="unspecified">Not specified</SelectItem>{partOfSpeechOptions.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="meaningInContext" label="meaning in this context" help="What the term means right here, in this specific moment — not its general dictionary meaning. Markdown is supported: **bold**, *italic*, lists, and links. Line breaks are kept.">Meaning in this context</HelpLabel><MarkdownTextarea id="meaningInContext" previewValue={form.watch("meaningInContext")} {...form.register("meaningInContext")} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="term-recognition" label="recognition" help="How well you knew the term before looking it up. Unknown means you did not know it yet.">Recognition</HelpLabel><Select value={form.watch("recognition")} onValueChange={value => form.setValue("recognition", value as Values["recognition"])}><SelectTrigger id="term-recognition"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unknown">Unknown</SelectItem><SelectItem value="familiar">Familiar</SelectItem><SelectItem value="uncertain">Uncertain</SelectItem><SelectItem value="known">Known</SelectItem></SelectContent></Select></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="termNote" label="encounter note" help="Anything worth remembering about this single encounter — tone, surprise, or confusion. Not the meaning itself. Markdown is supported, and line breaks are kept.">Encounter note</HelpLabel><MarkdownTextarea id="termNote" rows={4} previewValue={form.watch("note")} {...form.register("note")} /></div>
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex flex-wrap justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Linking…" : selectedTerm ? "Link existing term" : "Create and link term"}</Button></div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
