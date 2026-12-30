import { ArrowLeft, Bookmark, BookOpenText, CirclePlay, SquareCheck, Ellipsis, Eye, Image, LinkBroken, Pencil, LayersPlus, Trash } from "lucide-react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deleteCaptures, getCaptureCounts, listSessionCaptures, requestCaptureFrames, setCaptureSession, uniqueCaptures, type CaptureSort } from "@/features/captures/capture-api";
import { CaptureSearchField } from "@/features/captures/capture-search-field";
import { CaptureSortControl } from "@/features/captures/capture-sort-control";
import { CaptureSelectionBar, type CaptureSelectionBarAction } from "@/features/captures/capture-selection-bar";
import { planCaptureSelectionMerge } from "@/features/captures/capture-selection-merge";
import { CaptureTile } from "@/features/captures/capture-tile";
import { MomentPreviewProvider } from "@/features/captures/moment-preview-context";
import { MergeSelectionDialog } from "@/features/captures/merge-selection-dialog";
import { TextCaptureDialog } from "@/features/captures/text-capture-dialog";
import { useCaptureListAnchor } from "@/features/captures/use-capture-list-anchor";
import { useCaptureSearch } from "@/features/captures/use-capture-search";
import { useCaptureSelection } from "@/features/captures/use-capture-selection";
import { useCaptureSelectionDismiss } from "@/features/captures/use-capture-selection-dismiss";
import { useMoveCaptureToInProgress } from "@/features/captures/use-move-capture-to-in-progress";
import { useCaptureSelectionChrome } from "@/components/shell/capture-selection-mode";
import { UploadQueue } from "@/features/captures/upload-queue";
import { YouTubeMomentThumbnail } from "@/features/captures/moment-thumbnail";
import { AlsoRead } from "@/features/broadsheet/also-read";
import { ArticleRail, ArticleRailSection } from "@/features/broadsheet/article-rail";
import { ArticleSummary } from "@/features/broadsheet/article-summary";
import { ArticleToolbar } from "@/features/broadsheet/article-toolbar";
import { useBroadsheetRailData } from "@/features/broadsheet/use-broadsheet-rail-data";
import { deleteSession, getSession, setSessionPinned } from "@/features/sessions/session-api";
import { sessionSourceParts, sessionYouTubeVideoId } from "@/features/sessions/session-display";
import { SessionEditDialog } from "@/features/sessions/session-edit-dialog";
import { SubtitleImportProgress } from "@/features/subtitle-imports/subtitle-import-progress";
import { VideoImportDialog } from "@/features/video-imports/video-import-dialog";
import { VideoImportProgress } from "@/features/video-imports/video-import-progress";
import { stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { usePageTitle } from "@/lib/use-page-title";
import { ArticleListenButton } from "@/features/speech/article-listen-button";
import { ReadAloudPassage, SpokenText } from "@/features/speech/read-aloud-passage";
import { joinSpokenParts } from "@/features/speech/speech-text";
import { ArticleShare } from "@/features/share/article-share";
import { estimateReadingMinutes } from "@/lib/reading-time";
import { formatBylineDate, formatDate } from "@/lib/utils";
import type { CaptureStatus } from "@/types/api";

type CaptureFilter = "all" | CaptureStatus;

const CAPTURE_FILTERS: Array<{ value: CaptureFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "inbox", label: "Inbox" },
  { value: "in_progress", label: "In progress" },
  { value: "curated", label: "Curated" },
  { value: "archived", label: "Archived" },
];

const CAPTURE_FILTER_LABELS: Record<CaptureFilter, string> = {
  all: "All captures",
  inbox: "Inbox captures",
  in_progress: "In progress captures",
  curated: "Curated captures",
  archived: "Archived captures",
};

const CAPTURE_FILTER_EMPTY: Record<CaptureFilter, string> = {
  all: "No captures in this Session.",
  inbox: "No inbox captures in this Session.",
  in_progress: "No in progress captures in this Session.",
  curated: "No curated captures in this Session.",
  archived: "No archived captures in this Session.",
};

