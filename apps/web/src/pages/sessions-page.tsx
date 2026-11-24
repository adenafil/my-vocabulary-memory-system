import { FolderOpen, MagnifyingGlass, X } from "@phosphor-icons/react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { SakuraEmptySprig } from "@/components/brand/sakura-atmosphere";
import { AlbumChromeCover } from "@/components/brand/album-chrome";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker } from "@/components/ui/sticker";
import { UploadQueue } from "@/features/captures/upload-queue";
import { SessionCard } from "@/features/sessions/session-card";
import { SessionForm } from "@/features/sessions/session-form";
import { listSessions, setSessionPinned } from "@/features/sessions/session-api";
import type { CaptureSession } from "@/types/api";

const SEARCH_LIMIT = 50;
const SEARCH_MIN_LENGTH = 2;

function SessionGridSkeleton() {
  return <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map(item => <Skeleton key={item} className="h-64 rounded-2xl border-2 border-ink/20" />)}</div>;
}

export function SessionsPage() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [debounced, setDebounced] = useState(urlQuery);
  const searchValue = debounced.trim();
  const canSearch = searchValue.length >= SEARCH_MIN_LENGTH;

  const sessionsQuery = useInfiniteQuery({ queryKey: ["sessions"], queryFn: ({ pageParam }) => listSessions(pageParam ? { cursor: pageParam } : {}), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined });
  // Collapse flattened pages by id so a repeated row can never break React keys.
  const sessions = [...new Map((sessionsQuery.data?.pages.flatMap(page => page.sessions) ?? []).map(session => [session.id, session])).values()];
  const searchQuery = useQuery({
    queryKey: ["sessions", "page-search", searchValue],
    queryFn: ({ signal }) => listSessions({ query: searchValue, limit: SEARCH_LIMIT, signal }),
    enabled: canSearch,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  const searchResults = searchQuery.data?.sessions ?? [];
  const searchBusy = canSearch && (debounced.trim() !== query.trim() || searchQuery.isPending || searchQuery.isFetching);
  const pin = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => setSessionPinned(id, pinned),
    onSuccess: async (_session, variables) => {
      await client.invalidateQueries({ queryKey: ["sessions"] });
      toast.success(variables.pinned ? "Session pinned." : "Session unpinned.", { id: "session-pin" });
    },
    onError: error => toast.error(error.message, { id: "session-pin" }),
  });
  const togglePin = (session: CaptureSession) => pin.mutate({ id: session.id, pinned: !session.pinnedAt });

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

  const clearSearch = () => {
    setQuery("");
    setDebounced("");
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("q");
      return next;
    }, { replace: true });
  };

  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && sessionsQuery.hasNextPage && !sessionsQuery.isFetchingNextPage && !sessionsQuery.isFetchNextPageError) void sessionsQuery.fetchNextPage();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [sessionsQuery.hasNextPage, sessionsQuery.isFetchingNextPage, sessionsQuery.isFetchNextPageError, sessionsQuery.fetchNextPage]);

  const renderCards = (items: CaptureSession[]) => <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
    {items.map((session, index) => <SessionCard key={session.id} session={session} index={index} onTogglePin={togglePin} pinPending={pin.isPending && pin.variables?.id === session.id} />)}
  </div>;

  return <main className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-10 md:px-8 md:py-16">
    <header className="flex flex-col gap-7 border-b-2 border-ink pb-9 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <div className="mt-4 flex items-end gap-4">
          <h1 className="min-w-0 max-w-full text-[clamp(3rem,8vw,7rem)] font-black leading-[0.84] tracking-[-0.055em]">Sessions</h1>
          <AlbumChromeCover variant="sleeve" className="mb-1" paused={sessions.length === 0} />
        </div>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground">Keep one episode, chapter, or reading session together. Your Inbox remains the cross-session curation queue.</p>
        <div className="mt-6 w-full max-w-md space-y-2">
          <Label htmlFor="session-search">Search sessions</Label>
          <div className="relative">
            <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input id="session-search" className="pl-10 pr-11" autoComplete="off" maxLength={200} placeholder="Book, series, chapter…" value={query} onChange={event => setQuery(event.target.value)} />
            {query && <button type="button" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" aria-label="Clear session search" onClick={clearSearch}><X weight="bold" /></button>}
          </div>
          {query.trim().length === 1 && <p className="text-xs leading-relaxed text-muted-foreground">Type one more character to search.</p>}
        </div>
      </div>
      <div className="grid w-full grid-cols-1 gap-3 sm:flex sm:w-auto sm:flex-wrap"><UploadQueue label="Quick upload" /><SessionForm /></div>
    </header>

    {canSearch ? <section className="mt-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-black tracking-[-0.03em]">Search results</h2>
          <p className="mt-1 break-words font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-muted-foreground">{searchBusy ? "Searching…" : `${searchResults.length} ${searchResults.length === 1 ? "match" : "matches"} for “${searchValue}”`}</p>
        </div>
        <Button variant="ghost" onClick={clearSearch}>Clear search</Button>
      </div>
      {searchQuery.isError && <Alert className="mt-6">{searchQuery.error.message}</Alert>}
      {searchResults.length > 0 ? renderCards(searchResults)
        : searchBusy ? <SessionGridSkeleton />
          : !searchQuery.isError && <section className="mt-10 grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="cyan" size="lg" className="mx-auto"><MagnifyingGlass size={30} weight="bold" /></IconSticker><h2 className="mt-5 text-2xl font-black tracking-tight">No Sessions match “{searchValue}”.</h2><p className="mt-2 text-muted-foreground">Try a session name, source title, or source detail.</p><Button variant="secondary" className="mt-6" onClick={clearSearch}>Clear search</Button></div></section>}
      {searchResults.length === SEARCH_LIMIT && <p className="mt-5 text-sm text-muted-foreground">Showing the first {SEARCH_LIMIT} matches. Refine your search to narrow it down.</p>}
    </section>
      : sessionsQuery.isPending ? <SessionGridSkeleton />
        : sessionsQuery.isError && sessions.length === 0 ? <Alert className="mt-10">{sessionsQuery.error.message}</Alert>
          : sessions.length === 0 ? <section className="sakura-empty mt-12 grid min-h-80 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><SakuraEmptySprig /><div className="relative z-10"><AlbumChromeCover variant="empty" /><IconSticker tone="lime" size="lg" className="album-empty-icon mx-auto"><FolderOpen size={30} weight="bold" /></IconSticker><h2 className="mt-5 text-3xl font-black">No Sessions yet.</h2><p className="mt-2 text-muted-foreground">Create one for your next film, book, or conversation—or use Quick upload.</p></div></section>
            : <>
              {renderCards(sessions)}
              <div ref={sentinel} aria-hidden className="h-px w-full" />
              {(sessionsQuery.hasNextPage || sessionsQuery.isFetchNextPageError || (sessionsQuery.isError && sessions.length > 0)) && <div className="mt-6 flex flex-col items-center gap-3 pt-4 md:mt-8">
                {(sessionsQuery.isFetchNextPageError || (sessionsQuery.isError && sessions.length > 0)) && <Alert>{sessionsQuery.error.message}</Alert>}
                {sessionsQuery.hasNextPage && <Button variant="secondary" className="w-full sm:w-auto" onClick={() => { if (!sessionsQuery.isFetchingNextPage) void sessionsQuery.fetchNextPage(); }} disabled={sessionsQuery.isFetchingNextPage}>{sessionsQuery.isFetchingNextPage ? "Loading…" : sessionsQuery.isFetchNextPageError || sessionsQuery.isError ? "Try again" : "Load more sessions"}</Button>}
              </div>}
            </>}
  </main>;
}
