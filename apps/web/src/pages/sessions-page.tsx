import { FolderOpen, Search, SquareCheck, X } from "lucide-react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { SakuraEmptySprig } from "@/components/brand/sakura-atmosphere";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker } from "@/components/ui/sticker";
import { useCaptureSelectionChrome } from "@/components/shell/capture-selection-mode";
import { CaptureSelectionBar, type CaptureSelectionBarAction } from "@/features/captures/capture-selection-bar";
import { useCaptureSelectionDismiss } from "@/features/captures/use-capture-selection-dismiss";
import { UploadQueue } from "@/features/captures/upload-queue";
import { SessionCard } from "@/features/sessions/session-card";
import { SessionForm } from "@/features/sessions/session-form";
import { deleteSessions, listSessions, setSessionPinned } from "@/features/sessions/session-api";
import { listTermStats } from "@/features/terms/term-api";
import { getReviewProgress } from "@/features/reviews/review-api";
import { useItemSelection } from "@/lib/use-item-selection";
import { markdownToPlainText } from "@/lib/markdown";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate, todayInAppTimeZone } from "@/lib/utils";
import type { CaptureSession } from "@/types/api";

const SEARCH_LIMIT = 50;
const SEARCH_MIN_LENGTH = 2;
const NEW_SESSION_PARAM = "new";

function SessionGridSkeleton() {
  return <div data-sessions-grid className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map(item => <Skeleton key={item} className="h-64 rounded-2xl border-2 border-ink/20" />)}</div>;
}

