import { ArrowLeft, ArrowRight, ClockCounterClockwise } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InfoHint } from "@/components/ui/info-hint";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CaptureFrameCarousel } from "@/features/captures/capture-frame-carousel";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentPreview } from "@/features/captures/moment-preview";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { CopyUsagePromptButton } from "@/features/terms/copy-usage-prompt-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { RecognitionTrail } from "@/features/terms/recognition-trail";
import { TermEditDialog } from "@/features/terms/term-edit-dialog";
import { TermMergeDialog } from "@/features/terms/term-merge-dialog";
import { getTermDetail } from "@/features/terms/term-api";
import { UsagePromptLevelSelect } from "@/features/terms/usage-prompt-level-select";
import { useUsagePromptLevel } from "@/features/terms/usage-prompt-level";
import { markdownToPlainText } from "@/lib/markdown";
import { formatDate } from "@/lib/utils";

export function TermDetailPage() {
  const { termId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const returnToMoments = params.get("from") === "moments";
  const momentsSearch = new URLSearchParams({ sort: params.get("sort") ?? "random", ...(params.get("seed") ? { seed: params.get("seed")! } : "") });
  const momentsCaptureId = params.get("captureId") ?? "";
  const order = params.get("order") === "desc" ? "desc" : "asc";
  const [promptLevel, setPromptLevel] = useUsagePromptLevel();
  const detail = useQuery({ queryKey: ["term-detail", termId, order], queryFn: () => getTermDetail(termId, order), enabled: Boolean(termId) });

  if (detail.isPending) return <main className="mx-auto w-full max-w-[1100px] px-4 py-8 md:px-8 md:py-16"><Skeleton className="h-48" /><Skeleton className="mt-6 h-96" /></main>;
  if (detail.isError || !detail.data) return <main className="mx-auto max-w-3xl p-8"><Alert>{detail.error?.message ?? "Term not found."}</Alert></main>;

  const value = detail.data;
  return <main className="mx-auto w-full max-w-[1100px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <div className="flex flex-wrap items-center gap-3">
      <Button asChild variant="ghost"><Link to={returnToMoments ? `/moments?${momentsSearch}${momentsCaptureId ? `#moment-${encodeURIComponent(momentsCaptureId)}` : ""}` : "/terms"}><ArrowLeft /> {returnToMoments ? "Moments" : "Terms"}</Link></Button>
      <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto"><Button asChild variant="secondary" size="sm"><Link to={{ pathname: `/terms/${termId}/reviews`, search: params.toString() }}><ClockCounterClockwise /> Review history</Link></Button><TermMergeDialog term={value.term} encounterCount={value.encounterCount} /><TermEditDialog term={value.term} /></div>
    </div>
    <header className="mt-6 border-b-2 border-ink pb-8">
      <div className="mt-4 flex flex-wrap items-center gap-3"><h1 className="min-w-0 break-words text-[clamp(2.5rem,9vw,5rem)] font-black leading-[0.9] tracking-[-0.045em]">{value.term.canonicalForm}</h1><PronounceButton text={value.term.canonicalForm} /></div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {value.term.partOfSpeech && <Badge variant="secondary">{value.term.partOfSpeech}</Badge>}
        <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">First {value.firstSeen ? formatDate(value.firstSeen, { dateStyle: "medium" }) : "—"} · Last {value.lastSeen ? formatDate(value.lastSeen, { dateStyle: "medium" }) : "—"}</span>
      </div>
      {value.term.generalNote && <MarkdownText value={value.term.generalNote} className="mt-4 max-w-3xl leading-relaxed text-muted-foreground" />}
      <div className="mt-5 rounded-xl border-2 border-ink bg-sticker-purple/15 p-3">
        {value.recognitionSequence.length ? <RecognitionTrail sequence={value.recognitionSequence} /> : <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">No encounters linked yet — this journey starts when the term meets a moment.</p>}
      </div>
    </header>

    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="text-2xl font-black">Encounters</h2>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Example level
          <InfoHint title="Example level">Sets the CEFR level of the generated example sentences. Mixed spreads five sentences across B1–C2. It never changes the term or its sense.</InfoHint>
        </span>
        <UsagePromptLevelSelect value={promptLevel} onChange={setPromptLevel} />
        <Tabs className="w-full sm:w-auto" value={order} onValueChange={next => {
          const updated = new URLSearchParams(params);
          if (next === "asc") updated.delete("order");
          else updated.set("order", next);
          setParams(updated);
        }}>
          <TabsList className="flex w-full sm:inline-flex sm:w-auto">
            <TabsTrigger value="asc" className="flex-1 sm:flex-none">Oldest first</TabsTrigger>
            <TabsTrigger value="desc" className="flex-1 sm:flex-none">Newest first</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </div>

    {value.encounters.length === 0 ? <div className="rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-12 text-center text-muted-foreground">No encounters yet for this term.</div>
      : <ol className="relative space-y-6 border-l-2 border-ink pl-5 sm:pl-8">
        {value.encounters.map((encounter, index) => {
          const frames = value.framesByCapture?.[encounter.capture.id] ?? [];
          const frameId = encounter.frameId ?? null;
          const encounterFrame = frames.find((frame) => frame.id === frameId) ?? frames.find((frame) => frame.isPrimary) ?? null;
          const contextText = encounterFrame?.contextText ?? encounter.capture.contextText;
          const imageAlt = markdownToPlainText(contextText ?? "") || "Saved screenshot";
          return <li key={encounter.id} id={`encounter-${encounter.id}`} className="relative scroll-mt-24">
            <span className="absolute -left-[30px] top-6 grid size-5 place-items-center rounded-md border-2 border-sticker-ink bg-sticker-yellow font-mono text-[10px] font-black text-sticker-ink shadow-hard-sm sm:-left-[46px]">{index + 1}</span>
            <article className="overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
              {encounter.capture.kind === "text"
                ? <Link to={`/captures/${encounter.capture.id}`} className="block border-b-2 border-ink bg-muted"><div className="max-h-[70vh] overflow-y-auto bg-sticker-ivory p-5 text-sticker-ink md:p-6"><Sticker tone="cyan">Text capture</Sticker><blockquote className="mt-3 whitespace-pre-wrap text-base leading-relaxed md:text-lg">{encounter.capture.textContent}</blockquote></div></Link>
                : encounter.capture.kind === "moment"
                  ? <Link to={`/captures/${encounter.capture.id}`} className="block border-b-2 border-ink bg-muted"><MomentPreview capture={encounter.capture} className="min-h-64" /></Link>
                  : <div className="border-b-2 border-ink bg-muted">
                    <CaptureFrameCarousel
                      frames={frames}
                      initialFrameId={frameId}
                      fallbackImageUrl={encounter.capture.imageUrl}
                      alt={imageAlt}
                      variant="compact"
                    />
                  </div>}
              <div className="min-w-0 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <RecognitionBadge value={encounter.recognition} />
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{formatDate(encounter.createdAt, { dateStyle: "medium" })}</span>
                </div>
                {encounter.surfaceForm && <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2"><p className="min-w-0 break-words text-lg font-black">“{encounter.surfaceForm}”</p><PronounceButton text={encounter.surfaceForm} /></div>}
                <MarkdownText value={encounter.meaningInContext} fallback="No contextual meaning added." className="mt-2 text-sm leading-relaxed" />
                {contextText && <div className="mt-3 flex min-w-0 items-start gap-2"><MarkdownText value={contextText} className="min-w-0 border-l-2 border-ink pl-3 text-sm italic text-muted-foreground" /><PronounceButton text={markdownToPlainText(contextText)} label="Play context sentence" className="shrink-0" /></div>}
                <p className="mt-3 truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{[encounter.capture.sourceType, encounter.capture.sourceTitle, encounter.capture.sourceDetail].filter(Boolean).join(" · ") || "No source recorded"}</p>
                {encounter.note && <div className="mt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Encounter note</p><MarkdownText value={encounter.note} className="mt-1 text-sm text-muted-foreground" /></div>}
                <div className="mt-4 flex flex-wrap items-center gap-2"><MomentPlayButton capture={encounter.capture} label="Hear it" /><CopyUsagePromptButton term={value.term} encounter={encounter} capture={encounter.capture} otherEncounters={value.encounters} level={promptLevel} /><Button asChild variant="secondary" size="sm"><Link to={`/captures/${encounter.capture.id}${frameId ? `?frame=${frameId}` : ""}`}>Open capture <ArrowRight weight="bold" /></Link></Button></div>
              </div>
            </article>
          </li>;
        })}
      </ol>}
  </main>;
}
