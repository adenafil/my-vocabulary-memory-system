import { ArrowRight, Eye, EyeSlash, Shuffle } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InfoHint } from "@/components/ui/info-hint";
import { MarkdownText } from "@/components/ui/markdown-text";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { CaptureFrameCarousel } from "@/features/captures/capture-frame-carousel";
import { ImageZoomViewer } from "@/features/captures/image-zoom-viewer";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentPreview } from "@/features/captures/moment-preview";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { CopyUsagePromptButton } from "@/features/terms/copy-usage-prompt-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { UsagePromptLevelSelect } from "@/features/terms/usage-prompt-level-select";
import { useUsagePromptLevel } from "@/features/terms/usage-prompt-level";
import { createReview, createReviewSeed, getReviewProgress, nextReviewCandidate } from "@/features/reviews/review-api";
import { getSession } from "@/features/sessions/session-api";
import { sessionSourceParts } from "@/features/sessions/session-display";
import { markdownToPlainText } from "@/lib/markdown";
import { emptyToNull, formatDate } from "@/lib/utils";
import type { Recognition, ReviewNextResponse, ReviewRecognitionFilter, ReviewUnavailableReason } from "@/types/api";

const ratingOptions: Recognition[] = ["unknown", "familiar", "uncertain", "known"];
const filterOptions: ReviewRecognitionFilter[] = ratingOptions;

function parseInitial(params: URLSearchParams): ReviewRecognitionFilter[] {
  const raw = params.get("recognition");
  if (!raw) return [];
  return raw.split(",").map(part => part.trim()).filter((part): part is ReviewRecognitionFilter => (filterOptions as string[]).includes(part));
}

function ReviewEmptyState({ reason, onIncludeRecent, onClearFilters, captureSessionId }: { reason: ReviewUnavailableReason; onIncludeRecent: () => void; onClearFilters: () => void; captureSessionId?: string | null }) {
  const scoped = Boolean(captureSessionId);
  let content: ReactNode;
  if (reason === "all_recent") {
    content = <><h2 className="mt-4 text-2xl font-black">Resting, not forgotten.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">{scoped ? "Every matching term in this Session is inside its review spacing after a recent review. You can include those terms again if you want to keep going." : "Every matching term is inside its review spacing after a recent review. You can include those terms again if you want to keep going."}</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={onIncludeRecent}><Shuffle /> Include recently reviewed terms</Button><Button asChild variant="secondary"><Link to={scoped ? `/sessions/${captureSessionId}` : "/terms"}>{scoped ? "Back to Session" : "Browse terms"}</Link></Button></div></>;
  } else if (reason === "all_seen") {
    content = <><h2 className="mt-4 text-2xl font-black">End of this review round.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">You have seen every matching term in this round. Return later or choose another recognition filter.</p><Button asChild variant="secondary" className="mt-5"><Link to={scoped ? `/sessions/${captureSessionId}` : "/terms"}>{scoped ? "Back to Session" : "Browse terms"}</Link></Button></>;
  } else if (reason === "no_matches") {
    content = <><h2 className="mt-4 text-2xl font-black">No terms match this filter.</h2><p className="mx-auto mt-2 max-w-md text-muted-foreground">Try clearing the recognition filter to see terms with other recognition states.</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Button onClick={onClearFilters}>Clear filters</Button><Button asChild variant="secondary"><Link to={scoped ? `/sessions/${captureSessionId}` : "/terms"}>{scoped ? "Back to Session" : "Browse terms"}</Link></Button></div></>;
  } else {
    content = scoped
      ? <><h2 className="mt-4 text-2xl font-black">Nothing to review in this Session.</h2><p className="mt-2 text-muted-foreground">Curate a capture in this Session and link a term to it first.</p><Button asChild variant="secondary" className="mt-5"><Link to={`/sessions/${captureSessionId}`}>Back to Session</Link></Button></>
      : <><h2 className="mt-4 text-2xl font-black">Nothing to review.</h2><p className="mt-2 text-muted-foreground">Link a term to a capture first — moments without encounters stay out of review.</p><Button asChild variant="secondary" className="mt-5"><Link to="/terms">Browse terms</Link></Button></>;
  }
  return <div className="grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="lime" size="lg" className="mx-auto"><Shuffle size={30} weight="bold" /></IconSticker>{content}</div></div>;
}

export function ReviewPage() {
  const [params] = useSearchParams();
  const captureSessionId = params.get("session")?.trim() || null;
  return <ReviewRunner key={captureSessionId ?? "all"} captureSessionId={captureSessionId} />;
}

