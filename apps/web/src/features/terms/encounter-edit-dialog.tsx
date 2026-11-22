import { zodResolver } from "@hookform/resolvers/zod";
import { Check, MagnifyingGlass, PencilSimple, SpinnerGap } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { HelpLabel } from "@/components/ui/field-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { emptyToNull } from "@/lib/utils";
import type { Encounter, Recognition, Term } from "@/types/api";
import { searchTerms, updateEncounter } from "./term-api";

const schema = z.object({
  surfaceForm: z.string().max(200),
  meaningInContext: z.string().max(10_000),
  recognition: z.enum(["unknown", "familiar", "uncertain", "known"]),
  note: z.string().max(10_000),
});
type Values = z.infer<typeof schema>;

const minimumSearchLength = 2;

export function EncounterEditDialog({ captureId, encounter }: { captureId: string; encounter: Encounter }) {
  const [open, setOpen] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<Term>(encounter.term);
  const [termQuery, setTermQuery] = useState(encounter.term.canonicalForm);
  const [searchOpen, setSearchOpen] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState(encounter.term.canonicalForm);
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      surfaceForm: encounter.surfaceForm ?? "",
      meaningInContext: encounter.meaningInContext ?? "",
      recognition: encounter.recognition ?? "unknown",
      note: encounter.note ?? "",
    },
  });

  const trimmedQuery = termQuery.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(termQuery), 250);
    return () => window.clearTimeout(timer);
  }, [termQuery]);
  const results = useQuery({
    queryKey: ["terms", debouncedQuery],
    queryFn: ({ signal }) => searchTerms(debouncedQuery, signal),
    enabled: open && searchOpen && debouncedQuery.trim().length >= minimumSearchLength,
    staleTime: 60_000,
  });
  const visibleResults = debouncedQuery === termQuery ? (results.data?.terms ?? []) : [];
  const isWaitingForResults = trimmedQuery.length >= minimumSearchLength && (debouncedQuery !== termQuery || results.isPending || results.isFetching);

  const termChanged = selectedTerm.id !== encounter.termId;
  const mutation = useMutation({
    mutationFn: (values: Values) => updateEncounter(encounter.id, {
      ...(termChanged ? { termId: selectedTerm.id } : {}),
      surfaceForm: emptyToNull(values.surfaceForm),
      meaningInContext: emptyToNull(values.meaningInContext),
      recognition: values.recognition as Recognition,
      note: emptyToNull(values.note),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["term-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["term-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["terms"] }),
        queryClient.invalidateQueries({ queryKey: ["term-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-overview"] }),
      ]);
      toast.success(termChanged ? `Encounter moved to “${selectedTerm.canonicalForm}”.` : "Encounter updated.");
      setOpen(false);
    },
  });

  const choose = (term: Term) => {
    setSelectedTerm(term);
    setTermQuery(term.canonicalForm);
    setSearchOpen(false);
  };

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      form.reset({ surfaceForm: encounter.surfaceForm ?? "", meaningInContext: encounter.meaningInContext ?? "", recognition: encounter.recognition ?? "unknown", note: encounter.note ?? "" });
      setSelectedTerm(encounter.term);
      setTermQuery(encounter.term.canonicalForm);
      setDebouncedQuery(encounter.term.canonicalForm);
      setSearchOpen(false);
    }
  };

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild><Button variant="ghost" size="icon" aria-label={`Edit ${encounter.term.canonicalForm}`}><PencilSimple /></Button></SheetTrigger>
    <SheetContent className="sm:w-[min(720px,calc(100%-2rem))]">
      <SheetHeader><SheetTitle>Edit encounter</SheetTitle><SheetDescription>Update how this moment is recorded. Changing the term moves only this encounter — the canonical term itself stays unchanged.</SheetDescription></SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(values => mutation.mutate(values))}>
        <SheetBody data-testid="encounter-edit-scroll" className="py-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="space-y-2 sm:col-span-2">
              <HelpLabel htmlFor={`term-${encounter.id}`} label="term" help="The canonical term this moment belongs to. Pick another term to fix a wrong link — only this encounter moves.">Term</HelpLabel>
              {!searchOpen
                ? <div className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border-2 border-ink bg-sticker-yellow/25 px-3 py-2" data-testid="selected-encounter-term">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border-2 border-sticker-ink bg-sticker-lime text-sticker-ink shadow-hard-sm"><Check weight="bold" /></span>
                  <div className="min-w-0 flex-1"><strong className="break-words line-clamp-2">{selectedTerm.canonicalForm}</strong><span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{selectedTerm.partOfSpeech || "Unspecified"}</span></div>
                  <Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={() => { setTermQuery(selectedTerm.canonicalForm); setSearchOpen(true); }}>Change</Button>
                </div>
                : <>
                  <div className="relative"><MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><Input id={`term-${encounter.id}`} className="pl-10" autoComplete="off" placeholder="Search terms…" autoCapitalize="none" spellCheck={false} value={termQuery} onChange={event => setTermQuery(event.target.value)} onFocus={() => setSearchOpen(true)} /></div>
                  {trimmedQuery.length >= minimumSearchLength
                    ? <div className="overflow-hidden border-2 border-ink bg-popover shadow-hard-sm">
                      <div role="listbox" aria-label="Term matches" className="max-h-56 overflow-y-auto" aria-live="polite">
                        {isWaitingForResults ? <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground"><SpinnerGap className="animate-spin" /> Searching your vocabulary…</div>
                          : results.isError ? <div className="px-3 py-4 text-sm text-destructive">Couldn’t search your vocabulary.</div>
                          : visibleResults.length > 0 ? visibleResults.map(term => <button key={term.id} type="button" role="option" aria-selected={term.id === selectedTerm.id} className="flex w-full items-center justify-between gap-4 border-b-2 border-border px-3 py-3 text-left last:border-b-0 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none aria-selected:bg-secondary" onClick={() => choose(term)}><strong className="truncate">{term.canonicalForm}</strong><span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{term.partOfSpeech || "Unspecified"}</span></button>)
                          : <div className="px-3 py-4"><p className="text-sm font-bold">No matching term</p><p className="mt-1 text-xs text-muted-foreground">Pick an existing term, or create it from the capture first.</p></div>}
                      </div>
                      <button type="button" className="w-full border-t-2 border-ink bg-background px-3 py-3 text-left text-sm font-bold hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring/40" onClick={() => setSearchOpen(false)}>Keep “{selectedTerm.canonicalForm}”</button>
                    </div>
                    : <p className="text-xs leading-relaxed text-muted-foreground">Type at least 2 characters to search your vocabulary.</p>}
                </>}
            </div>
            <div className="space-y-2"><HelpLabel htmlFor={`surface-${encounter.id}`} label="form shown" help="The exact form as it appeared in this capture — for example shelled out.">Form shown</HelpLabel><Input id={`surface-${encounter.id}`} placeholder="shelled out" {...form.register("surfaceForm")} /></div>
            <div className="space-y-2"><HelpLabel htmlFor={`recognition-${encounter.id}`} label="recognition" help="How well you knew the term before looking it up. Unknown means you did not know it yet.">Recognition</HelpLabel><Select value={form.watch("recognition")} onValueChange={value => form.setValue("recognition", value as Values["recognition"])}><SelectTrigger id={`recognition-${encounter.id}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unknown">Unknown</SelectItem><SelectItem value="familiar">Familiar</SelectItem><SelectItem value="uncertain">Uncertain</SelectItem><SelectItem value="known">Known</SelectItem></SelectContent></Select></div>
            <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`meaning-${encounter.id}`} label="meaning in this context" help="What the term means right here, in this specific moment — not its general dictionary meaning. Markdown is supported: **bold**, *italic*, lists, and links. Line breaks are kept.">Meaning in this context</HelpLabel><MarkdownTextarea id={`meaning-${encounter.id}`} previewValue={form.watch("meaningInContext")} {...form.register("meaningInContext")} /></div>
            <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`note-${encounter.id}`} label="encounter note" help="Anything worth remembering about this single encounter — tone, surprise, or confusion. Not the meaning itself. Markdown is supported, and line breaks are kept.">Encounter note</HelpLabel><MarkdownTextarea id={`note-${encounter.id}`} rows={4} previewValue={form.watch("note")} {...form.register("note")} /></div>
          </div>
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex flex-wrap justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button type="submit" className="max-w-full" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : termChanged ? <>Move to <span className="min-w-0 truncate">{`“${selectedTerm.canonicalForm}”`}</span></> : "Save changes"}</Button></div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
