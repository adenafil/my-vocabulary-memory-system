import { ArrowLeft, ArrowRight, Merge, RotateCcwClock, Ellipsis, Pencil } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CaptureFrameCarousel } from "@/features/captures/capture-frame-carousel";
import { selectEncounterFrame } from "@/features/captures/encounter-frame";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentPreview } from "@/features/captures/moment-preview";
import { AlsoRead } from "@/features/broadsheet/also-read";
import { ArticleRail, ArticleRailSection } from "@/features/broadsheet/article-rail";
import { ArticleSummary } from "@/features/broadsheet/article-summary";
import { ArticleToolbar } from "@/features/broadsheet/article-toolbar";
import { useBroadsheetRailData } from "@/features/broadsheet/use-broadsheet-rail-data";
import { ArticleListenButton } from "@/features/speech/article-listen-button";
import { ContextSentence } from "@/features/speech/context-sentence";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { ReadAloudPassage, SpokenMarkdown, SpokenText } from "@/features/speech/read-aloud-passage";
import { joinSpokenParts } from "@/features/speech/speech-text";
import { ArticleShare } from "@/features/share/article-share";
import { CopyUsagePromptDialog } from "@/features/terms/copy-usage-prompt-dialog";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { RecognitionTrail } from "@/features/terms/recognition-trail";
import { TermEditDialog } from "@/features/terms/term-edit-dialog";
import { TermMergeDialog } from "@/features/terms/term-merge-dialog";
import { getTermDetail } from "@/features/terms/term-api";
import { markdownToPlainText } from "@/lib/markdown";
import { estimateReadingMinutes } from "@/lib/reading-time";
import { usePageTitle } from "@/lib/use-page-title";
import { formatBylineDate, formatDate } from "@/lib/utils";