export function SessionsPage() {
  usePageTitle("Sessions");
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get("q") ?? "";
  const newSessionOpen = params.get(NEW_SESSION_PARAM) === "1";
  const setNewSessionOpen = (open: boolean) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (open) next.set(NEW_SESSION_PARAM, "1");
      else next.delete(NEW_SESSION_PARAM);
      return next;
    }, { replace: !open });
  };
  const [query, setQuery] = useState(urlQuery);
  const [debounced, setDebounced] = useState(urlQuery);
  const searchValue = debounced.trim();
  const canSearch = searchValue.length >= SEARCH_MIN_LENGTH;
  const { selecting, selected, begin, start, toggle, selectAll, clear, cancel } = useItemSelection();
  const [confirmDelete, setConfirmDelete] = useState(false);
  useCaptureSelectionChrome(selecting);
  const dismissSelection = useCaptureSelectionDismiss(selecting, cancel);

  const sessionsQuery = useInfiniteQuery({ queryKey: ["sessions"], queryFn: ({ pageParam }) => listSessions(pageParam ? { cursor: pageParam } : {}), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined });
  // One word a day, chosen deterministically from the date rather than at
  // random on every render. The rail shows it when the measure affords a rail.
  const editionKey = todayInAppTimeZone();
  const wordOfDay = useQuery({
    queryKey: ["word-of-the-day", editionKey],
    queryFn: () => listTermStats({ sort: "random", limit: 1, seed: editionKey }),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const reviewProgress = useQuery({ queryKey: ["review-progress"], queryFn: getReviewProgress, staleTime: 30_000, retry: false });
  const recentTerms = useQuery({
    queryKey: ["terms", "front-page", "recent"],
    queryFn: () => listTermStats({ sort: "recent", limit: 4 }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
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
  const visibleSessions = canSearch ? searchResults : sessions;
  const selectedSessions = visibleSessions.filter(session => selected.includes(session.id));
  const selectedIds = selectedSessions.map(session => session.id);
  const selectedCaptureCount = selectedSessions.reduce((sum, session) => sum + (session.captureCount ?? 0), 0);
  const allVisibleSelected = visibleSessions.length > 0 && visibleSessions.every(session => selected.includes(session.id));
  const pin = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => setSessionPinned(id, pinned),
    onSuccess: async (_session, variables) => {
      await client.invalidateQueries({ queryKey: ["sessions"] });
      toast.success(variables.pinned ? "Session pinned." : "Session unpinned.", { id: "session-pin" });
    },
    onError: error => toast.error(error.message, { id: "session-pin" }),
  });
  const togglePin = (session: CaptureSession) => pin.mutate({ id: session.id, pinned: !session.pinnedAt });
  const deletion = useMutation({
    mutationFn: ({ ids, disposition }: { ids: string[]; disposition: "detach" | "delete" }) => deleteSessions(ids, disposition),
    onSuccess: async (data, { ids }) => {
      cancel();
      setConfirmDelete(false);
      for (const id of ids) client.removeQueries({ queryKey: ["session-detail", id] });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["sessions"] }),
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
        client.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success(data.deletedCount === 1 ? "Session deleted." : `${data.deletedCount} sessions deleted.`);
    },
    onError: error => {
      setConfirmDelete(false);
      toast.error(error.message);
    },
  });
  const selectionActions: CaptureSelectionBarAction[] = visibleSessions.length > 0 ? [{
    key: "select-all",
    label: allVisibleSelected ? "Deselect all" : visibleSessions.length === 1 ? "Select all" : `Select all ${visibleSessions.length}`,
    icon: <SquareCheck strokeWidth={2.25} />,
    onClick: allVisibleSelected ? clear : () => selectAll(visibleSessions.map(session => session.id)),
    disabled: deletion.isPending,
    showWhenEmpty: true,
  }] : [];

  useEffect(() => {
    setQuery(urlQuery);
    setDebounced(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    // A query change changes which sessions are on screen, so a selection made
    // under the old view must not carry over to the new one.
    cancel();
  }, [query, searchValue, cancel]);

  useEffect(() => {
    if (!selecting) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || confirmDelete) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      cancel();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selecting, confirmDelete, cancel]);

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

  const renderCards = (items: CaptureSession[], className = "mt-10") => <div data-sessions-grid className={`${className} grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3`}>
    {items.map((session, index) => <SessionCard key={session.id} session={session} index={index} lead={!canSearch && index === 0} onTogglePin={togglePin} pinPending={pin.isPending && pin.variables?.id === session.id} selecting={selecting} selected={selected.includes(session.id)} onStartSelection={() => start(session.id)} onToggle={() => toggle(session.id)} />)}
  </div>;
  const captureTotal = sessions.reduce((sum, session) => sum + (session.captureCount ?? 0), 0);
  const pinnedTotal = sessions.filter(session => Boolean(session.pinnedAt)).length;
  const mostCaptured = [...sessions].filter(session => (session.captureCount ?? 0) > 0).sort((left, right) => (right.captureCount ?? 0) - (left.captureCount ?? 0)).slice(0, 5);
  const railDate = formatDate(new Date().toISOString(), { dateStyle: "long" });
  const dailyTerm = wordOfDay.data?.terms[0];
  const dailyGloss = dailyTerm
    ? markdownToPlainText(dailyTerm.latestEncounter?.meaningInContext || dailyTerm.latestEncounter?.note || "") || `${dailyTerm.encounterCount} ${dailyTerm.encounterCount === 1 ? "encounter" : "encounters"} in the archive.`
    : "";
  const briefingTerms = (recentTerms.data?.terms ?? []).filter(term => term.termId !== dailyTerm?.termId).slice(0, 3);
  const updatedLabel = formatDate(new Date().toISOString(), { hour: "numeric", minute: "2-digit" });
  const progress = reviewProgress.data;
  // The rail counts only what the infinite query has loaded. A trailing plus
  // keeps the edition honest until the last page arrives.
  const loadedSuffix = sessionsQuery.hasNextPage ? "+" : "";

  return <main data-page="sessions" onClick={dismissSelection} className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-10 md:px-8 md:py-16">
    <header data-page-header className="flex flex-col gap-7 border-b-2 border-ink pb-9 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <div className="broadsheet-page-meta">
          <p className="broadsheet-kicker">Section A · The front page</p>
          <p className="broadsheet-page-date">{railDate} · Page A1 · Updated {updatedLabel}</p>
        </div>
        <h1 className="mt-4 max-w-full text-[clamp(3rem,8vw,7rem)] font-black leading-[0.84] tracking-[-0.055em]">Sessions</h1>
        <p data-page-dek className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground">Keep one episode, chapter, or reading session together. Your Inbox remains the cross-session curation queue.</p>
        <search aria-label="Session search" className="broadsheet-session-search mt-6 block w-full max-w-md space-y-2">
          <Label htmlFor="session-search">Search sessions</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="session-search" className="pl-10 pr-11" autoComplete="off" maxLength={200} placeholder="Book, series, chapter…" value={query} onChange={event => setQuery(event.target.value)} />
            {query && <button type="button" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" aria-label="Clear session search" onClick={clearSearch}><X strokeWidth={2.25} /></button>}
          </div>
          {query.trim().length === 1 && <p className="text-xs leading-relaxed text-muted-foreground">Type one more character to search.</p>}
        </search>
      </div>
      <div className="broadsheet-sessions-actions grid w-full grid-cols-1 gap-3 sm:flex sm:w-auto sm:flex-wrap"><UploadQueue label="Quick upload" /><SessionForm open={newSessionOpen} onOpenChange={setNewSessionOpen} /><Button variant="secondary" title="Select several sessions. You can also hold any session." onClick={() => { if (selecting) cancel(); else begin(); }}>{selecting ? "Cancel selection" : "Select"}</Button></div>
    </header>

    <div className="broadsheet-tempo-rule" aria-hidden="true" />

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
          : !searchQuery.isError && <section className="broadsheet-empty mt-10 grid min-h-64 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="cyan" size="lg" className="mx-auto"><Search size={30} strokeWidth={2.25} /></IconSticker><h2 className="mt-5 text-2xl font-black tracking-tight">No Sessions match “{searchValue}”.</h2><p className="mt-2 text-muted-foreground">Try a session name, source title, or source detail.</p><Button variant="secondary" className="mt-6" onClick={clearSearch}>Clear search</Button></div></section>}
      {searchResults.length === SEARCH_LIMIT && <p className="mt-5 text-sm text-muted-foreground">Showing the first {SEARCH_LIMIT} matches. Refine your search to narrow it down.</p>}
    </section>
      : sessionsQuery.isPending ? <SessionGridSkeleton />
        : sessionsQuery.isError && sessions.length === 0 ? <Alert className="mt-10">{sessionsQuery.error.message}</Alert>
          : sessions.length === 0 ? <section className="sakura-empty broadsheet-empty mt-12 grid min-h-80 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><SakuraEmptySprig /><div className="relative z-10"><IconSticker tone="lime" size="lg" className="mx-auto"><FolderOpen size={30} strokeWidth={2.25} /></IconSticker><h2 className="mt-5 text-3xl font-black">No Sessions yet.</h2><p className="mt-2 text-muted-foreground">Create one for your next film, book, or conversation—or use Quick upload.</p></div></section>
            : <div data-sessions-layout className="mt-10">
              <div data-sessions-main>
                {renderCards(sessions, "")}
                <div ref={sentinel} aria-hidden className="h-px w-full" />
                {(sessionsQuery.hasNextPage || sessionsQuery.isFetchNextPageError || (sessionsQuery.isError && sessions.length > 0)) && <div className="mt-6 flex flex-col items-center gap-3 pt-4 md:mt-8">
                  {(sessionsQuery.isFetchNextPageError || (sessionsQuery.isError && sessions.length > 0)) && <Alert>{sessionsQuery.error.message}</Alert>}
                  {sessionsQuery.hasNextPage && <Button variant="secondary" className="w-full sm:w-auto" onClick={() => { if (!sessionsQuery.isFetchingNextPage) void sessionsQuery.fetchNextPage(); }} disabled={sessionsQuery.isFetchingNextPage}>{sessionsQuery.isFetchingNextPage ? "Loading…" : sessionsQuery.isFetchNextPageError || sessionsQuery.isError ? "Try again" : "Load more sessions"}</Button>}
                </div>}
                <section className="broadsheet-briefing" aria-labelledby="briefing-heading">
                  <h2 id="briefing-heading" className="broadsheet-section-flag">In brief</h2>
                  <div className="broadsheet-briefing-grid">
                    {dailyTerm && <div className="broadsheet-briefing-word">
                      <p className="broadsheet-kicker">Word of the day</p>
                      <h3><Link to={`/terms/${dailyTerm.termId}`}>{dailyTerm.canonicalForm}</Link></h3>
                      {dailyTerm.partOfSpeech && <p className="broadsheet-briefing-pos">{dailyTerm.partOfSpeech}</p>}
                      <p className="broadsheet-briefing-note">{dailyGloss}</p>
                      <Link to={`/terms/${dailyTerm.termId}`} className="broadsheet-briefing-link">Read the entry <span aria-hidden>→</span></Link>
                    </div>}
                    <div>
                      <p className="broadsheet-kicker">The review desk</p>
                      <h3>{progress ? `${progress.eligible} ${progress.eligible === 1 ? "word" : "words"} waiting` : "Keep the archive fresh"}</h3>
                      <p className="broadsheet-briefing-note">{progress ? `${progress.today} of ${progress.goal} reviewed today. ${progress.neverReviewed} never reviewed.` : "A few minutes of recall keeps the words you meet in circulation."}</p>
                      <Link to="/review" className="broadsheet-briefing-link">Start a review <span aria-hidden>→</span></Link>
                    </div>
                    <div>
                      <p className="broadsheet-kicker">The lexicon</p>
                      <h3>Latest entries</h3>
                      {briefingTerms.length > 0
                        ? <ol className="broadsheet-briefing-list">{briefingTerms.map(term => <li key={term.termId}>
                          <Link to={`/terms/${term.termId}`}>{term.canonicalForm}</Link>
                          <span>{term.partOfSpeech}</span>
                        </li>)}</ol>
                        : <p className="broadsheet-briefing-note">New words appear here as you capture them.</p>}
                      <Link to="/terms" className="broadsheet-briefing-link">Browse the lexicon <span aria-hidden>→</span></Link>
                    </div>
                    {mostCaptured.length > 0 && <div className="broadsheet-briefing-most">
                      <p className="broadsheet-kicker">Most captured</p>
                      <h3>Stories with the most words</h3>
                      <ol className="broadsheet-briefing-list">{mostCaptured.map((session, index) => <li key={session.id}>
                        <Link to={`/sessions/${session.id}`}>{session.name || session.sourceTitle || "Untitled session"}</Link>
                        <span>{String(index + 1).padStart(2, "0")} · {session.captureCount ?? 0} captures</span>
                      </li>)}</ol>
                      <Link to="/sessions" className="broadsheet-briefing-link">All sessions <span aria-hidden>→</span></Link>
                    </div>}
                  </div>
                </section>
                <nav className="broadsheet-more" aria-label="More in the paper">
                  <p className="broadsheet-kicker">More in the paper</p>
                  <div>
                    <Link to="/inbox">The inbox <span aria-hidden>→</span></Link>
                    <Link to="/terms">The lexicon <span aria-hidden>→</span></Link>
                    <Link to="/review">Review <span aria-hidden>→</span></Link>
                    <Link to="/stats">The almanac <span aria-hidden>→</span></Link>
                  </div>
                </nav>
              </div>
              <aside className="sessions-rail" aria-label="Edition summary">
                <section>
                  <p className="broadsheet-kicker">The edition</p>
                  <p className="sessions-rail-dateline">{railDate}</p>
                  <dl className="sessions-rail-stats">
                    <div><dt>Sessions</dt><dd>{sessions.length}{loadedSuffix}</dd></div>
                    <div><dt>Captures</dt><dd>{captureTotal}{loadedSuffix}</dd></div>
                    <div><dt>Pinned</dt><dd>{pinnedTotal}{loadedSuffix}</dd></div>
                  </dl>
                </section>
                {mostCaptured.length > 0 && <section>
                  <p className="broadsheet-kicker">Most captured</p>
                  <h2>Stories with the most words</h2>
                  <ol className="sessions-rail-list">
                    {mostCaptured.map(session => <li key={session.id}>
                      <Link to={`/sessions/${session.id}`} className="min-w-0 break-words hover:text-foreground">{session.name || session.sourceTitle || "Untitled session"}</Link>
                    </li>)}
                  </ol>
                </section>}
                {dailyTerm && <section className="sessions-word">
                  <p className="broadsheet-kicker">Word of the day</p>
                  <h2><Link to={`/terms/${dailyTerm.termId}`}>{dailyTerm.canonicalForm}</Link></h2>
                  {dailyTerm.partOfSpeech && <p className="sessions-word-pos">{dailyTerm.partOfSpeech}</p>}
                  <p className="sessions-word-gloss">{dailyGloss}</p>
                  <Link to={`/terms/${dailyTerm.termId}`} className="sessions-word-link">Read the entry <span aria-hidden>→</span></Link>
                </section>}
                <section>
                  <p className="broadsheet-kicker">Inside</p>
                  <h2>The rest of the paper</h2>
                  <ul className="sessions-rail-links">
                    <li><Link to="/inbox">Inbox</Link></li>
                    <li><Link to="/terms">Terms</Link></li>
                    <li><Link to="/review">Review</Link></li>
                    <li><Link to="/stats">Stats</Link></li>
                  </ul>
                </section>
              </aside>
            </div>}
    {selecting && <div aria-hidden className="h-16 md:h-24" />}
    {selecting && <CaptureSelectionBar count={selectedIds.length} pending={deletion.isPending} onDelete={() => setConfirmDelete(true)} onCancel={cancel} actions={selectionActions} itemNoun={{ singular: "session", plural: "sessions" }} selectionLabel="Session selection" emptyLabel="Tap sessions to select" />}
    <AlertDialog open={confirmDelete} onOpenChange={open => { if (!deletion.isPending) setConfirmDelete(open); }}>
      <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:w-[min(620px,calc(100%-2rem))]">
        <AlertDialogHeader className="space-y-3">
          <AlertDialogTitle>{selectedIds.length === 1 ? "Delete this session?" : `Delete ${selectedIds.length} sessions?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {selectedIds.length === 1 ? "1 session" : `${selectedIds.length} sessions`} with {selectedCaptureCount} {selectedCaptureCount === 1 ? "capture" : "captures"} selected. Keep captures as loose captures and preserve effective source metadata, or permanently delete the sessions and every capture inside them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-8 flex-col gap-4 sm:flex-row">
          <AlertDialogCancel className="w-full sm:w-auto sm:flex-1" disabled={deletion.isPending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="secondary" className="w-full sm:w-auto sm:flex-1" disabled={deletion.isPending || selectedIds.length === 0} onClick={() => deletion.mutate({ ids: selectedIds, disposition: "detach" })}>Keep captures</Button>
          <Button type="button" variant="destructive" className="w-full sm:w-auto sm:flex-1" disabled={deletion.isPending || selectedIds.length === 0} onClick={() => deletion.mutate({ ids: selectedIds, disposition: "delete" })}>Delete everything</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </main>;
}
