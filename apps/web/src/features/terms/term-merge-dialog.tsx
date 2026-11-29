import { ArrowsMerge, MagnifyingGlass, SpinnerGap } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HelpLabel } from "@/components/ui/field-help";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { listTermReviews } from "@/features/reviews/review-api";
import { markdownToPlainText } from "@/lib/markdown";
import type { Term } from "@/types/api";
import { getTermDetail, mergeTerms, searchTerms } from "./term-api";

const minimumSearchLength = 2;

export function TermMergeDialog({ term, encounterCount, trigger, open: controlledOpen, onOpenChange }: { term: Term; encounterCount: number; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [target, setTarget] = useState<Term | null>(null);
  const [noteChoice, setNoteChoice] = useState<"target" | "source">("target");
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const sourceReviews = useQuery({
    queryKey: ["term-reviews", term.id],
    queryFn: () => listTermReviews(term.id),
    enabled: open,
  });
  const results = useQuery({
    queryKey: ["terms", debouncedQuery],
    queryFn: ({ signal }) => searchTerms(debouncedQuery, signal),
    enabled: open && debouncedQuery.trim().length >= minimumSearchLength,
    staleTime: 60_000,
  });
  const targetDetail = useQuery({
    queryKey: ["term-merge-target", target?.id ?? ""],
    queryFn: () => getTermDetail(target!.id),
    enabled: open && target !== null,
  });

  const trimmedQuery = query.trim();
  const visibleResults = (debouncedQuery === query ? (results.data?.terms ?? []) : []).filter(candidate => candidate.id !== term.id);
  const isWaitingForResults = trimmedQuery.length >= minimumSearchLength && (debouncedQuery !== query || results.isPending || results.isFetching);

  const sourceNote = term.generalNote ?? null;
  const targetNote = targetDetail.data?.term.generalNote ?? null;
  const effectiveSourceNote = sourceNote?.trim() ? sourceNote : null;
  const effectiveTargetNote = targetNote?.trim() ? targetNote : null;
  const needsNoteChoice = effectiveSourceNote !== null && effectiveTargetNote !== null
    && effectiveSourceNote.trim() !== effectiveTargetNote.trim();

  const mutation = useMutation({
    mutationFn: () => mergeTerms(term.id, {
      targetTermId: target!.id,
      ...(needsNoteChoice ? { generalNote: noteChoice === "source" ? sourceNote : targetNote } : {}),
    }),
    onSuccess: async (data) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture"] }),
        queryClient.invalidateQueries({ queryKey: ["term-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["term-reviews"] }),
        queryClient.invalidateQueries({ queryKey: ["terms"] }),
        queryClient.invalidateQueries({ queryKey: ["term-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-overview"] }),
      ]);
      toast.success(`Merged into “${data.term.canonicalForm}”: moved ${data.movedEncounters} encounter${data.movedEncounters === 1 ? "" : "s"} and ${data.movedReviews} review${data.movedReviews === 1 ? "" : "s"}.`);
      setOpen(false);
      void navigate(`/terms/${data.term.id}`);
    },
  });

  const choose = (candidate: Term) => {
    setTarget(candidate);
    setNoteChoice("target");
    setQuery(candidate.canonicalForm);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setQuery("");
      setDebouncedQuery("");
      setTarget(null);
      setNoteChoice("target");
    }
  };

  return <Sheet open={open} onOpenChange={handleOpenChange}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button variant="secondary" size="sm"><ArrowsMerge /> Merge term</Button>}</SheetTrigger>}
    <SheetContent className="sm:w-[min(720px,calc(100%-2rem))]">
      <SheetHeader><SheetTitle>Merge “{term.canonicalForm}”</SheetTitle><SheetDescription>Move every encounter and review onto another term, then delete this one. Use this to clean up duplicates — to fix a single capture, edit that encounter instead.</SheetDescription></SheetHeader>
      <SheetBody className="grid content-start gap-5 [&>*]:min-w-0">
        <div className="space-y-2">
          <HelpLabel htmlFor="merge-target" label="merge into" help="Search your archive for the term that should keep the history.">Merge into</HelpLabel>
          <div className="relative"><MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><Input id="merge-target" className="pl-10" autoComplete="off" placeholder="Search terms…" autoCapitalize="none" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} /></div>
          {target && <div className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border-2 border-ink bg-sticker-yellow/25 px-3 py-2" data-testid="selected-merge-target"><div className="min-w-0 flex-1"><strong className="block break-words line-clamp-2">{target.canonicalForm}</strong><span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{target.partOfSpeech || "Unspecified"}</span></div><Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={() => setTarget(null)}>Change</Button></div>}
          {trimmedQuery.length >= minimumSearchLength && !target && <div className="overflow-hidden border-2 border-ink bg-popover shadow-hard-sm">
            <div role="listbox" aria-label="Merge target matches" className="max-h-56 overflow-y-auto" aria-live="polite">
              {isWaitingForResults ? <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground"><SpinnerGap className="animate-spin" /> Searching your vocabulary…</div>
                : results.isError ? <div className="px-3 py-4 text-sm text-destructive">Couldn’t search your vocabulary.</div>
                : visibleResults.length > 0 ? visibleResults.map(candidate => <button key={candidate.id} type="button" role="option" aria-selected={false} className="flex w-full items-center justify-between gap-4 border-b-2 border-border px-3 py-3 text-left last:border-b-0 hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none" onClick={() => choose(candidate)}><strong className="truncate">{candidate.canonicalForm}</strong><span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{candidate.partOfSpeech || "Unspecified"}</span></button>)
                : <div className="px-3 py-4"><p className="text-sm font-bold">No matching term</p><p className="mt-1 text-xs text-muted-foreground">Merge needs an existing term to absorb this history.</p></div>}
            </div>
          </div>}
          {trimmedQuery.length < minimumSearchLength && !target && <p className="text-xs leading-relaxed text-muted-foreground">Type at least 2 characters to search your vocabulary.</p>}
        </div>

        {target && <div className="rounded-xl border-2 border-ink bg-muted p-4 text-sm leading-relaxed" aria-live="polite">
          {targetDetail.isPending ? <p className="flex items-center gap-2 text-muted-foreground"><SpinnerGap className="animate-spin" /> Loading “{target.canonicalForm}”…</p>
            : targetDetail.isError || !targetDetail.data ? <p className="text-destructive">Couldn’t load “{target.canonicalForm}”.</p>
            : <>
              <p><strong>Move {encounterCount} encounter{encounterCount === 1 ? "" : "s"} and {sourceReviews.data ? sourceReviews.data.reviews.length : sourceReviews.isError ? "?" : "…"} review{(sourceReviews.data?.reviews.length ?? 0) === 1 ? "" : "s"} from “{term.canonicalForm}” into “{target.canonicalForm}”, which already has {targetDetail.data.encounterCount} encounter{targetDetail.data.encounterCount === 1 ? "" : "s"}.</strong></p>
              {sourceReviews.isError && <p className="mt-2 text-destructive">Couldn’t load the review count. Merging stays disabled until it loads.</p>}
              <p className="mt-2 text-muted-foreground">“{term.canonicalForm}” will be deleted. Encounters keep their moments, meanings, ratings, and notes{target.partOfSpeech !== term.partOfSpeech ? ` — note the part of speech changes from “${term.partOfSpeech || "unspecified"}” to “${target.partOfSpeech || "unspecified"}”` : ""}.</p>
              {needsNoteChoice && <fieldset className="mt-3 space-y-2 border-t-2 border-border pt-3">
                <legend className="font-bold">Both terms have a general note — keep one</legend>
                <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="merge-note" className="mt-1" checked={noteChoice === "target"} onChange={() => setNoteChoice("target")} /><span>Keep “{target.canonicalForm}”: {markdownToPlainText(targetNote ?? "")}</span></label>
                <label className="flex cursor-pointer items-start gap-2"><input type="radio" name="merge-note" className="mt-1" checked={noteChoice === "source"} onChange={() => setNoteChoice("source")} /><span>Use “{term.canonicalForm}”: {markdownToPlainText(sourceNote ?? "")}</span></label>
              </fieldset>}
              {!needsNoteChoice && (effectiveTargetNote ?? effectiveSourceNote) && <p className="mt-2 text-muted-foreground">General note after merge: {markdownToPlainText(effectiveTargetNote ?? effectiveSourceNote ?? "")}</p>}
            </>}
        </div>}

      </SheetBody>
      <SheetFooter>
        {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
        <div className="flex flex-wrap justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button type="button" variant="destructive" className="max-w-full" disabled={!target || targetDetail.isPending || targetDetail.isError || !sourceReviews.data || mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Merging…" : target ? <>Merge into <span className="min-w-0 truncate">{`“${target.canonicalForm}”`}</span></> : "Merge"}</Button></div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