function hasQueuedFrames(pages: Array<{ captures: Array<{ kind: string; frameStatus?: string | null }> }> | undefined): boolean {
  return pages?.some(page => page.captures.some(capture =>
    capture.kind === "moment" && (capture.frameStatus === "queued" || capture.frameStatus === "processing")
  )) ?? false;
}

export function SessionPage() {
  const { sessionId = "" } = useParams();
  // Leaving the grid or opening another Session removes the only visible
  // looping control, so the reader must not keep talking from a page the owner
  // can no longer see.
  useEffect(() => () => stopLoopingSpeech(), [sessionId]);
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get("status");
  const filter: CaptureFilter = rawStatus === "inbox" || rawStatus === "in_progress" || rawStatus === "curated" || rawStatus === "archived" ? rawStatus : "all";
  const rawSort = params.get("sort");
  const sort: CaptureSort = rawSort === "oldest" || rawSort === "newest" || rawSort === "random" ? rawSort : "default";
  const rawSeed = params.get("seed")?.trim();
  const seed = sort === "random" ? rawSeed || undefined : undefined;
  const captureSearch = useCaptureSearch();
  const searchValue = captureSearch.search;
  const { ref: captureListRef, returnToAnchor: returnToCaptureList } = useCaptureListAnchor<HTMLHeadingElement>();
  const { selecting, selected, begin, start, toggle, selectAll, clear, cancel } = useCaptureSelection();
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  useCaptureSelectionChrome(selecting);
  const dismissSelection = useCaptureSelectionDismiss(selecting, cancel);
  const session = useQuery({ queryKey: ["session-detail", sessionId], queryFn: () => getSession(sessionId), enabled: Boolean(sessionId) });
  usePageTitle(session.data ? sessionSourceParts(session.data.session).heading || "Session" : "Session");
  const rail = useBroadsheetRailData(sessionId);
  const counts = useQuery({ queryKey: ["capture-counts", "session", sessionId, searchValue], queryFn: () => getCaptureCounts({ captureSessionId: sessionId, ...(searchValue ? { query: searchValue } : {}) }), enabled: Boolean(sessionId), staleTime: 30_000 });
  const captures = useInfiniteQuery({ queryKey: ["captures", "session", sessionId, filter, sort, seed ?? "", searchValue], queryFn: ({ pageParam }) => listSessionCaptures({ sessionId, status: filter, sort, ...(seed ? { seed } : {}), ...(searchValue ? { query: searchValue } : {}), ...(pageParam ? { cursor: pageParam } : {}) }), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined, enabled: Boolean(sessionId), placeholderData: keepPreviousData, refetchInterval: query => hasQueuedFrames(query.state.data?.pages) ? 5_000 : false });
  const refresh = async () => Promise.all([client.invalidateQueries({ queryKey: ["captures"] }), client.invalidateQueries({ queryKey: ["capture-counts"] }), client.invalidateQueries({ queryKey: ["sessions"] }), client.invalidateQueries({ queryKey: ["session-detail", sessionId] }), client.invalidateQueries({ queryKey: ["stats-activity"] })]);
  const remove = useMutation({ mutationFn: (disposition: "detach" | "delete") => deleteSession(sessionId, disposition), onSuccess: async () => { await Promise.all([client.invalidateQueries({ queryKey: ["sessions"] }), client.invalidateQueries({ queryKey: ["stats-activity"] })]); toast.success("Session deleted."); await navigate("/sessions"); } });
  const pin = useMutation({
    mutationFn: (pinned: boolean) => setSessionPinned(sessionId, pinned),
    onSuccess: async data => {
      client.setQueryData(["session-detail", sessionId], data);
      await client.invalidateQueries({ queryKey: ["sessions"] });
      toast.success(data.session.pinnedAt ? "Saved to pinned sessions." : "Removed from pinned sessions.");
    },
    onError: error => toast.error(error.message),
  });
  const bulkDelete = useMutation({ mutationFn: () => deleteCaptures(selected), onSuccess: async data => { cancel(); setConfirmBulkDelete(false); await refresh(); returnToCaptureList(); toast.success(data.deletedCount === 1 ? "Capture deleted." : `${data.deletedCount} captures deleted.`); }, onError: error => toast.error(error.message) });
  const detach = useMutation({ mutationFn: () => setCaptureSession(selected, null, "preserve_current"), onSuccess: async () => { cancel(); await refresh(); returnToCaptureList(); toast.success("Selected captures detached."); }, onError: error => toast.error(error.message) });
  const items = uniqueCaptures(captures.data?.pages.flatMap(page => page.captures) ?? []);
  const selectedCaptures = items.filter(item => selected.includes(item.id));
  const selectedMoments = selectedCaptures.filter(item => item.kind === "moment");
  const mergeEligibility = planCaptureSelectionMerge(selectedCaptures);
  const mergePlan = mergeEligibility.plan;
  const mergeHint = selected.length >= 2 ? mergeEligibility.reason : null;
  const moveCandidate = selectedCaptures.length === 1 && selectedCaptures[0]!.status !== "in_progress" ? selectedCaptures[0]! : null;
  const moveToInProgress = useMoveCaptureToInProgress(() => {
    cancel();
    returnToCaptureList();
  });
  const allLoadedSelected = items.length > 0 && items.every(item => selected.includes(item.id));
  const frameRequests = useMutation({
    mutationFn: () => requestCaptureFrames(selectedMoments.map(item => item.id)),
    onSuccess: async data => {
      cancel();
      await refresh();
      toast.success(
        data.requestedCount === 0
          ? "Those moments already have a frame queued or rendered."
          : `${data.requestedCount} still frame${data.requestedCount === 1 ? "" : "s"} queued. The video worker will render them.`,
      );
    },
    onError: error => toast.error(error.message),
  });
  // Merge stays first so the action order is identical on Inbox and Session.
  const mergeAvailable = mergePlan !== null;
  useEffect(() => {
    // A refetch can remove a source while the dialog is open. Close it instead
    // of leaving the page primed to reopen the dialog on a later selection.
    if (!mergeAvailable) setMergeOpen(false);
  }, [mergeAvailable]);
  const selectionActions: CaptureSelectionBarAction[] = [
    ...(mergePlan ? [{
      key: "merge",
      label: "Merge",
      icon: <LayersPlus strokeWidth={2.25} />,
      onClick: () => setMergeOpen(true),
      disabled: bulkDelete.isPending || detach.isPending || frameRequests.isPending || moveToInProgress.isPending,
    }] : []),
    ...(moveCandidate ? [{
      key: "in-progress",
      label: "In progress",
      icon: <CirclePlay strokeWidth={2.25} />,
      onClick: () => moveToInProgress.mutate(moveCandidate),
      disabled: moveToInProgress.isPending || bulkDelete.isPending || detach.isPending || frameRequests.isPending,
      pending: moveToInProgress.isPending,
      pendingLabel: "Moving…",
    }] : []),
    ...(selectedMoments.length > 0 ? [{
      key: "frames",
      label: "Generate stills",
      icon: <Image strokeWidth={2.25} />,
      onClick: () => frameRequests.mutate(),
      disabled: frameRequests.isPending || bulkDelete.isPending || detach.isPending || moveToInProgress.isPending,
      pending: frameRequests.isPending,
      pendingLabel: "Queueing…",
    }] : []),
    ...(selected.length > 0 ? [{
      key: "detach",
      label: "Detach",
      icon: <LinkBroken strokeWidth={2.25} />,
      onClick: () => detach.mutate(),
      disabled: detach.isPending || bulkDelete.isPending || frameRequests.isPending || moveToInProgress.isPending,
      pending: detach.isPending,
      pendingLabel: "Detaching…",
    }] : []),
    ...(items.length > 0 ? [{
      key: "select-all",
      label: allLoadedSelected ? "Deselect all" : items.length === 1 ? "Select all" : `Select all ${items.length}`,
      icon: <SquareCheck strokeWidth={2.25} />,
      onClick: allLoadedSelected ? clear : () => selectAll(items.map(item => item.id)),
      disabled: bulkDelete.isPending || detach.isPending || frameRequests.isPending || moveToInProgress.isPending,
      showWhenEmpty: true,
    }] : []),
  ];
  useEffect(() => {
    if (sort === "random" && !seed && sessionId) {
      const next = new URLSearchParams(params);
      next.set("seed", crypto.randomUUID());
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, seed, sessionId]);
  useEffect(() => {
    // A filter swap, a new context search, or a session change replaces the
    // visible rows, so never carry a selection into a view where those
    // captures may not be shown.
    cancel();
  }, [filter, sessionId, searchValue, cancel]);

  if (session.isPending) return <main className="mx-auto max-w-7xl p-8"><Skeleton className="h-72" /></main>;
  if (session.isError) return <main className="mx-auto max-w-3xl p-8"><Alert>{session.error.message}</Alert></main>;
  const value = session.data.session;
  const source = sessionSourceParts(value);
  const heading = source.heading || "Untitled Session";
  const meta = [source.sourceType, source.sourceTitle, source.detail].filter(Boolean).join(" · ") || (source.synopsis ? "" : "Metadata can be added later");
  const bylineDate = formatBylineDate(value.encounteredAt || value.createdAt);
  const editionDate = formatDate(value.encounteredAt || value.createdAt, { dateStyle: "long" });
  const updatedLabel = value.updatedAt ? formatDate(value.updatedAt, { hour: "numeric", minute: "2-digit" }) : null;
  const listen = joinSpokenParts([source.synopsis, meta]);
  const listenText = listen.text;
  const readingMinutes = estimateReadingMinutes(listenText);
  const sourceLabel = [source.sourceType, source.sourceTitle, source.detail].filter(Boolean).join(" · ") || "your archive";
  const videoId = sessionYouTubeVideoId(value);
  const heroCaption = source.sourceTitle || source.detail || "YouTube still";
  const captureCount = value.captureCount ?? 0;
  const rawSearch = captureSearch.query.trim();
  const withSearch = (next: URLSearchParams) => {
    if (rawSearch) next.set("q", rawSearch);
    return next;
  };
  const withSort = (next: URLSearchParams) => {
    if (sort !== "default") next.set("sort", sort);
    if (sort === "random" && seed) next.set("seed", seed);
    return next;
  };
  const setFilter = (next: CaptureFilter) => {
    cancel();
    const params = new URLSearchParams();
    if (next !== "all") params.set("status", next);
    setParams(withSearch(withSort(params)));
  };
  const setSort = (next: CaptureSort) => {
    const params = new URLSearchParams();
    if (filter !== "all") params.set("status", filter);
    if (next !== "default") params.set("sort", next);
    if (next === "random") params.set("seed", crypto.randomUUID());
    setParams(withSearch(params));
  };
  const reshuffle = () => {
    const params = new URLSearchParams();
    if (filter !== "all") params.set("status", filter);
    params.set("sort", "random");
    params.set("seed", crypto.randomUUID());
    setParams(withSearch(params));
  };
  const countFor = (status: CaptureFilter): number | null => {
    if (!counts.data) return null;
    if (status === "all") return counts.data.total;
    return counts.data.byStatus[status] ?? 0;
  };
  const searchBusy = captureSearch.active && (captureSearch.busy || captures.isFetching || counts.isFetching);
  const searchCount = searchValue ? countFor(filter) : null;
  const searchSummary = searchValue && searchCount !== null ? `${searchCount} ${searchCount === 1 ? "match" : "matches"} for “${searchValue}”` : undefined;
  const tileSearch = `?from=session&sessionId=${sessionId}${filter !== "all" ? `&status=${filter}` : ""}${sort !== "default" ? `&sort=${sort}` : ""}${seed ? `&seed=${encodeURIComponent(seed)}` : ""}${searchValue ? `&q=${encodeURIComponent(searchValue)}` : ""}`;

  return <ReadAloudPassage text={listenText}><main data-page="session" onClick={dismissSelection} className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-10 md:px-8 md:py-16">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="broadsheet-backlink"><Button asChild variant="ghost"><Link to="/sessions"><ArrowLeft /> Sessions</Link></Button></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="broadsheet-hide flex items-center gap-2">
          <SessionEditDialog session={value} />
          <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}><Trash /> Delete Session</Button>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="broadsheet-overflow" aria-label="More session actions"><Ellipsis strokeWidth={2.25} /> More</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil aria-hidden /> Edit session</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={() => setDeleteOpen(true)}><Trash aria-hidden /> Delete session</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <SessionEditDialog session={value} trigger={null} open={editOpen} onOpenChange={setEditOpen} />
        <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:w-[min(620px,calc(100%-2rem))]">
            <AlertDialogHeader className="space-y-3">
              <AlertDialogTitle>What should happen to the captures?</AlertDialogTitle>
              <AlertDialogDescription>Keep them as loose captures and preserve effective source metadata, or permanently delete the Session and every capture inside it.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="mt-8 flex-col gap-4 sm:flex-row">
              <AlertDialogCancel className="w-full sm:w-auto sm:flex-1">Cancel</AlertDialogCancel>
              <Button className="w-full sm:w-auto sm:flex-1" variant="secondary" onClick={() => remove.mutate("detach")}>Keep captures</Button>
              <AlertDialogAction className="w-full sm:w-auto sm:flex-1" onClick={() => remove.mutate("delete")}>Delete everything</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
    <header data-page-header className="mt-6 border-b-2 border-ink pb-8 md:pb-9">
      <div className="broadsheet-page-meta">
        <p className="broadsheet-kicker">Section A · Sessions</p>
        <p className="broadsheet-page-date">{editionDate} · Page A2{updatedLabel ? ` · Updated ${updatedLabel}` : ""}</p>
      </div>
      <p className="broadsheet-kicker mt-1">{source.sourceType || "Session"}</p>
      <h1 className="mt-4 max-w-full break-words text-balance text-[clamp(2.5rem,7vw,5rem)] font-black leading-[0.92] tracking-[-0.045em] [overflow-wrap:anywhere]">{heading}</h1>
      <div className="mt-5 max-w-[58ch]">
        {meta && <p className="session-source-meta break-words font-mono text-xs uppercase tracking-wider text-muted-foreground"><SpokenText text={meta} start={listen.parts[1]?.start ?? 0} /></p>}
        {source.synopsis && <p data-page-dek className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base"><SpokenText text={source.synopsis} start={listen.parts[0]?.start ?? 0} /></p>}
      </div>
      <div className="broadsheet-byline-block" id="article-byline">
        <div>
          <p className="broadsheet-byline"><span className="broadsheet-byline-label">By </span><strong>The Sessions Desk</strong></p>
          <p className="broadsheet-byline-meta">{bylineDate}{readingMinutes > 0 ? ` · ${readingMinutes} min read` : ""}{updatedLabel ? ` · Updated ${updatedLabel}` : ""}</p>
        </div>
      </div>
      <p className="broadsheet-source-line">Source: {sourceLabel}</p>
      <ArticleSummary items={[
        { label: "The source", value: sourceLabel },
        { label: "The record", value: `${captureCount} ${captureCount === 1 ? "capture" : "captures"} in this session` },
      ]} />
      <AlsoRead to={`/sessions/${value.id}/terms`}>The words filed under this session</AlsoRead>
      <div className="broadsheet-article-tools">
        <ArticleListenButton text={listenText} />
        <ArticleShare title={heading} />
        <button type="button" className="broadsheet-save" onClick={() => pin.mutate(!value.pinnedAt)} aria-pressed={Boolean(value.pinnedAt)} disabled={pin.isPending}>
          <Bookmark fill={value.pinnedAt ? "currentColor" : "none"} aria-hidden /> {value.pinnedAt ? "Saved" : "Save"}
        </button>
      </div>
      {videoId && <figure className="broadsheet-article-hero">
        <YouTubeMomentThumbnail moment={{ videoId }} quality="maxresdefault" loading="eager" fetchPriority="high" className="broadsheet-article-hero-image" />
        <figcaption>
          <span className="line-clamp-2">{heroCaption}</span>
          <span className="broadsheet-credit">Credit: YouTube</span>
        </figcaption>
      </figure>}
      <div className="broadsheet-session-actions mt-6 grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
        <Button asChild><Link to={`/review?session=${value.id}`}><Eye strokeWidth={2.25} /> Review Session</Link></Button>
        <Button asChild variant="secondary"><Link to={`/sessions/${value.id}/terms`}><BookOpenText strokeWidth={2.25} /> Terms</Link></Button>
        <UploadQueue captureSessionId={sessionId} variant="secondary" />
        <VideoImportDialog captureSessionId={sessionId} />
        <TextCaptureDialog captureSessionId={sessionId} />
      </div>
    </header>
    <ArticleRail>
      <ArticleRailSection kicker="Article tools">
        <div className="broadsheet-article-tools broadsheet-rail-tools">
          <ArticleListenButton text={listenText} />
          <ArticleShare title={heading} />
          <button type="button" className="broadsheet-save" onClick={() => pin.mutate(!value.pinnedAt)} aria-pressed={Boolean(value.pinnedAt)} disabled={pin.isPending}>
            <Bookmark fill={value.pinnedAt ? "currentColor" : "none"} aria-hidden /> {value.pinnedAt ? "Saved" : "Save"}
          </button>
        </div>
      </ArticleRailSection>
      <ArticleRailSection kicker="More in Sessions" title="The rest of the desk">
        <ul className="sessions-rail-links">
          <li><Link to="/sessions">All sessions</Link></li>
          <li><Link to={`/sessions/${value.id}/terms`}>Session terms</Link></li>
          <li><Link to={`/review?session=${value.id}`}>Review this session</Link></li>
          <li><Link to="/stats">The Almanac</Link></li>
        </ul>
      </ArticleRailSection>
      {rail.mostCaptured.length > 0 && <ArticleRailSection kicker="Most captured" title="Stories with the most words">
        <ol className="sessions-rail-list">
          {rail.mostCaptured.map(captured => <li key={captured.id}>
            <Link to={`/sessions/${captured.id}`}>{captured.name || captured.sourceTitle || "Untitled session"}</Link>
          </li>)}
        </ol>
      </ArticleRailSection>}
      {rail.dailyTerm && <ArticleRailSection kicker="Word of the day">
        <h2><Link to={`/terms/${rail.dailyTerm.termId}`}>{rail.dailyTerm.canonicalForm}</Link></h2>
        {rail.dailyTerm.partOfSpeech && <p className="sessions-word-pos">{rail.dailyTerm.partOfSpeech}</p>}
        <p className="sessions-word-gloss">{rail.dailyGloss}</p>
        <Link to={`/terms/${rail.dailyTerm.termId}`} className="sessions-word-link">Read the entry <span aria-hidden>→</span></Link>
      </ArticleRailSection>}
      <ArticleRailSection kicker="Inside" title="The rest of the paper">
        <ul className="sessions-rail-links">
          <li><Link to="/inbox">The Inbox</Link></li>
          <li><Link to="/terms">The Lexicon</Link></li>
          <li><Link to="/review">The Review Desk</Link></li>
          <li><Link to="/sessions">Front page</Link></li>
        </ul>
      </ArticleRailSection>
    </ArticleRail>
    <SubtitleImportProgress captureSessionId={sessionId} />
    <VideoImportProgress captureSessionId={sessionId} />
    <section className="mt-10">
      <search aria-label="Search and filter captures" className="block">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 ref={captureListRef} tabIndex={-1} className="text-2xl font-black outline-none">{CAPTURE_FILTER_LABELS[filter]} <Badge>{items.length} loaded</Badge></h2><div className="flex flex-wrap items-center gap-2"><CaptureSortControl sort={sort} onSortChange={setSort} onReshuffle={reshuffle} /><Button variant="secondary" title="Select several captures. You can also hold any capture." onClick={() => { if (selecting) cancel(); else begin(); }}>{selecting ? "Cancel selection" : "Select"}</Button></div></div>
      <CaptureSearchField id="session-capture-search" className="mt-5 w-full max-w-md" query={captureSearch.query} onQueryChange={captureSearch.setQuery} onClear={captureSearch.clear} busy={searchBusy} {...(searchSummary ? { summary: searchSummary } : {})} />
      <Tabs value={filter} onValueChange={value => setFilter(value as CaptureFilter)} className="mt-4 block">
        <TabsList className="flex w-full sm:inline-flex sm:w-auto" aria-label="Filter captures by status">
          {CAPTURE_FILTERS.map(option => {
            const count = countFor(option.value);
            const toneClass = option.value === "inbox" ? "data-[state=active]:bg-sticker-pink" : option.value === "in_progress" ? "data-[state=active]:bg-sticker-yellow" : option.value === "curated" ? "data-[state=active]:bg-sticker-lime" : option.value === "archived" ? "data-[state=active]:bg-sticker-purple" : "";
            return <TabsTrigger key={option.value} value={option.value} className={`flex-1 whitespace-nowrap sm:flex-none ${toneClass}`}>{option.label}{count !== null ? ` · ${count}` : ""}</TabsTrigger>;
          })}
        </TabsList>
      </Tabs>
      </search>
      {captures.isPending ? <div data-capture-grid className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{[1, 2, 3, 4, 5, 6, 7, 8].map(item => <Skeleton key={item} className="aspect-[16/10] rounded-2xl border-2 border-ink/20" />)}</div>
        : captures.isError ? <Alert className="mt-6">{captures.error.message}</Alert>
          : items.length === 0 ? <div className="broadsheet-empty mt-6 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-16 text-center text-muted-foreground">
            <p>{searchValue ? `No captures match “${searchValue}” in this Session.` : CAPTURE_FILTER_EMPTY[filter]}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {searchValue && <Button variant="secondary" onClick={captureSearch.clear}>Clear search</Button>}
              {filter !== "all" && <Button variant="secondary" onClick={() => setFilter("all")}>Show all captures</Button>}
            </div>
          </div>
            : <MomentPreviewProvider><div data-capture-grid className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map(capture => <CaptureTile key={capture.id} capture={capture} selecting={selecting} selected={selected.includes(capture.id)} dimUnselected={selected.length > 0} search={tileSearch} onStartSelection={() => start(capture.id)} onToggle={() => toggle(capture.id)} showSession={false} />)}</div></MomentPreviewProvider>}
      {captures.hasNextPage && <Button className="mt-8" variant="secondary" disabled={captures.isFetchingNextPage} onClick={() => { if (!captures.isFetchingNextPage) void captures.fetchNextPage(); }}>{captures.isFetchingNextPage ? "Loading…" : "Load more"}</Button>}
    </section>
    <p className="broadsheet-inprint">A version of this story appears in print on {editionDate}, Section A, Page 2, with the headline: “{heading}”. Set in Newsreader and Libre Franklin; brought to you by the Wordkeep desk.</p>
    <nav className="broadsheet-more" aria-label="More in Sessions">
      <p className="broadsheet-kicker">More in Sessions</p>
      <div>
        <Link to="/sessions">All sessions <span aria-hidden>→</span></Link>
        <Link to={`/sessions/${value.id}/terms`}>Session terms <span aria-hidden>→</span></Link>
        <Link to={`/review?session=${value.id}`}>Review this session <span aria-hidden>→</span></Link>
      </div>
    </nav>
    {selecting && <div aria-hidden className="h-16 md:h-24" />}
    {selecting && <CaptureSelectionBar count={selected.length} pending={bulkDelete.isPending || detach.isPending || frameRequests.isPending || moveToInProgress.isPending} onDelete={() => setConfirmBulkDelete(true)} onCancel={cancel} actions={selectionActions} hint={mergeHint} />}
    {mergeOpen && mergePlan && <MergeSelectionDialog open onOpenChange={setMergeOpen} plan={mergePlan} onMerged={cancel} />}
    <ArticleToolbar title={heading} listenText={listenText} pinned={Boolean(value.pinnedAt)} pinPending={pin.isPending} onTogglePin={() => pin.mutate(!value.pinnedAt)} />
    <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{selected.length === 1 ? "Permanently delete this capture?" : `Permanently delete ${selected.length} captures?`}</AlertDialogTitle><AlertDialogDescription>{selected.length === 1 ? "Its media, metadata, and linked encounters will be removed. Canonical terms remain." : "Their media, metadata, and linked encounters will be removed. Canonical terms remain."}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={bulkDelete.isPending} onClick={() => bulkDelete.mutate()}>Delete permanently</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main></ReadAloudPassage>;
}
