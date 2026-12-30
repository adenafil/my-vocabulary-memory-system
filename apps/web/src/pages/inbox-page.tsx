import { CirclePlay, SquareCheck, Search, LayersPlus, Inbox, Image } from "lucide-react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker } from "@/components/ui/sticker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deleteCaptures, getCaptureCounts, listCaptures, requestCaptureFrames, uniqueCaptures, type CaptureSort } from "@/features/captures/capture-api";
import { ApiError } from "@/lib/api-client";
import { usePageTitle } from "@/lib/use-page-title";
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
import { SubtitleImportProgress } from "@/features/subtitle-imports/subtitle-import-progress";
import { VideoImportDialog } from "@/features/video-imports/video-import-dialog";
import { VideoImportProgress } from "@/features/video-imports/video-import-progress";
import { isNetworkError, useOnlineStatus } from "@/features/pwa/use-online-status";
import { stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { formatDate } from "@/lib/utils";
import type { CaptureStatus } from "@/types/api";

const statuses: Array<{ value: CaptureStatus; label: string }> = [{ value: "inbox", label: "Inbox" }, { value: "in_progress", label: "In progress" }, { value: "curated", label: "Curated" }, { value: "archived", label: "Archived" }];

type SavedPosition = { captureId: string; scrollY: number };
const positionKey = (value: CaptureStatus, sort: CaptureSort, query: string) => `wordkeep:inbox-position:${value}:${sort}:${query}`;

function saveInboxPosition(value: CaptureStatus, sort: CaptureSort, query: string, captureId: string) {
  try { window.sessionStorage.setItem(positionKey(value, sort, query), JSON.stringify({ captureId, scrollY: window.scrollY } satisfies SavedPosition)); }
  catch { /* private mode: skip position recall */ }
}

function readInboxPosition(value: CaptureStatus, sort: CaptureSort, query: string): SavedPosition | null {
  try {
    const raw = window.sessionStorage.getItem(positionKey(value, sort, query));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPosition>;
    return typeof parsed.captureId === "string" && typeof parsed.scrollY === "number" ? { captureId: parsed.captureId, scrollY: parsed.scrollY } : null;
  } catch { return null; }
}

const captureSorts: ReadonlyArray<CaptureSort> = ["default", "oldest", "newest", "random"];

function isListChangedError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "CAPTURE_LIST_CHANGED";
}

function hasQueuedFrames(pages: Array<{ captures: Array<{ kind: string; frameStatus?: string | null }> }> | undefined): boolean {
  return pages?.some(page => page.captures.some(capture =>
    capture.kind === "moment" && (capture.frameStatus === "queued" || capture.frameStatus === "processing")
  )) ?? false;
}

