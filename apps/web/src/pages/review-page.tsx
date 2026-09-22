import { ArrowRight, Eye, EyeSlash, Shuffle } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { createReview, nextReviewCandidate } from "@/features/reviews/review-api";
import { emptyToNull, formatDate } from "@/lib/utils";
import type { Recognition } from "@/types/api";

const filters: Recognition[] = ["unknown", "familiar", "uncertain", "known"];

function parseInitial(params: URLSearchParams): Recognition[] {
  const raw = params.get("recognition");
  if (!raw) return [];
  return raw.split(",").map(part => part.trim()).filter((part): part is Recognition => (filters as string[]).includes(part));
}

export function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<Recognition[]>(() => parseInitial(params));
  const [round, setRound] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [note, setNote] = useState("");
  const queryClient = useQueryClient();

  const candidate = useQuery({ queryKey: ["review-next", selected.join(","), round], queryFn: () => nextReviewCandidate(selected) });
  const save = useMutation({
    mutationFn: ({ termId, encounterId, recognition }: { termId: string; encounterId: string; recognition: Recognition }) =>
      createReview(termId, { encounterId, recognition, note: emptyToNull(note) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["stats-overview"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success("Review saved — your encounter history is untouched.");
      setRound(value => value + 1);
      setRevealed(false);
      setNote("");
    },
  });

  const toggle = (value: Recognition) => {
    setSelected(current => {
      const next = current.includes(value) ? current.filter(item => item !== value) : [...current, value];
      setParams(next.length ? { recognition: next.join(",") } : {});
      return next;
    });
  };

  const item = candidate.data?.candidate;

  return <main className="mx-auto w-full max-w-[900px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section className="border-b-2 border-ink pb-8">
      <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">Review sanctuary</p>
      <h1 className="mt-3 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em]">Meet an old friend.</h1>
      <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Guess the meaning before revealing the answer. Ratings here are kept separate — they never rewrite your encounter history or statistics.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filter by latest recognition">
        {filters.map(value => <Button key={value} variant={selected.includes(value) ? "default" : "secondary"} size="sm" onClick={() => toggle(value)} aria-pressed={selected.includes(value)}>{value}</Button>)}
        {selected.length > 0 && <Button variant="ghost" size="sm" onClick={() => { setSelected([]); setParams({}); }}>Clear</Button>}
      </div>
    </section>

    <section className="mt-8">
      {candidate.isPending ? <Skeleton className="h-96 border-2 border-ink" />
        : candidate.isError ? <Alert>{candidate.error.message}</Alert>
          : !item ? <div className="grid min-h-64 place-items-center border-2 border-dashed border-ink p-8 text-center"><div><Shuffle size={48} weight="bold" className="mx-auto text-primary" /><h2 className="mt-4 text-2xl font-black">Nothing to review.</h2><p className="mt-2 text-muted-foreground">Rate recognition on a few encounters first — unrated moments stay out of review.</p><Button asChild variant="secondary" className="mt-5"><Link to="/terms">Browse terms</Link></Button></div></div>
            : <article key={item.encounter.id} className="border-2 border-ink bg-card shadow-hard">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink p-4">
                <p className="text-2xl font-black tracking-[-0.03em]"><Link to={`/terms/${item.term.id}`} className="underline decoration-primary decoration-2 underline-offset-4 hover:bg-primary hover:text-primary-foreground">{item.term.canonicalForm}</Link></p>
                <RecognitionBadge value={item.encounter.recognition} />
              </div>
              {item.encounter.capture.kind === "text"
                ? <div className="max-h-[70vh] overflow-y-auto border-b-2 border-ink bg-muted p-5"><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">Text capture</p><blockquote className="mt-2 whitespace-pre-wrap text-base leading-relaxed md:text-lg">{item.encounter.capture.textContent}</blockquote></div>
                : item.encounter.capture.imageUrl ? <div className="border-b-2 border-ink bg-muted"><img src={item.encounter.capture.imageUrl} alt="" className="max-h-[70vh] w-full object-contain" /></div> : <div className="grid aspect-[16/10] place-items-center bg-muted text-muted-foreground">No image</div>}
              <div className="space-y-4 p-5">
                {item.encounter.surfaceForm && <p className="text-lg font-black">“{item.encounter.surfaceForm}”</p>}
                {item.encounter.capture.contextText && <p className="border-l-2 border-border pl-3 text-sm italic text-muted-foreground">{item.encounter.capture.contextText}</p>}
                {revealed
                  ? <div className="space-y-3 border-l-4 border-primary bg-muted p-3"><div><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">Meaning in this context</p><p className="mt-1 text-sm leading-relaxed">{item.encounter.meaningInContext || "No contextual meaning was recorded."}</p></div>{item.encounter.note?.trim() && <div className="border-t-2 border-border pt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary">Encounter note</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.encounter.note}</p></div>}<p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">First encountered {formatDate(item.encounter.createdAt, { dateStyle: "medium" })}</p></div>
                  : <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setRevealed(true)}><Eye /> Reveal answer</Button>}
                <div className="space-y-2">
                  <Label htmlFor="review-note">Your review note (optional)</Label>
                  <Input id="review-note" placeholder="Still shaky, mix it up with…" value={note} onChange={event => setNote(event.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{filters.map(value => <Button key={value} disabled={save.isPending} onClick={() => save.mutate({ termId: item.term.id, encounterId: item.encounter.id, recognition: value })}>{value}</Button>)}</div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="ghost" onClick={() => { setRound(value => value + 1); setRevealed(false); setNote(""); }}><EyeSlash /> Skip without rating</Button>
                  <Button asChild variant="secondary"><Link to={`/captures/${item.encounter.capture.id}`}>Open capture <ArrowRight weight="bold" /></Link></Button>
                </div>
                {save.isError && <Alert>{save.error.message}</Alert>}
              </div>
            </article>}
    </section>
  </main>;
}