function ReviewRunner({ captureSessionId }: { captureSessionId: string | null }) {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<ReviewRecognitionFilter[]>(() => parseInitial(params));
  const [includeRecent, setIncludeRecent] = useState(() => params.get("includeRecent") === "1");
  const [requestVersion, setRequestVersion] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [viewer, setViewer] = useState<{ src: string; alt: string } | null>(null);
  const viewerTrigger = useRef<HTMLElement | null>(null);
  const [note, setNote] = useState("");
  const [promptLevel, setPromptLevel] = useUsagePromptLevel();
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

  const queryKey = ["review-next", captureSessionId ?? "all", reviewRoundId, reviewSeed, selected, includeRecent, requestVersion] as const;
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
        includeRecent,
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
  const encounterFrame = frames.find((frame) => frame.id === frameId) ?? frames.find((frame) => frame.isPrimary) ?? null;
  const contextText = encounterFrame?.contextText ?? item?.encounter.capture.contextText ?? null;
  const imageAlt = markdownToPlainText(contextText ?? "") || "Saved screenshot";

  const updateParams = (mutate: (next: URLSearchParams) => void, replace = false) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      mutate(next);
      return next;
    }, { replace });
  };
  const changeFilters = (next: ReviewRecognitionFilter[]) => {
    advanceReview(item?.term.id);
    setSelected(next);
    updateParams(nextParams => {
      if (next.length) nextParams.set("recognition", next.join(","));
      else nextParams.delete("recognition");
    });
  };
  const changeCooldown = (ignore: boolean) => {
    setIncludeRecent(ignore);
    updateParams(nextParams => {
      if (ignore) nextParams.set("includeRecent", "1");
      else nextParams.delete("includeRecent");
    }, true);
  };
  const toggle = (value: ReviewRecognitionFilter) => {
    changeFilters(selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]);
  };
  const allTermsParams = new URLSearchParams(params);
  allTermsParams.delete("session");
  allTermsParams.delete("includeRecent");
  const allTermsTo = `/review${allTermsParams.size > 0 ? `?${allTermsParams.toString()}` : ""}`;

  return <main className="mx-auto w-full max-w-[900px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section className="border-b-2 border-ink pb-8">
      {captureSessionId && <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Sticker tone="cyan">Session review</Sticker>
          <Link to={`/sessions/${captureSessionId}`} className="min-w-0 break-words text-sm font-bold underline decoration-2 underline-offset-4 hover:text-foreground">{sessionQuery.isPending ? "Loading Session…" : sessionName}</Link>
          <Link to={allTermsTo} className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground underline decoration-2 underline-offset-4 hover:text-foreground">Review all terms</Link>
        </div>
        {sessionQuery.isError && <Alert className="mt-4">This Session could not be loaded. You can still review all terms.</Alert>}
      </>}
      <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em]">Meet an old friend.</h1>
      <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Guess the meaning before revealing the answer. Each term appears once per review round, and a saved review starts its rest period.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Review progress">
        {progress.data && <>
          <Sticker tone={progress.data.goalMet ? "lime" : "yellow"}>{progress.data.today.toLocaleString()} / {progress.data.goal.toLocaleString()} today</Sticker>
          {!captureSessionId && <>
            <Sticker tone="cyan">{progress.data.eligible.toLocaleString()} waiting</Sticker>
            <Sticker tone="purple">{progress.data.neverReviewed.toLocaleString()} never reviewed</Sticker>
          </>}
          <Link to="/stats" className="self-center font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground underline decoration-2 underline-offset-4 hover:text-foreground">Review health</Link>
        </>}
      </div>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filter by latest recognition">
        {filterOptions.map(value => <Button key={value} variant={!selected.includes(value) ? "secondary" : value === "unknown" ? "destructive" : value === "familiar" ? "cyan" : value === "known" ? "lime" : "default"} size="sm" onClick={() => toggle(value)} aria-pressed={selected.includes(value)}>{value}</Button>)}
        {selected.length > 0 ? <Button variant="ghost" size="sm" onClick={() => changeFilters([])}>Clear</Button> : <Sticker tone="paper" className="self-center">All states included</Sticker>}
      </div>
      {captureSessionId && <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Review cooldown">
        <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Cooldown</span>
        <Button size="sm" variant={!includeRecent ? "default" : "secondary"} aria-pressed={!includeRecent} onClick={() => changeCooldown(false)}>Respect cooldown</Button>
        <Button size="sm" variant={includeRecent ? "default" : "secondary"} aria-pressed={includeRecent} onClick={() => changeCooldown(true)}>Ignore cooldown</Button>
        {progress.data && <span className="text-xs text-muted-foreground">Terms normally rest for {progress.data.intervalDays} {progress.data.intervalDays === 1 ? "day" : "days"}.</span>}
      </div>}
    </section>

    <section className="mt-8">
      {candidate.isPending ? <Skeleton className="h-96 rounded-2xl border-2 border-ink/20" />
        : candidate.isError ? <Alert>{candidate.error.message}</Alert>
          : !item ? <ReviewEmptyState reason={candidate.data?.reason ?? "no_rated_encounters"} onIncludeRecent={() => changeCooldown(true)} onClearFilters={() => changeFilters([])} captureSessionId={captureSessionId} />
            : <article key={item.encounter.id} className="overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><p className="min-w-0 break-words text-2xl font-black tracking-[-0.03em]"><Link to={`/terms/${item.term.id}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{item.term.canonicalForm}</Link></p><PronounceButton text={item.term.canonicalForm} /><Badge variant={item.term.partOfSpeech ? "secondary" : "outline"}>{item.term.partOfSpeech || "Unspecified"}</Badge></div>
                <RecognitionBadge value={item.encounter.recognition} />
              </div>
              {item.encounter.capture.kind === "text"
                ? <div className="border-b-2 border-ink bg-sticker-ivory text-sticker-ink">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-0"><Sticker tone="cyan">Text capture</Sticker><ReadAloudButton text={item.encounter.capture.textContent ?? ""} /></div>
                  <div className="max-h-[70vh] overflow-y-auto p-5 pt-3"><blockquote className="whitespace-pre-wrap text-base leading-relaxed md:text-lg">{item.encounter.capture.textContent}</blockquote></div>
                </div>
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
                {contextText && <div className="flex min-w-0 items-start gap-2"><MarkdownText value={contextText} className="min-w-0 border-l-2 border-ink pl-3 text-sm italic text-muted-foreground" /><PronounceButton text={markdownToPlainText(contextText)} label="Play context sentence" className="shrink-0" /></div>}
                {revealed
                  ? <div className="space-y-3 rounded-xl border-2 border-ink bg-sticker-ivory p-4 text-sticker-ink"><div><Sticker tone="purple">Meaning in this context</Sticker><MarkdownText value={item.encounter.meaningInContext} fallback="No contextual meaning was recorded." className="mt-3 text-sm leading-relaxed" /></div>{item.encounter.note?.trim() && <div className="border-t-2 border-sticker-ink/20 pt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-current/70">Encounter note</p><MarkdownText value={item.encounter.note} className="mt-1 text-sm leading-relaxed text-current/80" /></div>}<p className="font-mono text-[10px] uppercase tracking-wider text-current/60">First encountered {formatDate(item.encounter.createdAt, { dateStyle: "medium" })}</p></div>
                  : <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setRevealed(true)}><Eye /> Reveal answer</Button>}
                {revealed && <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-ink bg-muted/40 p-3">
                  <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    Example level
                    <InfoHint title="Example level">Sets the CEFR level of the generated example sentences. Mixed spreads five sentences across B1–C2. It never changes the term or its sense.</InfoHint>
                  </span>
                  <UsagePromptLevelSelect value={promptLevel} onChange={setPromptLevel} />
                  <CopyUsagePromptButton term={item.term} encounter={item.encounter} capture={item.encounter.capture} otherEncounters={item.otherEncounters} level={promptLevel} />
                </div>}
                <div className="space-y-2">
                  <Label htmlFor="review-note">Your review note (optional)</Label>
                  <MarkdownTextarea id="review-note" rows={3} placeholder="Still shaky, mix it up with…" value={note} previewValue={note} onChange={event => setNote(event.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{ratingOptions.map(value => <Button key={value} variant={value === "unknown" ? "destructive" : value === "familiar" ? "cyan" : value === "uncertain" ? "default" : "lime"} disabled={isSavingCurrent} onClick={() => save.mutate({ termId: item.term.id, encounterId: item.encounter.id, recognition: value })}>{value}</Button>)}</div>
                {isSavingCurrent && <p role="status" className="text-sm text-muted-foreground">Saving review…</p>}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <MomentPlayButton capture={item.encounter.capture} label="Hear it" />
                  <Button variant="ghost" disabled={isSavingCurrent} onClick={() => advanceReview()}><EyeSlash /> Skip without rating</Button>
                  <Button asChild variant="secondary"><Link to={`/captures/${item.encounter.capture.id}${frameId ? `?frame=${frameId}` : ""}`}>Open capture <ArrowRight weight="bold" /></Link></Button>
                </div>
                {save.isError && failedTermId === item?.term.id && <Alert>{save.error.message}</Alert>}
              </div>
            </article>}
    </section>
    {viewer && <ImageZoomViewer src={viewer.src} alt={viewer.alt} returnFocus={viewerTrigger.current} onClose={() => setViewer(null)} />}
  </main>;
}
