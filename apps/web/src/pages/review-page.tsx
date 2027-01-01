import { ArrowRight, Eye, EyeOff, Shuffle, SlidersHorizontal } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { CaptureFrameCarousel } from "@/features/captures/capture-frame-carousel";
import { selectEncounterFrame } from "@/features/captures/encounter-frame";
import { ImageZoomViewer } from "@/features/captures/image-zoom-viewer";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentPreview } from "@/features/captures/moment-preview";
import { ContextSentence } from "@/features/speech/context-sentence";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { ReadAloudPassage, SpokenText } from "@/features/speech/read-aloud-passage";
import { CopyUsagePromptDialog } from "@/features/terms/copy-usage-prompt-dialog";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { ReviewSetupDialog, type ReviewSetup } from "@/features/reviews/review-setup-dialog";
import { createReview, createReviewSeed, getReviewProgress, nextReviewCandidate } from "@/features/reviews/review-api";
import { getSession } from "@/features/sessions/session-api";
import { sessionSourceParts } from "@/features/sessions/session-display";
import { markdownToPlainText } from "@/lib/markdown";
import { usePageTitle } from "@/lib/use-page-title";
import { emptyToNull, formatDate } from "@/lib/utils";
import type { Recognition, ReviewNextResponse, ReviewQueue, ReviewRecognitionFilter, ReviewUnavailableReason } from "@/types/api";

const ratingOptions: Recognition[] = ["unknown", "familiar", "uncertain", "known"];
const filterOptions: ReviewRecognitionFilter[] = ratingOptions;
const queueLabels: Record<ReviewQueue, string> = {
  waiting: "Waiting",
  never: "Never reviewed",
  all: "All terms",
};

function parseInitial(params: URLSearchParams): ReviewRecognitionFilter[] {
  const raw = params.get("recognition");
  if (!raw) return [];
  return raw.split(",").map(part => part.trim()).filter((part): part is ReviewRecognitionFilter => (filterOptions as string[]).includes(part));
}

function parseQueue(params: URLSearchParams): ReviewQueue {
  const raw = params.get("queue");
  if (raw === "waiting" || raw === "never" || raw === "all") return raw;
  // Older links used includeRecent=1 to override the review spacing.
  return params.get("includeRecent") === "1" ? "all" : "waiting";
}

function sameRecognitions(left: ReviewRecognitionFilter[], right: ReviewRecognitionFilter[]) {
  return left.length === right.length && left.every(value => right.includes(value));
}

function ReviewEmptyState({ reason, hasRecognitionFilter, onQueueChange, onClearFilters, captureSessionId }: {
  reason: ReviewUnavailableReason;
  hasRecognitionFilter: boolean;
  onQueueChange: (queue: ReviewQueue) => void;
  onClearFilters: () => void;
  captureSessionId?: string | null;
}) {
  const scoped = Boolean(captureSessionId);
  const backTo = scoped ? `/sessions/${captureSessionId}` : "/terms";
  const backLabel = scoped ? "Back to Session" : "Browse terms";
  let content: ReactNode;
  if (reason === "all_recent") {
    content = <><h2 className="mt-4 text-2xl font-black">Resting, not forgotten.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">{scoped ? "Every matching term in this Session is inside its review spacing after a recent review. You can include those terms again if you want to keep going." : "Every matching term is inside its review spacing after a recent review. You can include those terms again if you want to keep going."}</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={() => onQueueChange("all")}><Shuffle /> Include recently reviewed terms</Button><Button asChild variant="secondary"><Link to={backTo}>{backLabel}</Link></Button></div></>;
  } else if (reason === "no_never_reviewed") {
    content = <><h2 className="mt-4 text-2xl font-black">{scoped ? "Every matching term in this Session has a review." : "No never-reviewed terms match this filter."}</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">{scoped ? "Switch to Waiting for terms whose spacing has ended, or All terms to include ones still resting." : "Every matching term already has a saved review. Switch to Waiting for terms whose spacing has ended, or All terms to include ones still resting."}</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={() => onQueueChange("waiting")}>Review waiting</Button><Button variant="secondary" onClick={() => onQueueChange("all")}>Review all terms</Button>{hasRecognitionFilter && <Button variant="ghost" onClick={onClearFilters}>Clear filters</Button>}<Button asChild variant="ghost"><Link to={backTo}>{backLabel}</Link></Button></div></>;
  } else if (reason === "all_seen") {
    content = <><h2 className="mt-4 text-2xl font-black">End of this review round.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">You have seen every matching term in this round. Return later or choose another recognition filter.</p><Button asChild variant="secondary" className="mt-5"><Link to={backTo}>{backLabel}</Link></Button></>;
  } else if (reason === "no_matches") {
    content = <><h2 className="mt-4 text-2xl font-black">No terms match this filter.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">Try clearing the recognition filter to see terms with other recognition states.</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={onClearFilters}>Clear filters</Button><Button asChild variant="secondary"><Link to={backTo}>{backLabel}</Link></Button></div></>;
  } else {
    content = scoped
      ? <><h2 className="mt-4 text-2xl font-black">Nothing to review in this Session.</h2><p className="mt-2 text-muted-foreground">Curate a capture in this Session and link a term to it first.</p><Button asChild variant="secondary" className="mt-5"><Link to={`/sessions/${captureSessionId}`}>Back to Session</Link></Button></>
      : <><h2 className="mt-4 text-2xl font-black">Nothing to review.</h2><p className="mt-2 text-muted-foreground">Link a term to a capture first — moments without encounters stay out of review.</p><Button asChild variant="secondary" className="mt-5"><Link to="/terms">Browse terms</Link></Button></>;
  }
  return <div className="grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="lime" size="lg" className="mx-auto"><Shuffle size={30} strokeWidth={2.25} /></IconSticker>{content}</div></div>;
}