export function TermDetailPage() {
  const { termId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const [editOpen, setEditOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const returnToMoments = params.get("from") === "moments";
  const returnToSessionTerms = params.get("from") === "session-terms" && Boolean(params.get("sessionId"));
  const momentsSearch = new URLSearchParams({ sort: params.get("sort") ?? "random", ...(params.get("seed") ? { seed: params.get("seed")! } : "") });
  const momentsCaptureId = params.get("captureId") ?? "";
  const sessionTermsSearch = new URLSearchParams();
  if (params.get("q")) sessionTermsSearch.set("q", params.get("q")!);
  if (params.get("sort") === "alpha") sessionTermsSearch.set("sort", "alpha");
  const sessionTermsHref = `/sessions/${params.get("sessionId")}/terms${sessionTermsSearch.size > 0 ? `?${sessionTermsSearch}` : ""}`;
  const backHref = returnToMoments
    ? `/moments?${momentsSearch}${momentsCaptureId ? `#moment-${encodeURIComponent(momentsCaptureId)}` : ""}`
    : returnToSessionTerms
      ? sessionTermsHref
      : "/terms";
  const backLabel = returnToMoments ? "Moments" : returnToSessionTerms ? "Session terms" : "Terms";
  const order = params.get("order") === "desc" ? "desc" : "asc";
  const detail = useQuery({ queryKey: ["term-detail", termId, order], queryFn: () => getTermDetail(termId, order), enabled: Boolean(termId) });
  usePageTitle(detail.data ? detail.data.term.canonicalForm : "Term");
  const rail = useBroadsheetRailData();

  if (detail.isPending) return <main data-page="term" className="mx-auto w-full max-w-[1100px] px-4 py-8 md:px-8 md:py-16"><Skeleton className="h-48" /><Skeleton className="mt-6 h-96" /></main>;
  if (detail.isError || !detail.data) return <main data-page="term" className="mx-auto max-w-3xl p-8"><Alert>{detail.error?.message ?? "Term not found."}</Alert></main>;

  const value = detail.data;
  const editionDate = formatDate(new Date().toISOString(), { dateStyle: "long" });
  const firstSeenLabel = value.firstSeen ? formatDate(value.firstSeen, { dateStyle: "long" }) : "an unwritten date";
  const updatedAt = value.lastSeen ?? value.firstSeen;
  const updatedLabel = updatedAt ? formatDate(updatedAt, { hour: "numeric", minute: "2-digit" }) : null;
  const bylineDate = formatBylineDate(updatedAt ?? new Date().toISOString());
  const generalNotePlainText = value.term.generalNote ? markdownToPlainText(value.term.generalNote) : "";
  const listen = joinSpokenParts([value.term.canonicalForm, generalNotePlainText, value.term.partOfSpeech]);
  const termListenText = listen.text;
  const readingMinutes = estimateReadingMinutes(termListenText);
  const heroFrameFor = (captureId: string, frameId: string | null | undefined) => {
    const imageFrames = (value.framesByCapture?.[captureId] ?? []).filter(frame => frame.imageUrl !== null);
    return selectEncounterFrame(imageFrames, frameId);
  };
  const heroEncounter = value.encounters.find(encounter => heroFrameFor(encounter.capture.id, encounter.frameId)?.imageUrl || encounter.capture.imageUrl) ?? null;
  const heroFrame = heroEncounter ? heroFrameFor(heroEncounter.capture.id, heroEncounter.frameId) : null;
  const heroImageUrl = heroFrame?.imageUrl ?? heroEncounter?.capture.imageUrl ?? null;
  const heroCaption = markdownToPlainText(heroEncounter?.threadItem?.text ?? heroFrame?.contextText ?? heroEncounter?.capture.contextText ?? heroEncounter?.surfaceForm ?? "") || "A moment from the archive";
  const heroSource = [heroEncounter?.capture.sourceTitle, heroEncounter?.capture.sourceDetail].filter(Boolean).join(" · ") || "Your archive";
  return <ReadAloudPassage text={termListenText}><main data-page="term" className="mx-auto w-full max-w-[1100px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <div className="term-header-stack">
      <div className="broadsheet-backlink flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost"><Link to={backHref}><ArrowLeft /> {backLabel}</Link></Button>
      </div>
      <header data-page-header className="mt-6 border-b-2 border-ink pb-8">
        <div className="broadsheet-page-meta">
          <p className="broadsheet-kicker">Section B · Terms</p>
          <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page B2{updatedLabel ? ` · Updated ${updatedLabel}` : ""}</p>
        </div>
        <p className="broadsheet-kicker mt-1">Term</p>
        <div className="mt-2 flex flex-wrap items-center gap-3"><h1 className="min-w-0 break-words text-[clamp(2.5rem,9vw,5rem)] font-black leading-[0.9] tracking-[-0.045em]"><SpokenText text={value.term.canonicalForm} start={listen.parts[0]?.start ?? 0} /></h1><PronounceButton text={value.term.canonicalForm} /></div>
        {value.term.generalNote && <SpokenMarkdown markdown={value.term.generalNote} text={generalNotePlainText} start={listen.parts[1]?.start ?? 0} className="broadsheet-dek broadsheet-dropcap mt-4 max-w-3xl leading-relaxed text-muted-foreground" />}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {value.term.partOfSpeech && <Badge variant="secondary"><SpokenText text={value.term.partOfSpeech} start={listen.parts[2]?.start ?? 0} /></Badge>}
          <p data-term-meta className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">First seen {value.firstSeen ? formatDate(value.firstSeen, { dateStyle: "medium" }) : "—"} · Last seen {value.lastSeen ? formatDate(value.lastSeen, { dateStyle: "medium" }) : "—"} · {value.encounterCount} {value.encounterCount === 1 ? "encounter" : "encounters"}</p>
        </div>
        <div className="broadsheet-byline-block" id="article-byline">
          <div>
            <p className="broadsheet-byline"><span className="broadsheet-byline-label">By </span><strong>The Wordkeep Desk</strong></p>
            <p className="broadsheet-byline-meta">Filed {firstSeenLabel} · {value.encounterCount} {value.encounterCount === 1 ? "encounter" : "encounters"}{readingMinutes > 0 ? ` · ${readingMinutes} min read` : ""}{updatedLabel ? ` · Updated ${updatedLabel}` : ""}</p>
          </div>
        </div>
        <p className="broadsheet-source-line">Source: your archive · {bylineDate}</p>
        <ArticleSummary items={[
          { label: "The word", value: value.term.partOfSpeech || "Lexicon entry" },
          { label: "First met", value: value.firstSeen ? formatBylineDate(value.firstSeen) : "Not recorded yet" },
          { label: "The record", value: `${value.encounterCount} ${value.encounterCount === 1 ? "encounter" : "encounters"}${value.recognitionSequence.length ? ` · ${value.recognitionSequence.length} check-ins` : ""}` },
        ]} />
        <AlsoRead to={{ pathname: `/terms/${termId}/reviews`, search: params.toString() }}>How this word has been reviewed</AlsoRead>
        <div className="broadsheet-article-tools">
          <ArticleListenButton text={termListenText} />
          <ArticleShare title={`${value.term.canonicalForm} — Wordkeep`} />
        </div>
        {heroImageUrl && <figure className="broadsheet-article-hero">
          <img src={heroImageUrl} alt={heroCaption} loading="eager" fetchPriority="high" className="broadsheet-article-hero-image" />
          <figcaption>
            <span className="line-clamp-2">{heroCaption}</span>
            <span className="broadsheet-credit">Credit: {heroSource}</span>
          </figcaption>
        </figure>}
        <div className="mt-5 rounded-xl border-2 border-ink bg-sticker-purple/15 p-3">
          {value.recognitionSequence.length ? <RecognitionTrail sequence={value.recognitionSequence} /> : <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">No encounters linked yet — this journey starts when the term meets a moment.</p>}
        </div>
      </header>
      <div className="broadsheet-article-actions mt-3 flex flex-wrap items-center gap-2 sm:justify-end">
        <Button asChild variant="secondary" size="sm"><Link to={{ pathname: `/terms/${termId}/reviews`, search: params.toString() }}><RotateCcwClock /> Review history</Link></Button>
        <div className="broadsheet-hide flex items-center gap-2">
          <TermMergeDialog term={value.term} encounterCount={value.encounterCount} />
          <TermEditDialog term={value.term} />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="broadsheet-overflow" aria-label="More term actions"><Ellipsis strokeWidth={2.25} /> More</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setMergeOpen(true)}><Merge aria-hidden /> Merge term</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil aria-hidden /> Edit term</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <TermMergeDialog term={value.term} encounterCount={value.encounterCount} trigger={null} open={mergeOpen} onOpenChange={setMergeOpen} />
        <TermEditDialog term={value.term} trigger={null} open={editOpen} onOpenChange={setEditOpen} />
      </div>
    </div>

    <ArticleRail>
      <ArticleRailSection kicker="Article tools">
        <div className="broadsheet-article-tools broadsheet-rail-tools">
          <ArticleListenButton text={termListenText} />
          <ArticleShare title={`${value.term.canonicalForm} — Wordkeep`} />
          <Link to={{ pathname: `/terms/${termId}/reviews`, search: params.toString() }}>All review history</Link>
        </div>
      </ArticleRailSection>
      <ArticleRailSection kicker="More in Terms" title="Keep reading the lexicon">
        <ul className="sessions-rail-links">
          <li><Link to="/terms">All terms</Link></li>
          <li><Link to="/moments">Moments</Link></li>
          <li><Link to="/review">The Review Desk</Link></li>
          <li><Link to="/stats">The Almanac</Link></li>
        </ul>
      </ArticleRailSection>
      {rail.dailyTerm && <ArticleRailSection kicker="Word of the day">
        <h2><Link to={`/terms/${rail.dailyTerm.termId}`}>{rail.dailyTerm.canonicalForm}</Link></h2>
        {rail.dailyTerm.partOfSpeech && <p className="sessions-word-pos">{rail.dailyTerm.partOfSpeech}</p>}
        <p className="sessions-word-gloss">{rail.dailyGloss}</p>
        <Link to={`/terms/${rail.dailyTerm.termId}`} className="sessions-word-link">Read the entry <span aria-hidden>→</span></Link>
      </ArticleRailSection>}
      <ArticleRailSection kicker="Inside" title="The rest of the paper">
        <ul className="sessions-rail-links">
          <li><Link to="/sessions">Front page</Link></li>
          <li><Link to="/inbox">The Inbox</Link></li>
          <li><Link to="/review">The Review Desk</Link></li>
          <li><Link to="/stats">The Almanac</Link></li>
        </ul>
      </ArticleRailSection>
    </ArticleRail>

    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="text-2xl font-black">Encounters</h2>
      <Tabs value={order} onValueChange={next => {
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

    {value.encounters.length === 0 ? <div className="broadsheet-empty rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-12 text-center text-muted-foreground">
      <h2 className="text-2xl font-black">No encounters yet for this term.</h2>
      <p>When this word appears in a capture, the moment is filed here.</p>
    </div>
      : <ol className="relative space-y-6 border-l-2 border-ink pl-5 sm:pl-8">
        {value.encounters.map((encounter, index) => {
          const frames = value.framesByCapture?.[encounter.capture.id] ?? [];
          const frameId = encounter.frameId ?? null;
          const encounterFrame = selectEncounterFrame(frames, frameId);
          const contextText = encounter.threadItem?.text ?? encounterFrame?.contextText ?? encounter.capture.contextText;
          const passageText = encounter.threadItem?.text ?? encounter.capture.textContent ?? "";
          const imageAlt = markdownToPlainText(contextText ?? "") || "Saved screenshot";
          return <li key={encounter.id} id={`encounter-${encounter.id}`} className="relative scroll-mt-24">
            <span className="absolute -left-[30px] top-6 grid size-5 place-items-center rounded-md border-2 border-sticker-ink bg-sticker-yellow font-mono text-[0.6875rem] font-black text-sticker-ink shadow-hard-sm sm:-left-[46px]">{index + 1}</span>
            <article className="overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
              {encounter.capture.kind === "text"
                ? <Link to={`/captures/${encounter.capture.id}`} className="block border-b-2 border-ink bg-muted"><div className="max-h-[70vh] overflow-y-auto bg-sticker-ivory p-5 text-sticker-ink md:p-6"><Sticker tone="cyan">Text capture</Sticker><blockquote className="mt-3 whitespace-pre-wrap text-base leading-relaxed md:text-lg">{passageText}</blockquote></div></Link>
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
                  <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{formatDate(encounter.createdAt, { dateStyle: "medium" })}</span>
                </div>
                {encounter.surfaceForm && <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2"><p className="min-w-0 break-words text-lg font-black">“{encounter.surfaceForm}”</p><PronounceButton text={encounter.surfaceForm} /></div>}
                <MarkdownText value={encounter.meaningInContext} fallback="No contextual meaning added." className="mt-2 text-sm leading-relaxed" />
                {contextText && !(encounter.capture.kind === "text" && contextText === passageText) && <div className="mt-3 flex min-w-0 items-start gap-2"><ContextSentence text={contextText} className="min-w-0 border-l-2 border-ink pl-3 text-sm italic text-muted-foreground" /></div>}
                <p className="mt-3 truncate font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{[encounter.capture.sourceType, encounter.capture.sourceTitle, encounter.capture.sourceDetail].filter(Boolean).join(" · ") || "No source recorded"}</p>
                {encounter.note && <div className="mt-3"><p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Encounter note</p><MarkdownText value={encounter.note} className="mt-1 text-sm text-muted-foreground" /></div>}
                <div data-encounter-actions className="mt-4 flex flex-wrap items-center gap-2"><MomentPlayButton capture={encounter.capture} label="Hear it" /><CopyUsagePromptDialog term={value.term} encounter={encounter} capture={encounter.capture} otherEncounters={value.encounters} /><Button asChild variant="secondary" size="sm"><Link to={`/captures/${encounter.capture.id}${frameId ? `?frame=${frameId}` : ""}`}>Open capture <ArrowRight strokeWidth={2.25} /></Link></Button></div>
              </div>
            </article>
          </li>;
        })}
      </ol>}
    <p className="broadsheet-inprint">A version of this entry appears in print on {editionDate}, Section B, Page 2, with the headline: “{value.term.canonicalForm}”. Set in Newsreader and Libre Franklin; brought to you by the Wordkeep desk.</p>
    <nav className="broadsheet-more" aria-label="More in Terms">
      <p className="broadsheet-kicker">More in Terms</p>
      <div>
        <Link to="/terms">All terms <span aria-hidden>→</span></Link>
        <Link to="/moments">Moments <span aria-hidden>→</span></Link>
        <Link to="/review">Review <span aria-hidden>→</span></Link>
      </div>
    </nav>
    <ArticleToolbar title={value.term.canonicalForm} listenText={termListenText} reviewHref={{ pathname: `/terms/${termId}/reviews`, search: params.toString() }} />
  </main></ReadAloudPassage>;
}
