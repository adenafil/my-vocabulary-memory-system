import { ArrowLeft, ArrowRight, Eye, EyeOff, Sparkles } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { CaptureFrameCarousel } from "@/features/captures/capture-frame-carousel";
import { selectEncounterFrame } from "@/features/captures/encounter-frame";
import { ImageZoomViewer } from "@/features/captures/image-zoom-viewer";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentPreview } from "@/features/captures/moment-preview";
import { createReview } from "@/features/reviews/review-api";
import { ContextSentence } from "@/features/speech/context-sentence";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { ReadAloudPassage, SpokenText } from "@/features/speech/read-aloud-passage";
import { getTermDetail } from "@/features/terms/term-api";
import { markdownToPlainText } from "@/lib/markdown";
import { usePageTitle } from "@/lib/use-page-title";
import type { Recognition } from "@/types/api";

const ratingOptions: Recognition[] = ["unknown", "familiar", "uncertain", "known"];

function sourceLine(capture: { sourceTitle: string | null; sourceDetail: string | null; sourceType: string | null }) {
  const parts = [capture.sourceTitle, capture.sourceDetail].filter((part): part is string => Boolean(part?.trim()));
  return parts.length > 0 ? parts.join(" · ") : capture.sourceType?.trim() || null;
}

/**
 * The lock-screen companion to /review. A notification tap lands here so the
 * full four-way rating is always one thumb away, even though Android only
 * allows two notification actions.
 */