export function ReviewPage() {
  usePageTitle("Review");
  const [params] = useSearchParams();
  const captureSessionId = params.get("session")?.trim() || null;
  return <ReviewRunner key={captureSessionId ?? "all"} captureSessionId={captureSessionId} />;
}

function ReviewRunner({ captureSessionId }: { captureSessionId: string | null }) {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<ReviewRecognitionFilter[]>(() => parseInitial(params));
  const [queue, setQueue] = useState<ReviewQueue>(() => parseQueue(params));
  const [setupOpen, setSetupOpen] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [viewer, setViewer] = useState<{ src: string; alt: string } | null>(null);
  const viewerTrigger = useRef<HTMLElement | null>(null);
  const [note, setNote] = useState("");
  const [failedTermId, setFailedTermId] = useState<string | null>(null);
  // A fresh id per mount keeps a remount from reusing another session's cached
  // card. Served IDs and pinned responses live outside the query key so
  // displaying a card never fetches the next one before an explicit advance.
  // renderedKeyRef tracks the latest key so responses from abandoned requests
  // (for example after a filter change) never consume session state.
  const [reviewRoundId] = useState(() => crypto.randomUUID());
  // One shuffle seed per review session, mirroring the Moments random feed.
  // The seed stays fixed while filters change so the backend walks a stable
  // shuffled order; a remount starts a new session with a fresh shuffle.
  const [reviewSeed] = useState(() => createReviewSeed());
  const seenTermIds = useRef<Set<string>>(new Set());
  const servedByKey = useRef(new Map<string, ReviewNextResponse>());
  const renderedKeyRef = useRef<string | null>(null);
  const advanceCount = useRef(0);
  const currentTermId = useRef<string | null>(null);
  const queryClient = useQueryClient();

  const queryKey = ["review-next", captureSessionId ?? "all", reviewRoundId, reviewSeed, selected, queue, requestVersion] as const;
  const cacheKey = JSON.stringify(queryKey);
  renderedKeyRef.current = cacheKey;
  const fetchCandidate = async () => {
    const startedKey = cacheKey;
    const pinned = servedByKey.current.get(startedKey);
    if (pinned) return pinned;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await nextReviewCandidate({
        recognitions: selected,
        excludedTermIds: [...seenTermIds.current],
        queue,
        seed: reviewSeed,
        ...(captureSessionId ? { captureSessionId } : {}),
      });
      // The page may have moved on while this request was in flight. Its term
      // was never displayed, so it must not enter review round state.
      if (startedKey !== renderedKeyRef.current) return result;
      const termId = result.candidate?.term.id;
      if (!termId || !seenTermIds.current.has(termId)) {
        if (termId) seenTermIds.current.add(termId);
        servedByKey.current.set(startedKey, result);
        return result;
      }
    }
    const exhausted = { candidate: null, reason: "all_seen" as const };
    servedByKey.current.set(startedKey, exhausted);
    return exhausted;
  };
  const candidate = useQuery({
    queryKey,
    queryFn: fetchCandidate,
  });
  const progress = useQuery({ queryKey: ["review-progress"], queryFn: getReviewProgress, staleTime: 30_000 });
  const sessionQuery = useQuery({
    queryKey: ["session-detail", captureSessionId],
    queryFn: () => getSession(captureSessionId!),
    enabled: Boolean(captureSessionId),
    staleTime: 30_000,
  });
  const scopedSession = sessionQuery.data?.session;
  const sessionName = scopedSession ? sessionSourceParts(scopedSession).heading || "Untitled Session" : "this Session";
  const item = candidate.data?.candidate;
  useEffect(() => {
    const termId = item?.term.id ?? null;
    if (termId !== currentTermId.current) {
      setRevealed(false);
      setNote("");
      setViewer(null);
    }
    currentTermId.current = termId;
  }, [item?.term.id]);

  const markTermSeen = (termId: string | undefined) => {
    if (termId) seenTermIds.current.add(termId);
  };
  const resetCard = () => {
    setRevealed(false);
    setNote("");
    setViewer(null);
  };
  const advanceReview = (termId = item?.term.id) => {
    markTermSeen(termId);
    advanceCount.current += 1;
    setRequestVersion(value => value + 1);
    setFailedTermId(null);
    resetCard();
  };

  const save = useMutation({
    mutationFn: ({ termId, encounterId, recognition }: { termId: string; encounterId: string; recognition: Recognition }) =>
      createReview(termId, { encounterId, recognition, note: emptyToNull(note) }),
    onMutate: (variables) => {
      setFailedTermId(null);
      return { advanceCount: advanceCount.current, termId: variables.termId };
    },
    onError: (_error, variables) => {
      setFailedTermId(variables.termId);
    },
    onSuccess: async (_data, variables, context) => {
      await queryClient.invalidateQueries({ queryKey: ["stats-overview"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-review-health"] });
      await queryClient.invalidateQueries({ queryKey: ["review-progress"] });
      await queryClient.invalidateQueries({ queryKey: ["term-reviews"] });
      toast.success("Review saved — your encounter history is untouched.");
      if (context.advanceCount === advanceCount.current) advanceReview(variables.termId);
    },
  });

  const isSavingCurrent = save.isPending && save.variables?.termId === item?.term.id;
  const frames = item?.encounter.capture.frames ?? [];
  const frameId = item?.encounter.frameId ?? null;
  const encounterFrame = selectEncounterFrame(frames, frameId);
  const contextText = item?.encounter.threadItem?.text ?? encounterFrame?.contextText ?? item?.encounter.capture.contextText ?? null;
  const passageText = item?.encounter.threadItem?.text ?? item?.encounter.capture.textContent ?? "";
  const translation = item?.encounter.capture.translation?.trim() ?? "";
  const imageAlt = markdownToPlainText(contextText ?? "") || "Saved screenshot";

  const updateParams = (mutate: (next: URLSearchParams) => void, replace = false) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      mutate(next);
      return next;
    }, { replace });
  };
  // Older links used includeRecent=1; rewrite them once so the URL always
  // names the active queue and can be shared.
  const legacyIncludeRecent = params.get("includeRecent") === "1";
  useEffect(() => {
    if (!legacyIncludeRecent) return;
    setParams(current => {
      const next = new URLSearchParams(current);
      if (queue === "waiting") next.delete("queue");
      else next.set("queue", queue);
      next.delete("includeRecent");
      return next;
    }, { replace: true });
  }, [legacyIncludeRecent, queue, setParams]);
  const changeFilters = (next: ReviewRecognitionFilter[]) => {
    advanceReview(item?.term.id);
    setSelected(next);
    updateParams(nextParams => {
      if (next.length) nextParams.set("recognition", next.join(","));
      else nextParams.delete("recognition");
      if (queue === "waiting") nextParams.delete("queue");
      else nextParams.set("queue", queue);
      nextParams.delete("includeRecent");
    });
  };
  const changeQueue = (next: ReviewQueue) => {
    if (next === queue) return;
    advanceReview(item?.term.id);
    setQueue(next);
    updateParams(nextParams => {
      if (next === "waiting") nextParams.delete("queue");
      else nextParams.set("queue", next);
      nextParams.delete("includeRecent");
    });
  };
  const applySetup = (next: ReviewSetup) => {
    const sessionChanged = next.captureSessionId !== captureSessionId;
    const queueChanged = next.queue !== queue;
    const filtersChanged = !sameRecognitions(next.recognitions, selected);
    if (!sessionChanged && !queueChanged && !filtersChanged) return;
    if (!sessionChanged) advanceReview(item?.term.id);
    if (!sessionChanged) {
      setQueue(next.queue);
      setSelected(next.recognitions);
    }
    updateParams(nextParams => {
      if (next.captureSessionId) nextParams.set("session", next.captureSessionId);
      else nextParams.delete("session");
      if (next.queue === "waiting") nextParams.delete("queue");
      else nextParams.set("queue", next.queue);
      if (next.recognitions.length) nextParams.set("recognition", next.recognitions.join(","));
      else nextParams.delete("recognition");
      nextParams.delete("includeRecent");
    });
  };

  const recognitionSummary = selected.length ? selected.join(", ") : "All states";
  const sessionSummary = captureSessionId ? (scopedSession ? sessionName : "Session") : "All sessions";
  const setupSummary = `${queueLabels[queue]} · ${sessionSummary} · ${recognitionSummary}`;

  return <main data-page="review" className="mx-auto w-full max-w-[900px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section data-page-header className="border-b-2 border-ink pb-8">
      <div className="broadsheet-page-meta">
        <p className="broadsheet-kicker">Section B · Review</p>
        <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page B3</p>
      </div>
      {captureSessionId && <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Sticker tone="cyan">Session review</Sticker>
          <Link to={`/sessions/${captureSessionId}`} className="min-w-0 break-words text-sm font-bold underline decoration-2 underline-offset-4 hover:text-foreground">{sessionQuery.isPending ? "Loading Session…" : sessionName}</Link>
        </div>
        {sessionQuery.isError && <Alert className="mt-4">This Session could not be loaded. Use Review setup to review across all sessions.</Alert>}
      </>}
      <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em]">The Review Desk</h1>
      <p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Meet an old friend. Guess the meaning before revealing the answer. Each term appears once per review round, and a saved review starts its rest period.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Review progress">
        {progress.data && <>
          <Sticker tone={progress.data.goalMet ? "lime" : "yellow"}>{progress.data.today.toLocaleString()} / {progress.data.goal.toLocaleString()} today</Sticker>
          {!captureSessionId && <>
            <Sticker tone="cyan">{progress.data.eligible.toLocaleString()} waiting</Sticker>
            <Sticker tone="purple">{progress.data.neverReviewed.toLocaleString()} never reviewed</Sticker>
          </>}
          <Link to="/stats" className="self-center font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground underline decoration-2 underline-offset-4 hover:text-foreground">Review health</Link>
        </>}
      </div>
      <button
        type="button"
        onClick={() => setSetupOpen(true)}
        className="mt-5 flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 border-ink bg-card px-4 py-3 text-left shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard active:translate-y-0 active:shadow-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
        aria-haspopup="dialog"
        aria-expanded={setupOpen}
      >
        <IconSticker tone="yellow" size="sm"><SlidersHorizontal size={16} strokeWidth={2.25} /></IconSticker>
        <span className="min-w-0 flex-1">
          <span className="block font-heading text-sm font-bold tracking-[-0.01em]">Review setup</span>
          <span className="mt-0.5 block break-words text-xs leading-relaxed text-muted-foreground">{setupSummary}</span>
        </span>
        <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Change</span>
      </button>
    </section>

    <section className="mt-8">
      {candidate.isPending ? <Skeleton className="h-96 rounded-2xl border-2 border-ink/20" />
        : candidate.isError ? <Alert>{candidate.error.message}</Alert>
          : !item ? <ReviewEmptyState reason={candidate.data?.reason ?? "no_rated_encounters"} hasRecognitionFilter={selected.length > 0} onQueueChange={changeQueue} onClearFilters={() => changeFilters([])} captureSessionId={captureSessionId} />
            : <article key={item.encounter.id} className="overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><p data-review-term className="min-w-0 break-words text-2xl font-black tracking-[-0.03em]"><Link to={`/terms/${item.term.id}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{item.term.canonicalForm}</Link></p><PronounceButton text={item.term.canonicalForm} /><Badge variant={item.term.partOfSpeech ? "secondary" : "outline"}>{item.term.partOfSpeech || "Unspecified"}</Badge></div>
                <RecognitionBadge value={item.encounter.recognition} />
              </div>
              {item.encounter.capture.kind === "text"
                ? <ReadAloudPassage text={passageText}>
                  <div className="border-b-2 border-ink bg-sticker-ivory text-sticker-ink">
                    <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-0"><Sticker tone="cyan">Text capture</Sticker><ReadAloudButton /></div>
                    <div className="max-h-[70vh] overflow-y-auto p-5 pt-3"><blockquote className="whitespace-pre-wrap text-base leading-relaxed md:text-lg"><SpokenText text={passageText} /></blockquote></div>
                  </div>
                </ReadAloudPassage>
                : item.encounter.capture.kind === "moment"
                  ? <MomentPreview capture={item.encounter.capture} className="min-h-72 border-b-2 border-ink" />
                  : <div className="border-b-2 border-ink bg-muted">
                    <CaptureFrameCarousel
                      key={item.encounter.id}
                      frames={frames}
                      initialFrameId={frameId}
                      fallbackImageUrl={item.encounter.capture.imageUrl}
                      alt={imageAlt}
                      loading="eager"
                      onOpenViewer={({ src, alt, trigger }) => {
                        viewerTrigger.current = trigger;
                        setViewer({ src, alt });
                      }}
                    />
                  </div>}
              <div className="space-y-4 p-5">
                {item.encounter.surfaceForm && <div className="flex min-w-0 flex-wrap items-center gap-2"><p className="min-w-0 break-words text-lg font-black">“{item.encounter.surfaceForm}”</p><PronounceButton text={item.encounter.surfaceForm} /></div>}
                {contextText && !(item.encounter.capture.kind === "text" && contextText === passageText) && <div className="flex min-w-0 items-start gap-2"><ContextSentence text={contextText} className="min-w-0 border-l-2 border-ink pl-3 text-sm italic text-muted-foreground" /></div>}
                {revealed
                  ? <div className="space-y-3 rounded-xl border-2 border-ink bg-sticker-ivory p-4 text-sticker-ink"><div><Sticker tone="purple">Meaning in this context</Sticker><MarkdownText value={item.encounter.meaningInContext} fallback="No contextual meaning was recorded." className="mt-3 text-sm leading-relaxed" /></div>{translation && <div className="border-t-2 border-sticker-ink/20 pt-3"><p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-current/70">Translation</p><MarkdownText value={translation} className="mt-1 text-sm leading-relaxed text-current/80" /></div>}{item.encounter.note?.trim() && <div className="border-t-2 border-sticker-ink/20 pt-3"><p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-current/70">Encounter note</p><MarkdownText value={item.encounter.note} className="mt-1 text-sm leading-relaxed text-current/80" /></div>}<p className="font-mono text-[0.6875rem] uppercase tracking-wider text-current/60">First encountered {formatDate(item.encounter.createdAt, { dateStyle: "medium" })}</p></div>
                  : <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setRevealed(true)}><Eye /> Reveal answer</Button>}
                <div className="space-y-2">
                  <Label htmlFor="review-note">Your review note (optional)</Label>
                  <MarkdownTextarea id="review-note" rows={3} placeholder="Still shaky, mix it up with…" value={note} previewValue={note} onChange={event => setNote(event.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{ratingOptions.map(value => <Button key={value} data-review-rating={value} variant={value === "unknown" ? "destructive" : value === "familiar" ? "cyan" : value === "uncertain" ? "default" : "lime"} disabled={isSavingCurrent} onClick={() => save.mutate({ termId: item.term.id, encounterId: item.encounter.id, recognition: value })}>{value}</Button>)}</div>
                {isSavingCurrent && <p role="status" className="text-sm text-muted-foreground">Saving review…</p>}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <MomentPlayButton capture={item.encounter.capture} label="Hear it" />
                  <Button variant="ghost" disabled={isSavingCurrent} onClick={() => advanceReview()}><EyeOff /> Skip without rating</Button>
                  <Button asChild variant="secondary"><Link to={`/captures/${item.encounter.capture.id}${frameId ? `?frame=${frameId}` : ""}`}>Open capture <ArrowRight strokeWidth={2.25} /></Link></Button>
                  {revealed && <CopyUsagePromptDialog term={item.term} encounter={item.encounter} capture={item.encounter.capture} otherEncounters={item.otherEncounters} />}
                </div>
                {save.isError && failedTermId === item?.term.id && <Alert>{save.error.message}</Alert>}
              </div>
            </article>}
    </section>
    <nav className="broadsheet-more" aria-label="More in Review">
      <p className="broadsheet-kicker">More in Review</p>
      <div>
        <Link to="/terms">The lexicon <span aria-hidden>→</span></Link>
        <Link to="/stats">The almanac <span aria-hidden>→</span></Link>
        <Link to="/sessions">Sessions <span aria-hidden>→</span></Link>
      </div>
    </nav>
    <ReviewSetupDialog
      open={setupOpen}
      onOpenChange={setSetupOpen}
      value={{ queue, captureSessionId, recognitions: selected }}
      sessionLabel={scopedSession ? sessionName : null}
      onApply={applySetup}
    />
    {viewer && <ImageZoomViewer src={viewer.src} alt={viewer.alt} returnFocus={viewerTrigger.current} onClose={() => setViewer(null)} />}
  </main>;
}
