import { BookOpenText, Compass, Search, Shuffle } from "lucide-react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { RecognitionTrail } from "@/features/terms/recognition-trail";
import { listTermStats, searchEncounters, uniqueTermStats } from "@/features/terms/term-api";
import { buildTermsSortParams, createShuffleSeed, parseTermsSort, type TermsSort } from "@/features/terms/term-sort";
import { ApiError } from "@/lib/api-client";
import { markdownToPlainText } from "@/lib/markdown";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate } from "@/lib/utils";

const termsPageSize = 40;

function isListChangedError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "TERM_LIST_CHANGED";
}

export function TermsPage() {
  usePageTitle("The lexicon");
  const [params, setParams] = useSearchParams();
  const sort = parseTermsSort(params.get("sort"));
  const seed = params.get("seed") ?? "";
  const urlQuery = params.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [debounced, setDebounced] = useState(urlQuery);
  const [refreshToken, setRefreshToken] = useState(0);
  const stats = useInfiniteQuery({
    queryKey: ["term-stats", sort, sort === "random" ? seed : "", refreshToken],
    queryFn: ({ pageParam }) =>
      listTermStats({
        sort,
        limit: termsPageSize,
        ...(sort === "random" && seed ? { seed } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: sort !== "random" || Boolean(seed),
  });
  const search = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => searchEncounters(debounced, 20),
    enabled: debounced.trim().length > 0,
  });

  useEffect(() => {
    setQuery(urlQuery);
    setDebounced(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (query === urlQuery) return;
    const timer = window.setTimeout(() => {
      const value = query.trim();
      setDebounced(value);
      setParams(current => {
        const next = new URLSearchParams(current);
        if (value) next.set("q", value);
        else next.delete("q");
        return next;
      }, { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, setParams, urlQuery]);

  const pages = stats.data?.pages ?? [];
  const total = pages[0]?.total ?? 0;
  const terms = uniqueTermStats(pages.flatMap(page => page.terms));

  useEffect(() => {
    if (sort === "random" && !seed) {
      setParams(current => buildTermsSortParams(current, "random", createShuffleSeed()), { replace: true });
    }
  }, [sort, seed, setParams]);

  const handleSortChange = (next: TermsSort) => {
    setParams(current => buildTermsSortParams(current, next, next === "random" ? createShuffleSeed() : undefined));
  };

  const shuffleAgain = () => {
    setParams(current => buildTermsSortParams(current, "random", createShuffleSeed()));
  };

  return <main data-page="terms" className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section data-page-header className="border-b-2 border-ink pb-8 md:pb-9">
      <div className="broadsheet-page-meta">
        <p className="broadsheet-kicker">Section B · The lexicon</p>
        <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page B1</p>
      </div>
      <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em] md:text-[clamp(3rem,7vw,6rem)] md:leading-[0.9]">The Lexicon</h1>
      <p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Where have I seen this? Every canonical term keeps its encounters. Open one to replay each moment in order.</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <Button asChild variant="secondary"><Link to="/moments"><Compass strokeWidth={2.25} /> Rediscover captures</Link></Button>
        <search aria-label="Search and sort terms" className="grid w-full gap-3 sm:max-w-2xl sm:grid-cols-[1fr_auto]">
        <div className="space-y-2">
          <Label htmlFor="term-search">Search encounters</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="term-search" className="pl-10" placeholder="shelled out, pay-per-view…" value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="terms-sort">Sort terms</Label>
          <div className="flex gap-2">
            <Select value={sort} onValueChange={value => handleSortChange(value as TermsSort)}>
              <SelectTrigger id="terms-sort" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="frequent">Most frequent</SelectItem>
                <SelectItem value="recent">Recently seen</SelectItem>
                <SelectItem value="alpha">A – Z</SelectItem>
                <SelectItem value="random">Random</SelectItem>
              </SelectContent>
            </Select>
            {sort === "random" && <Button variant="secondary" onClick={shuffleAgain} aria-label="Shuffle again"><Shuffle strokeWidth={2.25} /> Shuffle again</Button>}
          </div>
        </div>
        </search>
      </div>
    </section>

    {debounced.trim() && <section className="mt-8">
      <h2 className="text-xl font-black">Matches for “{debounced.trim()}”</h2>
      {search.isPending ? <Skeleton className="mt-4 h-32 rounded-2xl border-2 border-ink/20" /> : search.isError ? <Alert className="mt-4">{search.error.message}</Alert>
        : !search.data.encounters.length ? <p className="mt-4 text-sm text-muted-foreground">No encounters match yet.</p>
          : <div className="mt-4 divide-y-2 divide-ink border-y-2 border-ink">{search.data.encounters.map(hit => <div key={hit.id} className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Link to={`/terms/${hit.term.id}`} className="min-w-0 break-words font-bold underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{hit.term.canonicalForm}</Link><Badge variant={hit.term.partOfSpeech ? "secondary" : "outline"}>{hit.term.partOfSpeech || "Unspecified"}</Badge></div><p className="mt-1 truncate text-sm text-muted-foreground">{hit.surfaceForm || markdownToPlainText(hit.threadItem?.text ?? hit.capture.contextText ?? "") || hit.capture.textContent || "No context recorded"}</p></div>
            <div className="flex shrink-0 items-center gap-2"><RecognitionBadge value={hit.recognition} /><Button asChild variant="ghost" size="sm"><Link to={`/captures/${hit.capture.id}${hit.frameId ? `?frame=${encodeURIComponent(hit.frameId)}` : ""}`}>Capture</Link></Button></div>
          </div>)}</div>}
    </section>}

    <section className="mt-8">
      {stats.isPending ? <div data-terms-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map(item => <Skeleton key={item} className="h-36 rounded-2xl border-2 border-ink/20" />)}</div>
        : stats.isError && terms.length === 0 ? <div className="space-y-4"><Alert>{stats.error.message}</Alert><Button variant="secondary" onClick={() => void stats.refetch()}>Try again</Button></div>
          : terms.length === 0 ? <div className="broadsheet-empty grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="purple" size="lg" className="mx-auto"><BookOpenText size={30} strokeWidth={2.25} /></IconSticker><h2 className="mt-4 text-2xl font-black">No terms yet.</h2><p className="mt-2 text-muted-foreground">Link a term from any capture to start its timeline.</p></div></div>
            : <>
              <div data-terms-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{terms.map(term => <div key={term.termId} data-term-entry className="cv-auto group relative rounded-2xl border-2 border-ink bg-card p-5 shadow-hard transition-transform hover:-translate-y-1">
                <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><h2 className="min-w-0 break-words text-2xl font-black tracking-[-0.03em]"><Link to={`/terms/${term.termId}`} className="after:absolute after:inset-0 after:content-['']">{term.canonicalForm}</Link></h2><PronounceButton text={term.canonicalForm} className="relative z-10" /></div><Badge>{term.encounterCount}×</Badge></div>
                <div className="mt-3 flex flex-wrap gap-2"><Badge variant={term.partOfSpeech ? "secondary" : "outline"}>{term.partOfSpeech || "Unspecified"}</Badge></div>
                <p className="mt-2 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">First {term.firstSeen ? formatDate(term.firstSeen, { dateStyle: "medium" }) : "—"} · Last {term.lastSeen ? formatDate(term.lastSeen, { dateStyle: "medium" }) : "—"}</p>
                <div className="mt-3 rounded-xl border-2 border-ink bg-sticker-purple/15 p-3">
                  <Sticker tone="purple">Meaning in this context</Sticker>
                  <p className="mt-2 break-words line-clamp-3 text-sm leading-relaxed">{markdownToPlainText(term.latestEncounter?.meaningInContext ?? "") || "No contextual meaning recorded."}</p>
                  {term.latestEncounter?.note?.trim() && <div className="mt-2 border-t-2 border-ink/20 pt-2">
                    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Encounter note</p>
                    <p className="mt-1 break-words line-clamp-2 text-sm leading-relaxed text-muted-foreground">{markdownToPlainText(term.latestEncounter.note)}</p>
                  </div>}
                </div>
                <div className="mt-3"><RecognitionTrail sequence={term.recognitionSequence} /></div>
              </div>)}</div>
              <div className="mt-8 flex flex-col items-center gap-3">
                <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground" role="status">Showing {terms.length} of {total} terms</p>
                {(stats.isFetchNextPageError || (stats.isError && terms.length > 0)) && (
                  isListChangedError(stats.error)
                    ? <Alert>The terms list changed while you were browsing. Refresh to see the latest.</Alert>
                    : <Alert>{stats.error instanceof Error ? stats.error.message : "Could not load more terms."}</Alert>
                )}
                {stats.hasNextPage
                  ? <Button
                    variant="secondary"
                    className="w-full sm:w-auto"
                    disabled={stats.isFetchingNextPage}
                    onClick={() => {
                      if (isListChangedError(stats.error)) {
                        setRefreshToken((token) => token + 1);
                        return;
                      }
                      void stats.fetchNextPage();
                    }}
                  >
                    {stats.isFetchingNextPage ? "Loading…" : isListChangedError(stats.error) ? "Refresh list" : stats.isFetchNextPageError || stats.isError ? "Try again" : "Load more terms"}
                  </Button>
                  : null}
              </div>
            </>}
    </section>
    <nav className="broadsheet-more" aria-label="More in Terms">
      <p className="broadsheet-kicker">More in Terms</p>
      <div>
        <Link to="/sessions">Sessions <span aria-hidden>→</span></Link>
        <Link to="/moments">Moments <span aria-hidden>→</span></Link>
        <Link to="/review">Review <span aria-hidden>→</span></Link>
      </div>
    </nav>
  </main>;
}