export function QuickReviewPage() {
  usePageTitle("Quick review");
  const { termId = "", encounterId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [revealed, setRevealed] = useState(false);
  const [viewer, setViewer] = useState<{ src: string; alt: string } | null>(null);
  const viewerTrigger = useRef<HTMLElement | null>(null);

  const termQuery = useQuery({
    queryKey: ["term-detail", termId],
    queryFn: () => getTermDetail(termId, "desc"),
    enabled: termId.length > 0,
    staleTime: 30_000,
  });
  const encounter = termQuery.data?.encounters.find((item) => item.id === encounterId) ?? null;

  useEffect(() => {
    if (encounter) {
      setRevealed(false);
      setViewer(null);
    }
  }, [encounter?.id]);

  const save = useMutation({
    mutationFn: (recognition: Recognition) => createReview(termId, { encounterId, recognition, note: null }),
    onSuccess: async (_review, recognition) => {
      toast.success(`Marked ${recognition}. This card will rest for now.`, { id: "quick-review" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["review-progress"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-review-health"] }),
        queryClient.invalidateQueries({ queryKey: ["term-detail", termId] }),
        queryClient.invalidateQueries({ queryKey: ["term-reviews", termId] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
      navigate("/review", { replace: true });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The review could not be saved.", { id: "quick-review" }),
  });

  if (termQuery.isPending) {
    return <main data-page="quick-review" className="mx-auto w-full max-w-[640px] px-4 py-8 md:px-8"><Skeleton className="h-[28rem] rounded-2xl border-2 border-ink/20" /></main>;
  }

  if (termQuery.isError) {
    return <main data-page="quick-review" className="mx-auto w-full max-w-[640px] px-4 py-8 md:px-8">
      <Alert>This card could not be opened. {termQuery.error.message}</Alert>
      <Button asChild variant="secondary" className="mt-4"><Link to="/review"><ArrowLeft strokeWidth={2.25} /> Back to review</Link></Button>
    </main>;
  }

  if (!encounter) {
    return <main data-page="quick-review" className="mx-auto w-full max-w-[640px] px-4 py-8 md:px-8">
      <Sticker tone="pink">Card unavailable</Sticker>
      <h1 className="mt-4 text-3xl font-black tracking-[-0.03em]">This encounter has moved.</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">The term may have been merged or the encounter removed since the card was sent. Nothing is lost — open review to see what is waiting now.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button asChild><Link to="/review">Open review <ArrowRight strokeWidth={2.25} /></Link></Button>
        <Button asChild variant="secondary"><Link to={`/terms/${termId}`}>Open term</Link></Button>
      </div>
    </main>;
  }

  const capture = encounter.capture;
  const source = sourceLine(capture);
  const frames = termQuery.data?.framesByCapture?.[capture.id] ?? [];
  const frameId = encounter.frameId ?? null;
  const encounterFrame = selectEncounterFrame(frames, frameId);
  const contextText = encounter.threadItem?.text ?? encounterFrame?.contextText ?? capture.contextText;
  const passageText = encounter.threadItem?.text ?? capture.textContent ?? "";
  const imageAlt = markdownToPlainText(contextText ?? "") || "Saved screenshot";

  return <main data-page="quick-review" className="mx-auto w-full max-w-[640px] px-4 py-8 md:px-8">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button asChild variant="ghost" size="sm"><Link to="/review"><ArrowLeft strokeWidth={2.25} /> Review</Link></Button>
      <Badge variant="outline">Quick card</Badge>
    </div>

    <article className="mt-4 overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
      <div className="border-b-2 border-ink p-5">
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">What does this mean here?</p>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-[clamp(2rem,8vw,3rem)] font-black leading-[0.95] tracking-[-0.04em]">{termQuery.data.term.canonicalForm}</h1>
          <PronounceButton text={termQuery.data.term.canonicalForm} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge variant={termQuery.data.term.partOfSpeech ? "secondary" : "outline"}>{termQuery.data.term.partOfSpeech || "Unspecified"}</Badge>
          {encounter.recognition && <Badge variant="outline">Last: {encounter.recognition}</Badge>}
        </div>
        {(source || capture.sourceUrl) && <div className="mt-3 flex flex-wrap items-center gap-2">{source && <p className="min-w-0 text-sm font-semibold text-muted-foreground">{source}</p>}<MomentPlayButton capture={capture} label="Hear it" variant="ghost" /></div>}
      </div>

      {capture.kind === "text"
        ? <ReadAloudPassage text={passageText}>
          <div className="border-b-2 border-ink bg-sticker-ivory text-sticker-ink">
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-0"><Sticker tone="cyan">Text capture</Sticker><ReadAloudButton /></div>
            <blockquote className="max-h-64 overflow-y-auto whitespace-pre-wrap p-5 pt-3 text-sm leading-relaxed md:text-base"><SpokenText text={passageText} /></blockquote>
          </div>
        </ReadAloudPassage>
        : capture.kind === "moment"
          ? <MomentPreview capture={capture} className="min-h-64 border-b-2 border-ink" />
          : <div className="border-b-2 border-ink bg-muted">
            <CaptureFrameCarousel
              key={encounter.id}
              frames={frames}
              initialFrameId={frameId}
              fallbackImageUrl={capture.imageUrl}
              alt={imageAlt}
              loading="eager"
              imageClassName="max-h-72"
              onOpenViewer={({ src, alt, trigger }) => {
                viewerTrigger.current = trigger;
                setViewer({ src, alt });
              }}
            />
          </div>}

      <div className="space-y-4 p-5">
        {encounter.surfaceForm && <div className="flex min-w-0 flex-wrap items-center gap-2"><p className="text-lg font-black">“{encounter.surfaceForm}”</p><PronounceButton text={encounter.surfaceForm} label={`Play pronunciation of the form shown “${encounter.surfaceForm}”`} /></div>}
        {contextText && !(capture.kind === "text" && contextText === passageText) && <div className="flex min-w-0 items-start gap-2"><ContextSentence text={contextText} className="min-w-0 border-l-2 border-ink pl-3 text-sm italic text-muted-foreground" /></div>}

        {!revealed
          ? <Button variant="secondary" className="w-full" onClick={() => setRevealed(true)}><Eye strokeWidth={2.25} /> Reveal meaning</Button>
          : <div className="rounded-xl border-2 border-ink bg-sticker-ivory p-4 text-sticker-ink">
            <div className="flex items-center gap-2"><Sparkles fill="currentColor" /><p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em]">Meaning in this context</p></div>
            <MarkdownText value={encounter.meaningInContext} fallback="No contextual meaning was recorded." className="mt-3 text-sm leading-relaxed" />
            {encounter.note?.trim() && <MarkdownText value={encounter.note} className="mt-3 border-t-2 border-sticker-ink/20 pt-3 text-sm leading-relaxed text-current/80" />}
          </div>}

        {revealed
          ? <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">How did that feel?</p>
            <div className="grid grid-cols-2 gap-2">
              {ratingOptions.map((value) => <Button
                key={value}
                data-review-rating={value}
                variant={value === "unknown" ? "destructive" : value === "familiar" ? "cyan" : value === "uncertain" ? "default" : "lime"}
                disabled={save.isPending}
                onClick={() => save.mutate(value)}
              >{value}</Button>)}
            </div>
            {save.isPending && <p role="status" className="text-sm text-muted-foreground">Saving review…</p>}
            {save.isError && <Alert>{save.error.message}</Alert>}
          </div>
          : <p className="text-center text-xs leading-snug text-muted-foreground">Reveal first, then rate. Guessing is the point.</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button asChild variant="ghost" size="sm"><Link to={`/captures/${capture.id}${frameId ? `?frame=${frameId}` : ""}`}>Open capture</Link></Button>
          <Button asChild variant="ghost" size="sm"><Link to="/review">Not now <EyeOff strokeWidth={2.25} /></Link></Button>
        </div>
      </div>
    </article>
    {viewer && <ImageZoomViewer src={viewer.src} alt={viewer.alt} returnFocus={viewerTrigger.current} onClose={() => setViewer(null)} />}
  </main>;
}
