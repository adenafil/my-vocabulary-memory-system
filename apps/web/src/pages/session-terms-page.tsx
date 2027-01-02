import { ArrowLeft, BookOpenText, Search, X } from "lucide-react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { useCaptureSearch } from "@/features/captures/use-capture-search";
import { CopySessionTermsPromptDialog } from "@/features/sessions/copy-session-terms-prompt-dialog";
import { getSession, getSessionTermSort, listSessionTerms, saveSessionTermSort, type SessionTermSort } from "@/features/sessions/session-api";
import { sessionSourceParts } from "@/features/sessions/session-display";
import { SessionTermRow } from "@/features/sessions/session-term-row";
import { useSessionReadingPosition } from "@/features/sessions/use-session-reading-position";
import { usePageTitle } from "@/lib/use-page-title";
import type { CaptureFrame } from "@/types/api";

const PAGE_SIZE = 20;

function parseSort(value: string | null): SessionTermSort | null {
  return value === "alpha" || value === "recent" ? value : null;
}

function sortQueryKey(sessionId: string) {
  return ["session-term-sort", sessionId] as const;
}

export function SessionTermsPage() {
  const { sessionId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const explicitSort = parseSort(params.get("sort"));
  const savedSort = useQuery({
    queryKey: sortQueryKey(sessionId),
    queryFn: ({ signal }) => getSessionTermSort(sessionId, signal),
    enabled: Boolean(sessionId),
    retry: false,
  });
  const sort = explicitSort ?? savedSort.data?.sort ?? "recent";
  const sortReady = explicitSort !== null || !savedSort.isPending;
  const captureSearch = useCaptureSearch();
  const session = useQuery({ queryKey: ["session-detail", sessionId], queryFn: () => getSession(sessionId), enabled: Boolean(sessionId) });
  usePageTitle(session.data ? `${sessionSourceParts(session.data.session).heading || "Session"} terms` : "Session terms");
  const saveSort = useMutation({
    mutationFn: (next: SessionTermSort) => saveSessionTermSort(sessionId, next),
    scope: { id: `session-term-sort:${sessionId}` },
    onSuccess: (data) => {
      queryClient.setQueryData(sortQueryKey(sessionId), data);
    },
  });
  const { mutate: mutateSort } = saveSort;
  useEffect(() => {
    if (explicitSort !== null || !savedSort.isSuccess) return;
    const resolved = savedSort.data.sort;
    setParams(current => {
      if (current.get("sort") === resolved) return current;
      const next = new URLSearchParams(current);
      next.set("sort", resolved);
      return next;
    }, { replace: true });
  }, [explicitSort, savedSort.isSuccess, savedSort.data?.sort, setParams]);
  useEffect(() => {
    if (!savedSort.isSuccess || savedSort.data.sort === sort) return;
    queryClient.setQueryData(sortQueryKey(sessionId), { sort });
    mutateSort(sort);
  }, [savedSort.isSuccess, savedSort.data?.sort, sort, sessionId, queryClient, mutateSort]);
  const terms = useInfiniteQuery({
    queryKey: ["session-terms", sessionId, sort, captureSearch.search],
    queryFn: ({ pageParam }) => listSessionTerms({
      sessionId,
      sort,
      limit: PAGE_SIZE,
      ...(captureSearch.search ? { query: captureSearch.search } : {}),
      ...(pageParam ? { cursor: pageParam } : {}),
    }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
    enabled: Boolean(sessionId) && sortReady,
  });
  const pages = terms.data?.pages;
  const entries = useMemo(() => pages?.flatMap(page => page.entries) ?? [], [pages]);
  const framesByCapture = useMemo(() => {
    const merged: Record<string, CaptureFrame[]> = {};
    for (const page of pages ?? []) {
      for (const [captureId, frames] of Object.entries(page.framesByCapture ?? {})) merged[captureId] = frames;
    }
    return merged;
  }, [pages]);
  const searching = captureSearch.active;
  const { highlightId } = useSessionReadingPosition({
    sessionId,
    sort,
    ready: sortReady,
    searching,
    termsReady: terms.isSuccess,
    entries,
    hasNextPage: terms.hasNextPage,
    isFetchingNextPage: terms.isFetchingNextPage,
    isFetchNextPageError: terms.isFetchNextPageError,
    fetchNextPage: terms.fetchNextPage,
  });

  const setSort = (next: SessionTermSort) => {
    if (next === sort) return;
    queryClient.setQueryData(sortQueryKey(sessionId), { sort: next });
    mutateSort(next);
    setParams(current => {
      const updated = new URLSearchParams(current);
      updated.set("sort", next);
      return updated;
    });
  };

  if (session.isPending || !sortReady) {
    return <main className="mx-auto w-full max-w-[1100px] px-4 py-8 md:px-8 md:py-16"><Skeleton className="h-48" /><Skeleton className="mt-6 h-64" /></main>;
  }
  if (session.isError || !session.data) {
    return <main className="mx-auto max-w-3xl p-8"><Alert>{session.error?.message ?? "Session not found."}</Alert></main>;
  }

  const value = session.data.session;
  const heading = sessionSourceParts(value).heading || "Untitled Session";
  const counts = pages?.[0]?.counts ?? null;
  const searchCount = searching && counts ? counts.encounterCount : null;

  return <main data-page="session-terms" className="mx-auto w-full max-w-[1100px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button asChild variant="ghost"><Link to={`/sessions/${sessionId}`}><ArrowLeft /> Session</Link></Button>
      <div className="flex flex-wrap items-center gap-2">
        <CopySessionTermsPromptDialog sessionId={sessionId} sessionHeading={heading} searchQuery={captureSearch.search} />
        <Button asChild variant="secondary" size="sm"><Link to={`/review?session=${sessionId}`}>Review Session</Link></Button>
      </div>
    </div>

    <header data-page-header className="mt-6 border-b-2 border-ink pb-8 md:pb-9">
      <Sticker tone="purple"><BookOpenText strokeWidth={2.25} /> Session terms</Sticker>
      <h1 className="mt-4 max-w-full break-words text-balance text-[clamp(2.5rem,7vw,4.5rem)] font-black leading-[0.92] tracking-[-0.045em] [overflow-wrap:anywhere]">Terms from this Session.</h1>
      <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">
        Every term you linked while curating captures in <Link to={`/sessions/${sessionId}`} className="font-bold text-foreground underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{heading}</Link>. A term seen in several captures appears once per capture.
      </p>
      {counts && <div className="mt-5 flex flex-wrap items-center gap-2">
        <Badge>{counts.termCount} {counts.termCount === 1 ? "term" : "terms"}</Badge>
        <Badge variant="secondary">{counts.encounterCount} {counts.encounterCount === 1 ? "encounter" : "encounters"}</Badge>
        <Badge variant="outline">{counts.captureCount} {counts.captureCount === 1 ? "capture" : "captures"}</Badge>
        {searching && <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">Filtered by “{captureSearch.search}”</span>}
      </div>}
    </header>

    <section className="mt-8">
      <search aria-label="Search and sort session terms" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-2">
          <div className="flex min-h-5 items-center justify-between gap-3">
            <Label htmlFor="session-term-search">Search terms</Label>
            <span aria-live="polite" className="font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">{captureSearch.busy || (searching && terms.isFetching) ? "Searching…" : ""}</span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="session-term-search"
              className="pl-10 pr-11"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={200}
              placeholder="canonical form, form shown, meaning…"
              value={captureSearch.query}
              onChange={event => captureSearch.setQuery(event.target.value)}
            />
            {captureSearch.query && <button type="button" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" aria-label="Clear search terms" onClick={captureSearch.clear}><X strokeWidth={2.25} /></button>}
          </div>
          {searchCount !== null && <p className="text-xs leading-relaxed text-muted-foreground">{searchCount} {searchCount === 1 ? "encounter matches" : "encounters match"} “{captureSearch.search}”.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="session-term-sort">Sort encounters</Label>
          <Select value={sort} onValueChange={next => setSort(next as SessionTermSort)}>
            <SelectTrigger id="session-term-sort" className="w-full sm:w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Newest linked</SelectItem>
              <SelectItem value="alpha">A – Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </search>

      {terms.isPending
        ? <div className="mt-6 grid gap-4">{[1, 2, 3].map(item => <Skeleton key={item} className="h-52 rounded-2xl border-2 border-ink/20" />)}</div>
        : terms.isError && entries.length === 0
          ? <div className="mt-6 space-y-4"><Alert>{terms.error.message}</Alert><Button variant="secondary" onClick={() => void terms.refetch()}>Try again</Button></div>
          : entries.length === 0
            ? <div className="mt-6 grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center">
              <div>
                <IconSticker tone="purple" size="lg" className="mx-auto"><BookOpenText size={30} strokeWidth={2.25} /></IconSticker>
                <h2 className="mt-4 text-2xl font-black">{searching ? "No matching terms." : "No terms here yet."}</h2>
                <p className="mt-2 max-w-[46ch] text-muted-foreground">{searching ? `No encounter in this Session matches “${captureSearch.search}”.` : "Curate a capture and link a term to start this list. Terms only appear once an encounter connects them to a capture."}</p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  {searching && <Button variant="secondary" onClick={captureSearch.clear}>Clear search</Button>}
                  <Button asChild variant="secondary"><Link to={`/sessions/${sessionId}`}>Back to Session</Link></Button>
                </div>
              </div>
            </div>
            : <>
              <p className="sr-only" role="status">{highlightId ? "Resumed where you left off." : ""}</p>
              <ol className="mt-6 grid gap-4">{entries.map(entry => <li key={entry.id} id={`session-term-${entry.id}`}><SessionTermRow entry={entry} frames={framesByCapture[entry.capture.id]} sessionId={sessionId} sort={sort} query={captureSearch.search} highlighted={highlightId === entry.id} /></li>)}</ol>
              <div className="mt-8 flex flex-col items-center gap-3">
                {counts && <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground" role="status">Showing {entries.length} of {counts.encounterCount} encounters</p>}
                {terms.isFetchNextPageError && <Alert>{terms.error instanceof Error ? terms.error.message : "Could not load more terms."}</Alert>}
                {terms.hasNextPage
                  ? <Button variant="secondary" className="w-full sm:w-auto" disabled={terms.isFetchingNextPage} onClick={() => { if (!terms.isFetchingNextPage) void terms.fetchNextPage(); }}>{terms.isFetchingNextPage ? "Loading…" : terms.isFetchNextPageError ? "Try again" : "Load more encounters"}</Button>
                  : null}
              </div>
            </>}
    </section>
  </main>;
}