export function InboxPage() {
  usePageTitle("Inbox");
  // Leaving the grid removes the only visible looping control, so the reader
  // must not keep talking from a page the owner can no longer see.
  useEffect(() => () => stopLoopingSpeech(), []);
  const [params, setParams] = useSearchParams();
  const captureSearch = useCaptureSearch();
  const searchValue = captureSearch.search;
  const { ref: captureListRef, returnToAnchor: returnToCaptureList } = useCaptureListAnchor<HTMLDivElement>();
  const { selecting, selected, begin, start, toggle, selectAll, clear, cancel } = useCaptureSelection();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const client = useQueryClient();
  useCaptureSelectionChrome(selecting);
  const dismissSelection = useCaptureSelectionDismiss(selecting, cancel);
  const online = useOnlineStatus();
  const rawStatus = params.get("status");
  const status: CaptureStatus = statuses.some(item => item.value === rawStatus) ? rawStatus as CaptureStatus : "inbox";
  const rawSort = params.get("sort");
  const sort: CaptureSort = captureSorts.includes(rawSort as CaptureSort) ? rawSort as CaptureSort : "default";
  const rawSeed = params.get("seed")?.trim();
  const seed = sort === "random" ? rawSeed || undefined : undefined;
  const captures = useInfiniteQuery({ queryKey: ["captures", status, sort, seed ?? "", searchValue], queryFn: ({ pageParam }) => listCaptures({ status, sort, ...(seed ? { seed } : {}), ...(searchValue ? { query: searchValue } : {}), ...(pageParam ? { cursor: pageParam } : {}) }), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined, placeholderData: keepPreviousData, refetchInterval: query => hasQueuedFrames(query.state.data?.pages) ? 5_000 : false });
  const items = uniqueCaptures(captures.data?.pages.flatMap(page => page.captures) ?? []);
  const counts = useQuery({ queryKey: ["capture-counts", searchValue], queryFn: () => getCaptureCounts(searchValue ? { query: searchValue } : undefined), staleTime: 30_000 });
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const restoredFor = useRef<string | null>(null);
  const restoreKey = `${status}:${sort}:${searchValue}`;
  useEffect(() => {
    if (seed === undefined && sort === "random") {
      const next = new URLSearchParams(params);
      next.set("seed", crypto.randomUUID());
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, seed]);
  useEffect(() => {
    // A status tab swap or a new context search changes which rows are on
    // screen, so a selection made under the old view must not survive.
    cancel();
  }, [status, searchValue, cancel]);
  const setStatus = (value: string) => {
    cancel();
    const next = new URLSearchParams();
    if (value !== "inbox") next.set("status", value);
    if (sort !== "default") next.set("sort", sort);
    if (sort === "random" && seed) next.set("seed", seed);
    if (captureSearch.query.trim()) next.set("q", captureSearch.query.trim());
    setParams(next);
  };
  const setSort = (value: CaptureSort) => {
    const next = new URLSearchParams(params);
    if (value === "default") { next.delete("sort"); next.delete("seed"); }
    else if (value === "random") { next.set("sort", "random"); next.set("seed", crypto.randomUUID()); }
    else { next.set("sort", value); next.delete("seed"); }
    if (captureSearch.query.trim()) next.set("q", captureSearch.query.trim());
    setParams(next);
  };
  const reshuffle = () => {
    const next = new URLSearchParams(params);
    next.set("sort", "random");
    next.set("seed", crypto.randomUUID());
    if (captureSearch.query.trim()) next.set("q", captureSearch.query.trim());
    setParams(next);
  };
  useEffect(() => {
    if (captures.isPending || captures.isError || restoredFor.current === restoreKey) return;
    restoredFor.current = restoreKey;
    const saved = readInboxPosition(status, sort, searchValue);
    if (!saved) return;
    if (items.some(item => item.id === saved.captureId)) {
      setHighlightId(saved.captureId);
      requestAnimationFrame(() => document.getElementById(`capture-${saved.captureId}`)?.scrollIntoView({ block: "center" }));
      const timer = window.setTimeout(() => setHighlightId(null), 2500);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo(0, saved.scrollY);
  }, [captures.isPending, captures.isError, status, sort, restoreKey, items]);
  const deletion = useMutation({ mutationFn: () => deleteCaptures(selected), onSuccess: async data => { cancel(); setConfirmDelete(false); toast.success(data.deletedCount === 1 ? "Capture deleted." : `${data.deletedCount} captures deleted.`); await Promise.all([client.invalidateQueries({ queryKey: ["captures"] }), client.invalidateQueries({ queryKey: ["sessions"] }), client.invalidateQueries({ queryKey: ["capture-counts"] }), client.invalidateQueries({ queryKey: ["stats-activity"] })]); returnToCaptureList(); }, onError: error => toast.error(error.message) });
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
      await Promise.all([client.invalidateQueries({ queryKey: ["captures"] }), client.invalidateQueries({ queryKey: ["capture-counts"] }), client.invalidateQueries({ queryKey: ["stats-activity"] })]);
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
      disabled: deletion.isPending || frameRequests.isPending || moveToInProgress.isPending,
    }] : []),
    ...(moveCandidate ? [{
      key: "in-progress",
      label: "In progress",
      icon: <CirclePlay strokeWidth={2.25} />,
      onClick: () => moveToInProgress.mutate(moveCandidate),
      disabled: moveToInProgress.isPending || deletion.isPending || frameRequests.isPending,
      pending: moveToInProgress.isPending,
      pendingLabel: "Moving…",
    }] : []),
    ...(selectedMoments.length > 0 ? [{
      key: "frames",
      label: "Generate stills",
      icon: <Image strokeWidth={2.25} />,
      onClick: () => frameRequests.mutate(),
      disabled: frameRequests.isPending || deletion.isPending || moveToInProgress.isPending,
      pending: frameRequests.isPending,
      pendingLabel: "Queueing…",
    }] : []),
    ...(items.length > 0 ? [{
      key: "select-all",
      label: allLoadedSelected ? "Deselect all" : items.length === 1 ? "Select all" : `Select all ${items.length}`,
      icon: <SquareCheck strokeWidth={2.25} />,
      onClick: allLoadedSelected ? clear : () => selectAll(items.map(item => item.id)),
      disabled: deletion.isPending || frameRequests.isPending || moveToInProgress.isPending,
      showWhenEmpty: true,
    }] : []),
  ];
  const searchBusy = captureSearch.active && (captureSearch.busy || captures.isFetching || counts.isFetching);
  const searchResultCount = captureSearch.active && counts.data ? counts.data.byStatus[status] : undefined;
  const searchSummary = searchResultCount !== undefined ? `${searchResultCount} ${searchResultCount === 1 ? "match" : "matches"} for “${searchValue}”` : undefined;
  const tileSearch = `?from=inbox&status=${status}${sort !== "default" ? `&sort=${sort}` : ""}${seed ? `&seed=${encodeURIComponent(seed)}` : ""}${searchValue ? `&q=${encodeURIComponent(searchValue)}` : ""}`;

  return <main data-page="inbox" onClick={dismissSelection} className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section data-page-header className="flex flex-col gap-6 border-b-2 border-ink pb-8 md:flex-row md:items-end md:justify-between md:gap-8 md:pb-9">
      <div className="min-w-0">
        <div className="broadsheet-page-meta">
          <p className="broadsheet-kicker">Section A · The intake desk</p>
          <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page A3</p>
        </div>
        <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em] md:max-w-[11ch] md:text-[clamp(3rem,7vw,6rem)] md:leading-[0.9]">The Inbox</h1><p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base md:mt-6">Words arrive with baggage. Keep the source first — a screenshot or a passage of text — and return when you have the attention to record why the language mattered.</p></div>
      <div className="grid w-full grid-cols-1 gap-3 sm:flex sm:w-auto sm:flex-wrap md:shrink-0"><UploadQueue /><VideoImportDialog /><TextCaptureDialog /></div>
    </section>
    <SubtitleImportProgress />
    <VideoImportProgress />
    <search ref={captureListRef} aria-label="Capture filters" tabIndex={-1} className="flex flex-col gap-4 py-5 outline-none md:py-7">
      <CaptureSearchField id="inbox-search" className="w-full max-w-md" query={captureSearch.query} onQueryChange={captureSearch.setQuery} onClear={captureSearch.clear} busy={searchBusy} {...(searchSummary ? { summary: searchSummary } : {})} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={status} onValueChange={setStatus} className="w-full sm:w-auto"><TabsList className="flex w-full sm:inline-flex sm:w-auto">{statuses.map(item => <TabsTrigger key={item.value} value={item.value} className={`flex-1 sm:flex-none ${item.value === "inbox" ? "data-[state=active]:bg-sticker-pink" : item.value === "in_progress" ? "data-[state=active]:bg-sticker-yellow" : item.value === "curated" ? "data-[state=active]:bg-sticker-lime" : "data-[state=active]:bg-sticker-purple"}`}>{item.label}{counts.data ? ` · ${counts.data.byStatus[item.value]}` : ""}</TabsTrigger>)}</TabsList></Tabs>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center"><CaptureSortControl sort={sort} onSortChange={setSort} onReshuffle={reshuffle} /><Button variant="secondary" className="w-full sm:w-auto" title="Select several captures. You can also hold any capture." onClick={() => { if (selecting) cancel(); else begin(); }}>{selecting ? "Cancel selection" : "Select"}</Button></div>
      </div>
    </search>
    {captures.isPending && <div data-capture-grid className="grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{[1, 2, 3, 4, 5, 6, 7, 8].map(item => <Skeleton key={item} className="aspect-[16/10] rounded-2xl border-2 border-ink/20" />)}</div>}
    {captures.isError && items.length === 0 && <div className="space-y-4"><Alert>{!online || isNetworkError(captures.error) ? "You appear to be offline. The inbox needs internet — shared files and text already on this device stay safe on the Share page." : isListChangedError(captures.error) ? "The inbox list changed. Refresh to see the latest." : captures.error.message}</Alert><Button variant="secondary" onClick={() => { if (isListChangedError(captures.error)) { void client.resetQueries({ queryKey: ["captures", status, sort, seed ?? "", searchValue] }); return; } void captures.refetch(); }}>{isListChangedError(captures.error) ? "Refresh list" : "Try again"}</Button></div>}
    {!captures.isPending && !captures.isError && items.length === 0 && (captureSearch.active
      ? <section className="broadsheet-empty grid min-h-80 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="cyan" size="lg" className="mx-auto"><Search size={30} strokeWidth={2.25} /></IconSticker><h2 className="mt-5 text-2xl font-black tracking-tight">No captures match “{searchValue}”.</h2><p className="mt-2 text-muted-foreground">Try a different phrase from the original text.</p><Button variant="secondary" className="mt-6" onClick={captureSearch.clear}>Clear search</Button></div></section>
      : <section className="broadsheet-empty grid min-h-80 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="pink" size="lg" className="mx-auto"><Inbox size={30} strokeWidth={2.25} /></IconSticker><h2 className="mt-5 text-2xl font-black tracking-tight">Nothing waiting here.</h2><p className="mt-2 text-muted-foreground">Add a screenshot or a passage of text and let it wait without pressure.</p></div></section>)}
    {items.length > 0 && <MomentPreviewProvider><section data-capture-grid className="grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map(capture => <CaptureTile key={capture.id} capture={capture} selecting={selecting} selected={selected.includes(capture.id)} dimUnselected={selected.length > 0} highlighted={highlightId === capture.id} search={tileSearch} onOpen={() => saveInboxPosition(status, sort, searchValue, capture.id)} onStartSelection={() => start(capture.id)} onToggle={() => toggle(capture.id)} />)}</section></MomentPreviewProvider>}
    {(captures.hasNextPage || captures.isFetchNextPageError || (captures.isError && items.length > 0)) && <div className="mt-10 flex flex-col items-center gap-3 md:mt-14">{(captures.isFetchNextPageError || (captures.isError && items.length > 0)) && (isListChangedError(captures.error) ? <Alert>The inbox list changed while you were browsing. Refresh to see the latest.</Alert> : <Alert>{!online || isNetworkError(captures.error) ? "You appear to be offline. The inbox needs internet — shared files and text already on this device stay safe on the Share page." : captures.error.message}</Alert>)}{captures.hasNextPage && <Button variant="secondary" className="w-full sm:w-auto" onClick={() => { if (isListChangedError(captures.error)) { void client.resetQueries({ queryKey: ["captures", status, sort, seed ?? "", searchValue] }); return; } void captures.fetchNextPage(); }} disabled={captures.isFetchingNextPage}>{captures.isFetchingNextPage ? "Loading…" : isListChangedError(captures.error) ? "Refresh list" : captures.isFetchNextPageError || captures.isError ? "Try again" : "Load more encounters"}</Button>}</div>}
    <nav className="broadsheet-more" aria-label="More in Inbox">
      <p className="broadsheet-kicker">More in Inbox</p>
      <div>
        <Link to="/sessions">Sessions <span aria-hidden>→</span></Link>
        <Link to="/terms">The lexicon <span aria-hidden>→</span></Link>
        <Link to="/review">Review <span aria-hidden>→</span></Link>
      </div>
    </nav>
    {selecting && <div aria-hidden className="h-16 md:h-24" />}
    {selecting && <CaptureSelectionBar count={selected.length} pending={deletion.isPending || frameRequests.isPending || moveToInProgress.isPending} onDelete={() => setConfirmDelete(true)} onCancel={cancel} actions={selectionActions} hint={mergeHint} />}
    {mergeOpen && mergePlan && <MergeSelectionDialog open onOpenChange={setMergeOpen} plan={mergePlan} onMerged={cancel} />}
    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{selected.length === 1 ? "Permanently delete this capture?" : `Permanently delete ${selected.length} captures?`}</AlertDialogTitle><AlertDialogDescription>{selected.length === 1 ? "This also removes its media, metadata, and linked encounters. Canonical terms remain available." : "This also removes their media, metadata, and linked encounters. Canonical terms remain available."}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={deletion.isPending} onClick={() => deletion.mutate()}>Delete permanently</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>;
}
