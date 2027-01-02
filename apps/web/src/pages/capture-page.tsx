import { zodResolver } from "@hookform/resolvers/zod";
import { Save, NotebookPen, Captions } from "lucide-react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { focusFirstError } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { clearCaptureContent, deleteCapture, getCapture, listCaptures, listSessionCaptures, replaceCaptureImage, requestCaptureFrame, setCaptureSession, splitCaptureFrames, uniqueCaptures, updateCapture, type SubtitleContextCue } from "@/features/captures/capture-api";
import { buildAiAnalysisPrompt, buildThreadParagraphAiPrompt, copyTextToClipboard, imageTextOnlySourceText } from "@/features/captures/ai-prompt";
import { CaptureActionRail, CaptureDeleteDialog } from "@/features/captures/capture-action-rail";
import { useCaptureDetailShortcuts } from "@/features/captures/capture-detail-shortcuts";
import { CaptureDetailsSheet, CaptureDetailsViewSheet, hasCaptureDetails } from "@/features/captures/capture-details-sheet";
import { ThreadEditorSheet } from "@/features/captures/capture-thread-editor";
import { CaptureThreadSection } from "@/features/captures/capture-thread-section";
import { captureDetailsSchema, type CaptureDetailsValues } from "@/features/captures/capture-details-schema";
import { captureHasContent, TEXT_CONTENT_EMPTY_ERROR, textContentPatch } from "@/features/captures/capture-content";
import { CaptureStage } from "@/features/captures/capture-stage";
import { CAPTURE_DETAIL_STALE_TIME, captureDetailQueryKey, captureImageObjectPath, preferCaptureImageUrl, preloadCaptureImage, prefetchCaptureDetail, useListImageSeenAt } from "@/features/captures/capture-prefetch";
import { activeViewerSlotIndex, findAdjacentImageCapture, resolveViewerImageSlots } from "@/features/captures/capture-viewer-navigation";
import { mergeOcrContext, stitchCueContext, type StitchDirection } from "@/features/captures/context-text";
import { CAPTURE_SEARCH_MAX_LENGTH, CAPTURE_SEARCH_MIN_LENGTH } from "@/features/captures/use-capture-search";
import { ImageZoomViewer } from "@/features/captures/image-zoom-viewer";
import { OcrCropDialog, type OcrApplyMode, type OcrDialogMode } from "@/features/captures/ocr-crop-dialog";
import { canCopyScreenshotToClipboard, copyScreenshotToClipboard, prepareScreenshotImage } from "@/features/captures/screenshot-clipboard";
import { downloadImageFile, fetchCaptureImageFile, fileShareSupport, shareImageFile } from "@/features/captures/share-image";
import { shareTextContent } from "@/features/captures/share-text";
import { autoSplitCaptureThread, canUseThread, draftsFromThreadItems, isPdfPageCapture, type ThreadDraftItem } from "@/features/captures/thread-split";
import { captureSourceText } from "@/features/captures/vocabulary-focus";
import { VocabularyFocusDialog } from "@/features/captures/vocabulary-focus-dialog";
import { canEditMomentTiming, resolveYouTubeMoment } from "@/features/captures/youtube-moment";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { EncounterList } from "@/features/terms/encounter-list";
import { AiResultImportDialog } from "@/features/terms/ai-result-import-dialog";
import { TermDialog } from "@/features/terms/term-dialog";
import { usePageTitle } from "@/lib/use-page-title";
import { useMediaQuery } from "@/lib/use-media-query";
import { emptyToNull, formatDate, formatSubtitleRange, formatSubtitleTimecode, fromDateTimeLocalValue, parseSubtitleTimecode, toDateTimeLocalValue } from "@/lib/utils";
import type { Capture, CaptureStatus, CaptureThreadItem } from "@/types/api";

const navStatuses: CaptureStatus[] = ["inbox", "in_progress", "curated", "archived"];
const sessionNavStatuses = ["all", "inbox", "in_progress", "curated", "archived"] as const;
const CAPTURE_SHARE_TOAST_ID = "capture-share";
const CAPTURE_COPY_TOAST_ID = "capture-copy";
type SessionNavStatus = (typeof sessionNavStatuses)[number];

type CaptureListPage = { captures: Capture[]; nextCursor: string | null };
type CaptureListData = InfiniteData<CaptureListPage>;

const EMPTY_CAPTURE_ID_SET: ReadonlySet<string> = new Set();
const EMPTY_VOCABULARY_SELECTION: string[] = [];

/** Merged source captures are deleted server-side, so drop their stale list rows. */
function withoutCaptureIds(data: CaptureListData | undefined, removedIds: ReadonlySet<string>): CaptureListData | undefined {
  if (!data) return data;
  let changed = false;
  const pages = data.pages.map(page => {
    const captures = page.captures.filter(capture => !removedIds.has(capture.id));
    if (captures.length === page.captures.length) return page;
    changed = true;
    return { ...page, captures };
  });
  return changed ? { ...data, pages } : data;
}

export function CapturePage() {
  usePageTitle("Capture");
  const { captureId = "" } = useParams();
  const activeCaptureId = useRef(captureId);
  activeCaptureId.current = captureId;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const fromQueueStep = (location.state as { captureQueueStep?: boolean } | null)?.captureQueueStep === true;
  const [params] = useSearchParams();
  const isMobileStage = useMediaQuery("(max-width: 1023.98px)");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const openDetails = () => setDetailsOpen(true);
  const [detailsViewOpen, setDetailsViewOpen] = useState(false);
  const [contentError, setContentError] = useState<Error | null>(null);
  const closeDetails = () => {
    setDetailsOpen(false);
    setContentError(null);
  };
  useEffect(() => { setDetailsOpen(false); setDetailsViewOpen(false); setContentError(null); }, [captureId]);
  // Moving to another capture or leaving the page must not leave a looping
  // reader running with no visible control.
  useEffect(() => () => stopLoopingSpeech(), [captureId]);
  const frameParam = params.get("frame");
  const [activeFrameId, setActiveFrameId] = useState<string | null>(frameParam);
  // A deep link may name a frame; any other move to a new capture starts on
  // that capture's primary frame.
  useEffect(() => { setActiveFrameId(frameParam); }, [captureId, frameParam]);
  const [vocabFocusOpen, setVocabFocusOpen] = useState(false);
  // Selections live for this page session, keyed by capture or thread
  // paragraph, so closing and reopening the picker restores the chips.
  const [vocabularySelections, setVocabularySelections] = useState<Record<string, string[]>>({});
  const setVocabularySelection = (key: string, nextItems: string[]) => {
    setVocabularySelections(current => {
      if (nextItems.length === 0) {
        if (!(key in current)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      }
      return { ...current, [key]: nextItems };
    });
  };
  const [addTermOpen, setAddTermOpen] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const deleteReturnFocus = useRef<HTMLElement | null>(null);
  const [threadEditorOpen, setThreadEditorOpen] = useState(false);
  const [threadEditorItems, setThreadEditorItems] = useState<ThreadDraftItem[]>([]);
  const threadEditorReturnFocus = useRef<HTMLElement | null>(null);
  const [threadPromptItem, setThreadPromptItem] = useState<CaptureThreadItem | null>(null);
  const threadPromptReturnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setVocabFocusOpen(false);
    setAddTermOpen(false);
    setAiImportOpen(false);
    setDeleteDialogOpen(false);
    deleteReturnFocus.current = null;
    setThreadEditorOpen(false);
    setThreadPromptItem(null);
  }, [captureId]);
  const [viewerOpen, setViewerOpen] = useState(false);
  const viewerTrigger = useRef<HTMLElement | null>(null);
  const pendingViewerFramePreference = useRef<{ captureId: string; edge: "first" | "last" } | null>(null);
  const [viewerPendingNextFrom, setViewerPendingNextFrom] = useState<string | null>(null);
  const [pendingViewerNavigation, setPendingViewerNavigation] = useState<string | null>(null);
  const copyPromptTrigger = useRef<HTMLButtonElement | null>(null);
  const detailsTrigger = useRef<HTMLButtonElement | null>(null);
  const showDetailsTrigger = useRef<HTMLButtonElement | null>(null);
  const openViewer = (trigger: HTMLElement) => { viewerTrigger.current = trigger; setViewerOpen(true); };
  const [promptCopied, setPromptCopied] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrMode, setOcrMode] = useState<OcrDialogMode>("context");
  const [ocrExistingContext, setOcrExistingContext] = useState("");
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);
  const [sharePhase, setSharePhase] = useState<"idle" | "preparing" | "ready">("idle");
  const preparedShare = useRef<{ captureId: string; frameId: string | null; file: File } | null>(null);
  const [textSharePending, setTextSharePending] = useState(false);
  useEffect(() => { preparedShare.current = null; setSharePhase("idle"); setTextSharePending(false); }, [captureId]);
  const from = params.get("from");
  const navStatus: CaptureStatus = navStatuses.includes(params.get("status") as CaptureStatus) ? params.get("status") as CaptureStatus : "inbox";
  const navSessionId = params.get("sessionId") ?? "";
  const navFromSession = from === "session" && Boolean(navSessionId);
  const navFromInbox = from === "inbox";
  const navEnabled = navFromSession || navFromInbox;
  const rawSessionStatus = params.get("status");
  const navSessionStatus: SessionNavStatus = navFromSession && rawSessionStatus && (sessionNavStatuses as readonly string[]).includes(rawSessionStatus) ? rawSessionStatus as SessionNavStatus : "all";
  const rawNavSort = params.get("sort");
  const navSort = rawNavSort === "oldest" || rawNavSort === "newest" || rawNavSort === "random" ? rawNavSort : "default";
  const rawNavSeed = params.get("seed")?.trim();
  const navSeed = navSort === "random" ? rawNavSeed || undefined : undefined;
  const rawNavQuery = (params.get("q") ?? "").trim().slice(0, CAPTURE_SEARCH_MAX_LENGTH);
  const navQuery = rawNavQuery.length >= CAPTURE_SEARCH_MIN_LENGTH ? rawNavQuery : undefined;
  const navSortSuffix = `${navSort !== "default" ? `&sort=${navSort}` : ""}${navSeed ? `&seed=${encodeURIComponent(navSeed)}` : ""}`;
  const navQuerySuffix = navQuery ? `&q=${encodeURIComponent(navQuery)}` : "";
  const navList = useInfiniteQuery({
    queryKey: navFromSession ? ["captures", "session", navSessionId, navSessionStatus, navSort, navSeed ?? "", navQuery ?? ""] : ["captures", navStatus, navSort, navSeed ?? "", navQuery ?? ""],
    queryFn: ({ pageParam }) => navFromSession
      ? listSessionCaptures({ sessionId: navSessionId, status: navSessionStatus, sort: navSort, ...(navSeed ? { seed: navSeed } : {}), ...(navQuery ? { query: navQuery } : {}), ...(pageParam ? { cursor: pageParam } : {}) })
      : listCaptures({ status: navStatus, sort: navSort, ...(navSeed ? { seed: navSeed } : {}), ...(navQuery ? { query: navQuery } : {}), ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
    enabled: navEnabled && Boolean(captureId),
  });
  const navContextKey = navFromSession ? `session:${navSessionId}:${navSessionStatus}:${navSort}:${navSeed ?? ""}:${navQuery ?? ""}` : `inbox:${navStatus}:${navSort}:${navSeed ?? ""}:${navQuery ?? ""}`;
  const freshNavItems = useMemo(() => uniqueCaptures(navList.data?.pages.flatMap(page => page.captures) ?? []), [navList.data]);
  const [pinnedNav, setPinnedNav] = useState<{ key: string; items: Capture[] }>({ key: navContextKey, items: [] });
  useEffect(() => {
    setPinnedNav(current => (current.key === navContextKey ? current : { key: navContextKey, items: [] }));
  }, [navContextKey]);
  useEffect(() => {
    if (!navEnabled) return;
    setPinnedNav(current => {
      if (current.key !== navContextKey) return current;
      const freshContains = freshNavItems.some(item => item.id === captureId);
      const pinnedContains = current.items.some(item => item.id === captureId);
      if (freshContains) return current.items.length === freshNavItems.length && current.items.every((item, index) => item.id === freshNavItems[index]?.id) ? current : { key: navContextKey, items: freshNavItems };
      if (pinnedContains) {
        const pinnedIds = new Set(current.items.map(item => item.id));
        const additions = freshNavItems.filter(item => !pinnedIds.has(item.id));
        if (additions.length === 0) return current;
        return { key: navContextKey, items: [...current.items, ...additions] };
      }
      if (current.items.length === freshNavItems.length && current.items.every((item, index) => item.id === freshNavItems[index]?.id)) return current;
      return { key: navContextKey, items: freshNavItems };
    });
  }, [freshNavItems, captureId, navContextKey, navEnabled]);
  const freshContainsCurrent = freshNavItems.some(item => item.id === captureId);
  const pinnedContainsCurrent = pinnedNav.key === navContextKey && pinnedNav.items.some(item => item.id === captureId);
  const navItems = useMemo(() => freshContainsCurrent ? freshNavItems : pinnedContainsCurrent ? uniqueCaptures([...pinnedNav.items, ...freshNavItems.filter(item => !pinnedNav.items.some(pinned => pinned.id === item.id))]) : freshNavItems, [freshContainsCurrent, freshNavItems, pinnedContainsCurrent, pinnedNav.items]);
  const navIndex = navItems.findIndex(item => item.id === captureId);
  const navItem = navIndex >= 0 ? navItems[navIndex] : undefined;
  const capturePlaceholder = useMemo(() => navItem ? { capture: navItem } : undefined, [navItem]);
  const navNeighbors = useMemo(() => {
    if (!navEnabled || navIndex < 0) return [];
    return [navItems[navIndex - 1], navItems[navIndex + 1]].filter((item): item is Capture => Boolean(item));
  }, [navEnabled, navIndex, navItems]);
  const [pendingStep, setPendingStep] = useState<1 | -1 | null>(null);
  const [deleteNavigation, setDeleteNavigation] = useState<{ to: string; deletedId: string; carryQueueStep: boolean } | null>(null);
  const fromMoments = from === "moments" || from === "explore";
  const contextSearch = fromMoments ? `?from=moments&sort=${params.get("sort") ?? "random"}${params.get("seed") ? `&seed=${encodeURIComponent(params.get("seed")!)}` : ""}&captureId=${params.get("captureId") ?? captureId}` : navFromSession ? `?from=session&sessionId=${navSessionId}${navSessionStatus !== "all" ? `&status=${navSessionStatus}` : ""}${navSortSuffix}${navQuerySuffix}` : `?from=inbox&status=${navStatus}${navSortSuffix}${navQuerySuffix}`;
  const momentsParams = new URLSearchParams({ sort: params.get("sort") ?? "random", ...(params.get("seed") ? { seed: params.get("seed")! } : {}) });
  const backTo = fromMoments ? `/moments?${momentsParams}#moment-${params.get("captureId") ?? captureId}` : navFromSession ? `/sessions/${navSessionId}${navSessionStatus !== "all" || navSort !== "default" || navSeed || navQuery ? `?${new URLSearchParams({ ...(navSessionStatus !== "all" ? { status: navSessionStatus } : {}), ...(navSort !== "default" ? { sort: navSort } : {}), ...(navSeed ? { seed: navSeed } : {}), ...(navQuery ? { q: navQuery } : {}) })}` : ""}` : navFromInbox && (navStatus !== "inbox" || navSort !== "default" || navSeed || navQuery) ? `/inbox?${new URLSearchParams({ ...(navStatus !== "inbox" ? { status: navStatus } : {}), ...(navSort !== "default" ? { sort: navSort } : {}), ...(navSeed ? { seed: navSeed } : {}), ...(navQuery ? { q: navQuery } : {}) })}` : "/inbox";
  const goBack = () => {
    if (fromMoments) void navigate(backTo);
    else if (typeof window !== "undefined" && typeof window.history.state?.idx === "number" && window.history.state.idx > 0) navigate(-1);
    else void navigate(backTo);
  };
  const exitToOrigin = () => {
    void navigate(backTo);
  };
  const showExit = navEnabled && fromQueueStep;
  const go = (step: 1 | -1) => {
    if (navIndex < 0) return;
    const target = navItems[navIndex + step];
    if (target) { setPendingStep(null); void navigate(`/captures/${target.id}${contextSearch}`, { state: { captureQueueStep: true } }); }
    else if (step === 1 && navList.hasNextPage && !navList.isFetchingNextPage) { setPendingStep(1); void navList.fetchNextPage(); }
  };
  useEffect(() => {
    if (pendingStep === 1 && navIndex >= 0 && navItems[navIndex + 1]) {
      setPendingStep(null);
      void navigate(`/captures/${navItems[navIndex + 1]!.id}${contextSearch}`, { state: { captureQueueStep: true } });
    }
  }, [pendingStep, navIndex, navItems, navigate, contextSearch]);
  useEffect(() => {
    if (!navEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || target.closest('[role="tablist"], [role="radiogroup"], [role="listbox"], [role="menu"], [data-capture-actions]'))) return;
      event.preventDefault();
      go(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
  const captureQuery = useQuery({
    queryKey: captureDetailQueryKey(captureId),
    queryFn: () => getCapture(captureId),
    enabled: Boolean(captureId),
    ...(capturePlaceholder ? { placeholderData: capturePlaceholder } : {}),
    staleTime: CAPTURE_DETAIL_STALE_TIME,
    // A queued still frame is produced by the video:frames worker. Keep the
    // page fresh until the row flips from `moment` to `image` or fails.
    refetchInterval: (query) => {
      const current = (query.state.data as { capture?: Capture } | undefined)?.capture;
      return current?.kind === "moment" && (current.frameStatus === "queued" || current.frameStatus === "processing")
        ? 5_000
        : false;
    },
  });
  const captureDetail = captureQuery.data?.capture;
  // Merge deletes the source captures and moves the target out of its origin
  // filter. Their stale rows can stay pinned in the navigation list, which
  // would make Next open a capture that no longer exists.
  const mergedFrameSourceIds = useMemo(() => {
    if (!captureDetail || captureDetail.kind === "text") return EMPTY_CAPTURE_ID_SET;
    const detailFrames = captureDetail.frames ?? [];
    if (detailFrames.length < 2) return EMPTY_CAPTURE_ID_SET;
    const sourceIds = detailFrames.map(frame => frame.sourceCaptureId).filter(id => id !== captureDetail.id);
    return sourceIds.length > 0 ? new Set(sourceIds) : EMPTY_CAPTURE_ID_SET;
  }, [captureDetail]);
  useEffect(() => {
    if (mergedFrameSourceIds.size === 0) return;
    setPinnedNav(current => {
      if (!current.items.some(item => mergedFrameSourceIds.has(item.id))) return current;
      return { ...current, items: current.items.filter(item => !mergedFrameSourceIds.has(item.id)) };
    });
    queryClient.setQueriesData<CaptureListData>({ queryKey: ["captures"] }, data => withoutCaptureIds(data, mergedFrameSourceIds));
  }, [mergedFrameSourceIds, queryClient]);
  const listImageSeenAt = useListImageSeenAt(navItems, navList.dataUpdatedAt);
  const capture = useMemo(
    () => captureDetail ? preferCaptureImageUrl(captureDetail, navItem, navItem?.imageUrl ? listImageSeenAt.get(navItem.imageUrl) ?? 0 : 0) : navItem,
    [captureDetail, listImageSeenAt, navItem],
  );
  const frames = useMemo(() => capture?.kind === "text" ? [] : capture?.frames ?? [], [capture]);
  const activeFrameIndex = useMemo(() => {
    if (frames.length === 0) return 0;
    const selected = activeFrameId ? frames.findIndex(frame => frame.id === activeFrameId) : -1;
    if (selected >= 0) return selected;
    const primary = frames.findIndex(frame => frame.isPrimary);
    return primary >= 0 ? primary : 0;
  }, [activeFrameId, frames]);
  const activeFrame = frames[activeFrameIndex] ?? null;
  const activeFrameImageUrl = activeFrame ? activeFrame.imageUrl : (capture?.kind === "image" ? capture.imageUrl : null);
  const viewerSlots = useMemo(() => resolveViewerImageSlots(capture), [capture]);
  const viewerSlotIndex = useMemo(() => activeViewerSlotIndex(viewerSlots, frames, activeFrameId), [viewerSlots, frames, activeFrameId]);
  const viewerImageUrl = viewerSlotIndex >= 0 ? viewerSlots[viewerSlotIndex]?.imageUrl ?? null : null;
  const viewerPreviousCapture = navEnabled && navIndex >= 0 ? findAdjacentImageCapture(navItems, navIndex, -1) : null;
  const viewerNextCapture = navEnabled && navIndex >= 0 ? findAdjacentImageCapture(navItems, navIndex, 1) : null;
  const viewerHasPrevious = viewerSlotIndex > 0 || viewerPreviousCapture !== null;
  const viewerHasNext = (viewerSlotIndex >= 0 && viewerSlotIndex < viewerSlots.length - 1)
    || viewerNextCapture !== null
    || (navEnabled && navIndex >= 0 && navList.hasNextPage);
  const viewerHasNavigation = viewerSlotIndex >= 0 && (viewerHasPrevious || viewerHasNext);
  const viewerDefaultFit = capture?.kind === "image" && isPdfPageCapture(capture) && (capture.width ?? 0) < (capture.height ?? 0) ? "width" as const : "page" as const;
  const viewerPositionLabel = useMemo(() => {
    if (!viewerHasNavigation) return undefined;
    const parts: string[] = [];
    if (navEnabled && navIndex >= 0 && (navItems.length > 1 || navList.hasNextPage)) {
      parts.push(`${navIndex + 1} / ${navItems.length}${navList.hasNextPage ? "+" : ""}`);
    }
    if (viewerSlots.length > 1) parts.push(`Frame ${viewerSlotIndex + 1} / ${viewerSlots.length}`);
    return parts.join(" · ") || undefined;
  }, [navEnabled, navIndex, navItems.length, navList.hasNextPage, viewerHasNavigation, viewerSlotIndex, viewerSlots.length]);
  // When the viewer moves to a neighbouring capture, prefer its first or last
  // frame so browsing feels like one continuous image sequence. Wait for the
  // target detail so list rows without frames do not count as single images.
  useEffect(() => {
    const pending = pendingViewerFramePreference.current;
    if (!pending || !viewerOpen || captureQuery.isPlaceholderData || pending.captureId !== captureId || captureDetail?.id !== captureId) return;
    const detailSlots = resolveViewerImageSlots(captureDetail);
    pendingViewerFramePreference.current = null;
    const target = pending.edge === "first" ? detailSlots[0] : detailSlots[detailSlots.length - 1];
    if (target?.frameId) setActiveFrameId(target.frameId);
  }, [captureDetail, captureId, captureQuery.isPlaceholderData, viewerOpen]);
  useEffect(() => {
    if (!viewerOpen) {
      pendingViewerFramePreference.current = null;
      setViewerPendingNextFrom(null);
    }
  }, [viewerOpen]);
  const moment = useMemo(() => {
    if (!capture) return null;
    // A merged capture is one continuous moment: play from the first frame's
    // cue through the last frame's cue instead of restarting for each slide.
    if (capture.kind === "image" && frames.length > 1) return resolveYouTubeMoment(capture);
    if (capture.kind === "image" && activeFrame) {
      return resolveYouTubeMoment({
        sourceUrl: activeFrame.sourceUrl ?? capture.sourceUrl,
        subtitleStartMs: activeFrame.subtitleStartMs,
        subtitleEndMs: activeFrame.subtitleEndMs,
        playableInEmbed: capture.playableInEmbed,
      });
    }
    return resolveYouTubeMoment(capture);
  }, [capture, activeFrame, frames.length]);
  useEffect(() => {
    preparedShare.current = null;
    setSharePhase("idle");
  }, [activeFrameId]);
  const form = useForm<CaptureDetailsValues>({ resolver: zodResolver(captureDetailsSchema), defaultValues: { textContent: "", contextText: "", translation: "", personalNote: "", sourceType: "", sourceTitle: "", sourceDetail: "", sourceUrl: "", encounteredAt: "", subtitleStart: "", subtitleEnd: "" } });
  const contextDraft = form.watch("contextText");
  const hydratedCaptureId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!capture) return;
    const sameCapture = hydratedCaptureId.current === capture.id;
    hydratedCaptureId.current = capture.id;
    const timingEditable = canEditMomentTiming(capture);
    form.reset({
      textContent: capture.kind === "text" ? capture.textContent ?? "" : "",
      contextText: capture.contextText ?? "",
      translation: capture.translation ?? "",
      personalNote: capture.personalNote ?? "",
      sourceType: capture.sourceOverrides.sourceType ?? "",
      sourceTitle: capture.sourceOverrides.sourceTitle ?? "",
      sourceDetail: capture.sourceOverrides.sourceDetail ?? "",
      sourceUrl: capture.sourceOverrides.sourceUrl ?? "",
      encounteredAt: capture.sourceOverrides.encounteredAt ? toDateTimeLocalValue(capture.sourceOverrides.encounteredAt) : "",
      subtitleStart: timingEditable ? formatSubtitleTimecode(capture.subtitleStartMs ?? 0) : "",
      subtitleEnd: timingEditable ? formatSubtitleTimecode(capture.subtitleEndMs ?? 0) : "",
    }, { keepDirtyValues: sameCapture });
  }, [capture, form]);
  const prefetchingCaptures = useRef(new Set<string>());
  useEffect(() => {
    if (!navEnabled || captureQuery.isPending || captureQuery.isPlaceholderData) return;
    for (const neighbor of navNeighbors) {
      if (prefetchingCaptures.current.has(neighbor.id)) continue;
      prefetchingCaptures.current.add(neighbor.id);
      void preloadCaptureImage(neighbor.imageUrl);
      void prefetchCaptureDetail(queryClient, neighbor.id).then(detail => {
        prefetchingCaptures.current.delete(neighbor.id);
        if (!detail?.imageUrl) return;
        if (!neighbor.imageUrl || captureImageObjectPath(neighbor.imageUrl) !== captureImageObjectPath(detail.imageUrl)) {
          void preloadCaptureImage(detail.imageUrl);
        }
      });
    }
  }, [captureQuery.isPending, captureQuery.isPlaceholderData, navEnabled, navNeighbors, queryClient]);
  useEffect(() => {
    if (!navEnabled || navIndex < 0 || navIndex < navItems.length - 3) return;
    if (captureQuery.isPending || captureQuery.isPlaceholderData) return;
    if (!navList.hasNextPage || navList.isFetchingNextPage) return;
    void navList.fetchNextPage();
  }, [captureQuery.isPending, captureQuery.isPlaceholderData, navEnabled, navIndex, navItems.length, navList]);
  useEffect(() => { const onBeforeUnload = (event: BeforeUnloadEvent) => { if (form.formState.isDirty) event.preventDefault(); }; window.addEventListener("beforeunload", onBeforeUnload); return () => window.removeEventListener("beforeunload", onBeforeUnload); }, [form.formState.isDirty]);
  const blocker = useBlocker(form.formState.isDirty && deleteNavigation === null);

  const formIsDirty = form.formState.isDirty;
  const navigateViewerToCapture = useCallback((target: Capture, edge: "first" | "last") => {
    const to = `/captures/${target.id}${contextSearch}`;
    pendingViewerFramePreference.current = { captureId: target.id, edge };
    void preloadCaptureImage(target.imageUrl);
    void prefetchCaptureDetail(queryClient, target.id);
    if (formIsDirty) {
      // The native viewer sits in the top layer above every alert, so close it
      // before asking the router to leave and let the dirty-form blocker show.
      setViewerOpen(false);
      setPendingViewerNavigation(to);
      return;
    }
    void navigate(to, { state: { captureQueueStep: true } });
  }, [contextSearch, formIsDirty, navigate, queryClient]);
  useEffect(() => {
    if (!pendingViewerNavigation || viewerOpen) return;
    const to = pendingViewerNavigation;
    setPendingViewerNavigation(null);
    void navigate(to, { state: { captureQueueStep: true } });
  }, [pendingViewerNavigation, viewerOpen, navigate]);
  const handleViewerStep = (step: 1 | -1) => {
    setViewerPendingNextFrom(null);
    if (viewerSlotIndex >= 0) {
      const nextSlotIndex = viewerSlotIndex + step;
      if (nextSlotIndex >= 0 && nextSlotIndex < viewerSlots.length) {
        const targetSlot = viewerSlots[nextSlotIndex];
        if (targetSlot?.frameId) setActiveFrameId(targetSlot.frameId);
        return;
      }
    }
    if (!navEnabled || navIndex < 0) return;
    const target = findAdjacentImageCapture(navItems, navIndex, step);
    if (target) {
      navigateViewerToCapture(target, step === 1 ? "first" : "last");
      return;
    }
    if (step === 1 && navList.hasNextPage) setViewerPendingNextFrom(captureId);
  };
  // Crossing the end of the loaded list keeps fetching pages until an image
  // bearing capture appears or the list runs out, instead of dropping the step.
  useEffect(() => {
    if (!viewerPendingNextFrom) return;
    if (!viewerOpen || viewerPendingNextFrom !== captureId) {
      setViewerPendingNextFrom(null);
      return;
    }
    const target = findAdjacentImageCapture(navItems, navIndex, 1);
    if (target) {
      setViewerPendingNextFrom(null);
      navigateViewerToCapture(target, "first");
      return;
    }
    if (navList.hasNextPage) {
      if (!navList.isFetchingNextPage) void navList.fetchNextPage().catch(() => setViewerPendingNextFrom(null));
      return;
    }
    if (!navList.isFetchingNextPage) setViewerPendingNextFrom(null);
  }, [viewerPendingNextFrom, viewerOpen, captureId, navItems, navIndex, navList, navigateViewerToCapture]);

  const mutation = useMutation({
    mutationFn: ({ values, status, captureId: targetId }: { values: CaptureDetailsValues; status?: CaptureStatus; captureId: string }) => {
      const startMs = parseSubtitleTimecode(values.subtitleStart);
      const endMs = parseSubtitleTimecode(values.subtitleEnd);
      const timing = capture && canEditMomentTiming(capture) && startMs !== null && endMs !== null
        ? { subtitleStartMs: startMs, subtitleEndMs: endMs }
        : {};
      const text = capture ? textContentPatch(capture, values.textContent) : { patch: {} as { textContent?: string } };
      if (text.error) throw new Error(text.error);
      return updateCapture(targetId, {
        ...timing, ...(status ? { status } : {}), ...text.patch, contextText: emptyToNull(values.contextText), translation: emptyToNull(values.translation), personalNote: emptyToNull(values.personalNote), sourceType: emptyToNull(values.sourceType), sourceTitle: emptyToNull(values.sourceTitle), sourceDetail: emptyToNull(values.sourceDetail), sourceUrl: emptyToNull(values.sourceUrl), encounteredAt: values.encounteredAt ? fromDateTimeLocalValue(values.encounteredAt, capture?.sourceOverrides.encounteredAt) : null,
      });
    },
    onSuccess: async (data, variables) => { await Promise.all([queryClient.invalidateQueries({ queryKey: ["capture", variables.captureId] }), queryClient.invalidateQueries({ queryKey: ["captures"] }), queryClient.invalidateQueries({ queryKey: ["capture-counts"] }), queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }), queryClient.invalidateQueries({ queryKey: ["sessions"] }), queryClient.invalidateQueries({ queryKey: ["stats-activity"] })]); if (variables.captureId === activeCaptureId.current) form.reset(form.getValues()); toast.success(!variables.status && capture?.status === "inbox" && data.capture.status === "in_progress" ? "Saved. Moved to in progress." : variables.status === "curated" ? "Capture marked as curated." : "Capture saved."); },
  });
  const mutationCaptureId = mutation.variables?.captureId;
  useEffect(() => { if (mutationCaptureId && mutationCaptureId !== captureId && !mutation.isPending) mutation.reset(); }, [captureId, mutationCaptureId, mutation.isPending]);
  const saveErrorMessage = mutation.isError && mutation.variables?.captureId === captureId ? mutation.error.message : null;
  // Mark curated shares this mutation, but the floating bar can only retry a
  // details save. Its failures stay next to the action that caused them.
  const detailsSavePending = mutation.isPending && !mutation.variables?.status;
  const detailsSaveError = mutation.variables && !mutation.variables.status ? saveErrorMessage : null;
  const showSaveBar = form.formState.isDirty || detailsSavePending || detailsSaveError !== null;
  const validateTextBeforeSave = () => {
    if (capture?.kind === "text" && captureHasContent(capture) && !form.getValues("textContent").trim()) {
      form.setError("textContent", { type: "manual", message: TEXT_CONTENT_EMPTY_ERROR });
      openDetails();
      return false;
    }
    return true;
  };
  const handleSave = form.handleSubmit(values => {
    if (!validateTextBeforeSave()) return;
    mutation.mutate({ values, captureId });
  }, () => { openDetails(); });
  const handleSaveFromSheet = form.handleSubmit(values => {
    if (!validateTextBeforeSave()) { form.setFocus("textContent"); return; }
    mutation.mutate({ values, captureId }, { onSuccess: closeDetails });
  }, errors => focusFirstError(form, errors));
  const handleMarkCurated = form.handleSubmit(values => {
    if (!validateTextBeforeSave()) return;
    mutation.mutate({ values, status: "curated", captureId });
  }, () => { openDetails(); });
  const statusMutation = useMutation({
    mutationFn: (status: CaptureStatus) => updateCapture(captureId, { status }),
    onSuccess: async data => {
      queryClient.setQueryData(["capture", captureId], current => {
        const cached = current as { capture: typeof capture } | undefined;
        return cached?.capture ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters, ...(cached.capture.imageUrl ? { imageUrl: cached.capture.imageUrl } : {}) } } : current;
      });
      await queryClient.invalidateQueries({ queryKey: ["captures"] });
      await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success("Status updated. Your unsaved fields are still here.");
    },
    onError: error => toast.error(error.message),
  });
  const replaceImageMutation = useMutation({
    mutationFn: (file: File) => replaceCaptureImage(captureId, file),
    onSuccess: async data => {
      setContentError(null);
      if (data.duplicate) {
        toast.success("This image is already on this capture.");
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Image replaced.");
    },
    onError: error => {
      setContentError(error);
      toast.error(error.message);
    },
  });
  const clearContentMutation = useMutation({
    mutationFn: () => clearCaptureContent(captureId),
    onSuccess: async data => {
      setContentError(null);
      if (activeCaptureId.current === captureId && capture?.kind === "text") {
        form.resetField("textContent", { defaultValue: "" });
        form.clearErrors("textContent");
      }
      queryClient.setQueryData(["capture", captureId], { capture: data.capture });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Content cleared. This capture is ready for new content.");
    },
    onError: error => {
      setContentError(error);
      toast.error(error.message);
    },
  });
  const splitMutation = useMutation({
    mutationFn: () => splitCaptureFrames(captureId),
    onSuccess: async (data) => {
      hydratedCaptureId.current = null;
      setActiveFrameId(null);
      queryClient.setQueryData(["capture", captureId], { capture: data.capture });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      const splitMoments = capture?.kind === "moment" || frames.some((frame) => frame.imageUrl === null);
      toast.success(`${data.restoredFrameCount} ${splitMoments ? "moments" : "frames"} split. This capture is back to its pre-merge state.`);
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
  const frameMutation = useMutation({
    mutationFn: () => requestCaptureFrame(captureId),
    onSuccess: async (data) => {
      queryClient.setQueryData(["capture", captureId], (current) => {
        const cached = current as { capture: Capture } | undefined;
        return cached?.capture
          ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters } }
          : current;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
      ]);
      toast.success("Still frame queued. The video worker will download this section and render it.");
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
  const deleteTargetRef = useRef<{
    id: string;
    nextId: string | undefined;
    fallback: string;
    inQueue: boolean;
  } | null>(null);
  const deleteFallback = fromMoments || navEnabled ? backTo : capture?.captureSessionId ? `/sessions/${capture.captureSessionId}` : "/inbox";
  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCapture(id),
    onSuccess: async (_data, deletedId) => {
      // The deleted Capture may own the looping reader; stop only that owner.
      stopLoopingSpeech(deletedId);
      const target = deleteTargetRef.current?.id === deletedId ? deleteTargetRef.current : null;
      deleteTargetRef.current = null;
      const refreshAfterDelete = () => {
        void queryClient.invalidateQueries({ queryKey: ["captures"] });
        void queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
        void queryClient.invalidateQueries({ queryKey: ["sessions"] });
        void queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      };
      if (activeCaptureId.current !== deletedId) {
        toast.success("Capture and linked encounters deleted.");
        refreshAfterDelete();
        return;
      }
      let nextId = target?.nextId;
      const inQueue = target?.inQueue ?? false;
      let nextPageFailed = false;
      if (!nextId && inQueue && navList.hasNextPage) {
        try {
          const result = await navList.fetchNextPage();
          nextId = result.data?.pages.at(-1)?.captures.find(item => item.id !== deletedId)?.id;
        } catch {
          nextId = undefined;
          nextPageFailed = true;
        }
      }
      if (activeCaptureId.current !== deletedId) {
        toast.success("Capture and linked encounters deleted.");
        refreshAfterDelete();
        return;
      }
      refreshAfterDelete();
      if (nextId) {
        toast.success("Capture deleted. Next capture.");
        setDeleteNavigation({ to: `/captures/${nextId}${contextSearch}`, deletedId, carryQueueStep: fromQueueStep });
        return;
      }
      toast.success(inQueue && !nextPageFailed ? "Capture deleted. That was the last one in this queue." : "Capture and linked encounters deleted.");
      setDeleteNavigation({ to: target?.fallback ?? deleteFallback, deletedId, carryQueueStep: false });
    },
  });
  const handleDelete = () => {
    const inQueue = navEnabled && navIndex >= 0;
    deleteTargetRef.current = {
      id: captureId,
      nextId: inQueue ? navItems[navIndex + 1]?.id : undefined,
      fallback: deleteFallback,
      inQueue,
    };
    deleteMutation.mutate(captureId);
  };
  const openDeleteDialog = (trigger?: HTMLElement | null) => {
    const active = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    deleteReturnFocus.current = active && active !== document.body ? active : null;
    setDeleteDialogOpen(true);
  };
  useEffect(() => {
    if (!deleteNavigation) return;
    const { to, deletedId, carryQueueStep } = deleteNavigation;
    form.reset();
    void navigate(to, carryQueueStep ? { replace: true, state: { captureQueueStep: true } } : { replace: true });
    setDeleteNavigation(null);
    setPinnedNav(current => current.items.some(item => item.id === deletedId) ? { ...current, items: current.items.filter(item => item.id !== deletedId) } : current);
    queryClient.setQueriesData<CaptureListData>({ queryKey: ["captures"] }, data => withoutCaptureIds(data, new Set([deletedId])));
    queryClient.removeQueries({ queryKey: ["capture", deletedId] });
  }, [deleteNavigation, form, navigate, queryClient]);
  const sessionMutation = useMutation({ mutationFn: (captureSessionId: string | null) => setCaptureSession([captureId], captureSessionId, captureSessionId ? "adopt_destination" : "preserve_current"), onSuccess: async () => { const wasInbox = capture?.status === "inbox"; await Promise.all([queryClient.invalidateQueries({ queryKey: ["capture", captureId] }), queryClient.invalidateQueries({ queryKey: ["captures"] }), queryClient.invalidateQueries({ queryKey: ["capture-counts"] }), queryClient.invalidateQueries({ queryKey: ["sessions"] })]); toast.success(wasInbox ? "Session membership updated. Moved to in progress." : "Session membership updated."); } });
  const captureShortcutBusy = mutation.isPending
    || statusMutation.isPending
    || replaceImageMutation.isPending
    || clearContentMutation.isPending
    || splitMutation.isPending
    || frameMutation.isPending
    || deleteMutation.isPending
    || sessionMutation.isPending;
  useCaptureDetailShortcuts({
    enabled: captureDetail?.id === captureId
      && !captureQuery.isPending
      && !captureQuery.isPlaceholderData
      && !captureQuery.isError
      && deleteNavigation === null,
    busy: captureShortcutBusy,
    canCurate: captureDetail?.status !== "curated",
    onCurate: handleMarkCurated,
    onOpenEditDetails: openDetails,
    onCloseEditDetails: closeDetails,
    onSaveEditDetails: () => { if (!mutation.isPending) void handleSaveFromSheet(); },
    onOpenAddTerm: () => setAddTermOpen(true),
    onCloseAddTerm: () => setAddTermOpen(false),
    onOpenDelete: () => openDeleteDialog(),
    onCloseDelete: () => setDeleteDialogOpen(false),
  });
  const buildThread = (trigger: HTMLElement) => {
    if (!capture) return;
    threadEditorReturnFocus.current = trigger;
    setThreadEditorItems(autoSplitCaptureThread(capture));
    setThreadEditorOpen(true);
  };
  const editThread = (trigger: HTMLElement) => {
    if (!capture) return;
    threadEditorReturnFocus.current = trigger;
    setThreadEditorItems(draftsFromThreadItems(capture.threadItems ?? []));
    setThreadEditorOpen(true);
  };
  const openParagraphPrompt = (item: CaptureThreadItem, trigger: HTMLElement) => {
    threadPromptReturnFocus.current = trigger;
    setThreadPromptItem(item);
  };
  const copyParagraphPrompt = async (item: CaptureThreadItem | null, vocabularyItems: string[] = []) => {
    if (!capture || !item) return false;
    try {
      await copyTextToClipboard(buildThreadParagraphAiPrompt(capture, item.text, vocabularyItems));
      toast.success(`Paragraph p${item.position} prompt copied. Paste it in your AI chat.`, { id: CAPTURE_COPY_TOAST_ID });
      return true;
    } catch {
      toast.error("Could not copy the prompt.", { id: CAPTURE_COPY_TOAST_ID });
      return false;
    }
  };
  const copyAiPrompt = async (vocabularyItems: string[] = [], includeImage = true, screenshotCopied = false) => {
    if (!capture) return false;
    try {
      await copyTextToClipboard(buildAiAnalysisPrompt(capture, { vocabularyItems, imageContext: includeImage ? "attached" : "none" }));
      setPromptCopied(true);
      const copyNotice = capture.kind === "text"
        ? "Analysis prompt copied. Paste it in your AI chat."
        : capture.kind === "moment"
          ? "Analysis prompt copied. The saved subtitle and timestamp are included."
          : includeImage
            ? screenshotCopied
              ? "Analysis prompt copied. Paste it after the screenshot in your AI chat."
              : "Analysis prompt copied. Attach the screenshot in your AI chat."
            : "Analysis prompt copied. The saved text is included; no screenshot needed.";
      toast.success(copyNotice, { id: CAPTURE_COPY_TOAST_ID });
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setPromptCopied(false), 2000);
      return true;
    } catch {
      toast.error("Could not copy the prompt.", { id: CAPTURE_COPY_TOAST_ID });
      return false;
    }
  };
  /**
   * Copies a resized screenshot so the user can paste it before the prompt.
   * The clipboard write must start synchronously inside the click handler, so
   * the fetch promise is handed to ClipboardItem instead of being awaited.
   */
  const copyScreenshot = async () => {
    if (!capture || capture.kind !== "image" || !canCopyScreenshotToClipboard()) return false;
    const frameId = frames.length > 1 ? activeFrame?.id ?? null : null;
    try {
      const png = fetchCaptureImageFile(capture.id, activeFrame?.mimeType ?? capture.mimeType, frameId)
        .then(file => prepareScreenshotImage(file));
      await copyScreenshotToClipboard(png);
      return true;
    } catch {
      return false;
    }
  };
  const openSubtitleExtraction = () => {
    setOcrMode("context");
    setOcrExistingContext(form.getValues("contextText"));
    setOcrOpen(true);
  };
  const openOcrPrompt = () => {
    setOcrMode("prompt");
    setOcrOpen(true);
  };
  const applyExtractedText = (text: string, mode: OcrApplyMode) => {
    const current = form.getValues("contextText");
    const next = mode === "append" ? [current.trim(), text].filter(Boolean).join("\n") : text;
    form.setValue("contextText", next, { shouldDirty: true, shouldValidate: true });
    setOcrOpen(false);
    toast.success(mode === "append" ? "Extracted text appended to Context. Review it, then save." : "Extracted text added to Context. Review it, then save.");
  };
  const addSubtitleCue = (direction: StitchDirection, cue: SubtitleContextCue) => {
    const result = stitchCueContext(form.getValues("contextText"), cue.text, direction);
    if (result.action === "unchanged") return;
    form.setValue("contextText", result.value, { shouldDirty: true, shouldValidate: true });
    toast.success(direction === "previous" ? "Previous cue added to Context. Review it, then save." : "Next cue added to Context. Review it, then save.");
  };
  const copyOcrPrompt = async (text: string) => {
    if (!capture) return false;
    try {
      await copyTextToClipboard(buildAiAnalysisPrompt(capture, { ocrText: text }));
    } catch {
      toast.error("Could not copy the prompt. The extracted text is still here — try again.", { id: CAPTURE_COPY_TOAST_ID });
      return false;
    }

    const merged = mergeOcrContext(form.getValues("contextText"), text);
    const shouldSave = merged.action !== "unchanged" || Boolean(form.formState.dirtyFields.contextText);
    if (!shouldSave) {
      toast.success("AI prompt copied. Context already has this subtitle.", { id: CAPTURE_COPY_TOAST_ID });
      return true;
    }

    const value = merged.value.trim();
    form.setValue("contextText", value, { shouldDirty: true, shouldValidate: true });

    const currentId = capture.id;
    try {
      const data = await updateCapture(currentId, { contextText: value });
      queryClient.setQueryData(["capture", currentId], current => {
        const cached = current as { capture: Capture } | undefined;
        return cached?.capture ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters, ...(cached.capture.imageUrl ? { imageUrl: cached.capture.imageUrl } : {}) } } : current;
      });
      if (activeCaptureId.current === currentId) form.resetField("contextText", { defaultValue: value });
      void queryClient.invalidateQueries({ queryKey: ["captures"] });
      void queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
      void queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success(merged.action === "append"
        ? "AI prompt copied. Subtitle appended and saved to Context."
        : merged.action === "fill"
          ? "AI prompt copied. Subtitle saved to Context."
          : "AI prompt copied. Context already matched the subtitle and is now saved.", { id: CAPTURE_COPY_TOAST_ID });
      return true;
    } catch {
      toast.error("AI prompt copied, but Context couldn't be saved. Open Edit details to review and save.", { id: CAPTURE_COPY_TOAST_ID });
      return true;
    }
  };
  const shareImage = async () => {
    if (!capture || capture.kind !== "image" || !activeFrameImageUrl || sharePhase === "preparing") return;
    const currentId = capture.id;
    const currentFrameId = frames.length > 1 ? activeFrame?.id ?? null : null;
    const prepared = preparedShare.current;
    if (prepared && prepared.captureId === currentId && prepared.frameId === currentFrameId && sharePhase === "ready") {
      try {
        const outcome = await shareImageFile(prepared.file);
        if (activeCaptureId.current !== currentId) return;
        if (outcome === "shared") {
          preparedShare.current = null;
          setSharePhase("idle");
          toast.success("Image shared. Paste the copied prompt in your AI chat.", { id: CAPTURE_SHARE_TOAST_ID });
        }
      } catch {
        if (activeCaptureId.current !== currentId) return;
        toast.error("Could not open the share sheet.", { id: CAPTURE_SHARE_TOAST_ID });
      }
      return;
    }
    setSharePhase("preparing");
    try {
      const file = await fetchCaptureImageFile(currentId, activeFrame?.mimeType ?? capture.mimeType, currentFrameId);
      if (activeCaptureId.current !== currentId) return;
      if (fileShareSupport(file) !== "shareable") {
        downloadImageFile(file);
        setSharePhase("idle");
        toast.success("Sharing isn't supported here — the image was downloaded instead.", { id: CAPTURE_SHARE_TOAST_ID });
        return;
      }
      try {
        const outcome = await shareImageFile(file);
        if (activeCaptureId.current !== currentId) return;
        if (outcome === "shared") {
          preparedShare.current = null;
          setSharePhase("idle");
          toast.success("Image shared. Paste the copied prompt in your AI chat.", { id: CAPTURE_SHARE_TOAST_ID });
        } else {
          setSharePhase("idle");
        }
      } catch (error) {
        if (activeCaptureId.current !== currentId) return;
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          preparedShare.current = { captureId: currentId, frameId: currentFrameId, file };
          setSharePhase("ready");
          toast.success("Image ready — tap Share image again to open the share sheet.", { id: CAPTURE_SHARE_TOAST_ID });
        } else {
          throw error;
        }
      }
    } catch {
      if (activeCaptureId.current !== currentId) return;
      preparedShare.current = null;
      setSharePhase("idle");
      toast.error("Could not prepare the image. Try again.", { id: CAPTURE_SHARE_TOAST_ID });
    }
  };
  const shareText = async () => {
    if (!capture || capture.kind !== "text" || !capture.textContent || textSharePending) return;
    const currentId = capture.id;
    setTextSharePending(true);
    try {
      const outcome = await shareTextContent(buildAiAnalysisPrompt(capture));
      if (activeCaptureId.current !== currentId) return;
      if (outcome === "shared") {
        toast.success("Text shared. Send it in your AI chat.", { id: CAPTURE_SHARE_TOAST_ID });
      } else if (outcome === "copied") {
        toast.success("Sharing isn't supported here — the prompt was copied instead.", { id: CAPTURE_SHARE_TOAST_ID });
      }
    } catch {
      if (activeCaptureId.current !== currentId) return;
      toast.error("Could not open the share sheet.", { id: CAPTURE_SHARE_TOAST_ID });
    } finally {
      setTextSharePending(false);
    }
  };

  if (captureQuery.isPending) return <main className="grid min-h-[calc(100dvh_-_var(--header-offset))] lg:grid-cols-2"><Skeleton className="min-h-[55dvh]" /><div className="space-y-6 p-8"><Skeleton className="h-16 w-3/4" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div></main>;
  // A failed detail request must not fall back to the partial list row and pass
  // it off as the whole capture.
  if (captureQuery.isError || !capture) return <main className="mx-auto min-h-[calc(100dvh_-_var(--header-offset))] max-w-3xl p-8"><Alert>{captureQuery.error?.message ?? "Capture not found."}</Alert></main>;

  const hasDetails = hasCaptureDetails(capture);
  const encountersLoading = capture.encounters === undefined && !captureQuery.isError;
  const threadItems = capture.threadItems ?? [];
  const threadApplicable = canUseThread(capture, threadItems.length);
  const textOnlySource = capture.kind === "image" ? imageTextOnlySourceText(capture) : null;
  // Session changes apply immediately rather than on Save, so the control lives
  // in the details sheet but outside the form fields.
  const sessionControl = <div className="min-w-0 space-y-2 rounded-xl border-2 border-ink/20 bg-muted/30 p-3">
    <HelpLabel htmlFor="capture-session" label="session" help="Group this capture with one activity or source. Moving adopts that Session's source info; detaching keeps the current values on this capture.">Session</HelpLabel>
    <SessionCombobox id="capture-session" label="Session" value={capture.captureSessionId} valueLabel={capture.sessionName} onChange={value => sessionMutation.mutate(value)} disabled={sessionMutation.isPending} />
    <p className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground">Changing Session applies immediately. Moving adopts the destination Session metadata; detaching preserves the current effective source fields.</p>
  </div>;

  return <main data-page="capture" className="block min-h-[calc(100dvh_-_var(--header-offset))] w-full min-w-0 overflow-x-clip lg:grid lg:grid-cols-[minmax(0,1.03fr)_minmax(0,0.97fr)]">
    <CaptureStage
      capture={capture}
      frames={frames}
      activeFrameIndex={activeFrameIndex}
      moment={moment}
      momentPaused={ocrOpen}
      isMobile={isMobileStage}
      promptCopied={promptCopied}
      sharePhase={sharePhase}
      textSharePending={textSharePending}
      navEnabled={navEnabled}
      navIndex={navIndex}
      navItemCount={navItems.length}
      navHasNextPage={navList.hasNextPage}
      showExit={showExit}
      onBack={goBack}
      onExit={exitToOrigin}
      onPrevious={() => go(-1)}
      onNext={() => go(1)}
      onFrameChange={(index) => setActiveFrameId(frames[index]?.id ?? null)}
      onCopyPrompt={() => setVocabFocusOpen(true)}
      copyPromptRef={copyPromptTrigger}
      onOpenOcr={openOcrPrompt}
      onShareImage={() => void shareImage()}
      onShareText={() => void shareText()}
      onOpenViewer={openViewer}
      onRefillContent={openDetails}
    />

    <CaptureActionRail
      capture={capture}
      onAddTerm={() => setAddTermOpen(true)}
      onPasteAiResult={() => setAiImportOpen(true)}
      onStatusChange={status => statusMutation.mutate(status)}
      statusPending={statusMutation.isPending}
      onMarkCurated={handleMarkCurated}
      markCuratedPending={mutation.isPending}
      onShowDetails={() => setDetailsViewOpen(true)}
      showDetailsRef={showDetailsTrigger}
      onEditDetails={openDetails}
      editDetailsRef={detailsTrigger}
      hasDetails={hasDetails}
      errorMessage={saveErrorMessage !== null && capture.status !== "curated" && !detailsOpen ? saveErrorMessage : null}
      onRequestFrame={() => frameMutation.mutate()}
      framePending={frameMutation.isPending}
      frameError={capture.kind === "moment" ? capture.frameError ?? null : null}
      onRequestDelete={openDeleteDialog}
      deletePending={deleteMutation.isPending}
    />
    <CaptureDeleteDialog
      capture={capture}
      open={deleteDialogOpen}
      onOpenChange={setDeleteDialogOpen}
      onDelete={handleDelete}
      deletePending={deleteMutation.isPending}
      returnFocus={deleteReturnFocus}
    />

    <section className={`min-w-0 px-5 pt-5 md:px-9 md:pt-9 xl:px-14 xl:pt-14 ${showSaveBar ? "pb-24 md:pb-36" : "pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] md:pb-24 lg:pb-9 xl:pb-14"}`}>
      <header className="min-w-0 border-b-2 border-ink pb-6">
        <h1 className="mt-4 text-[clamp(2rem,4vw,3.6rem)] font-black leading-[0.94] tracking-[-0.04em]">What happened here?</h1>
        <p className="mt-3 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">Added {formatDate(capture.uploadedAt, { dateStyle: "medium", timeStyle: "short" })}</p>
        {capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg border-2 border-ink/20 bg-muted/50 px-2 py-1 font-mono text-[0.6875rem] tracking-[0.08em] text-muted-foreground"><Captions strokeWidth={2.25} /> {formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}</p>}
      </header>

      <section className="mt-8" aria-labelledby="terms-title">
        <div>
          <Sticker tone="purple"><NotebookPen strokeWidth={2.25} /> Terms in this moment</Sticker>
          <h2 id="terms-title" className="mt-4 text-3xl font-black tracking-[-0.035em]">Language worth keeping.</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">Link this moment to a canonical term while preserving the exact form and meaning you encountered.</p>
        </div>
        <div className="mt-7">{encountersLoading ? <div role="status" aria-label="Loading linked terms" className="grid gap-3 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8"><Skeleton className="mx-auto h-4 w-52" /><Skeleton className="mx-auto h-3 w-36" /></div> : threadApplicable
          ? <CaptureThreadSection
            capture={capture}
            encounters={capture.encounters ?? []}
            activeFrameId={frames.length > 1 ? activeFrame?.id ?? null : null}
            onBuildThread={buildThread}
            onEditThread={editThread}
            onCopyParagraphPrompt={openParagraphPrompt}
          />
          : <EncounterList captureId={captureId} encounters={capture.encounters ?? []} />}</div>
      </section>

      {showSaveBar && <div className="fixed left-3 right-3 bottom-[calc(16px_+_env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-card px-3 py-2 shadow-hard-lg lg:bottom-5 lg:left-[calc(51.5%+2.25rem)] lg:right-[2.25rem] xl:left-[calc(51.5%+3.5rem)] xl:right-[3.5rem]"><span role="status" className="min-w-0 truncate font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">{detailsSavePending ? "Saving…" : detailsSaveError !== null ? "Save failed — try again" : "Draft has unsaved changes"}</span><Button size="sm" className="shrink-0" disabled={mutation.isPending} onClick={handleSave}><Save /> Save details</Button></div>}
    </section>
    <AlertDialog open={blocker.state === "blocked"}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Leave with unsaved changes?</AlertDialogTitle><AlertDialogDescription>Your edits to this capture have not been saved. Leaving now will discard them.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel onClick={() => blocker.reset?.()}>Keep editing</AlertDialogCancel><AlertDialogAction onClick={() => blocker.proceed?.()}>Discard and leave</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    {viewerOpen && capture.kind === "image" && viewerImageUrl && <ImageZoomViewer
      src={viewerImageUrl}
      alt={viewerSlots.length > 1 ? `Frame ${viewerSlotIndex + 1} enlarged` : "Screenshot enlarged"}
      returnFocus={viewerTrigger.current}
      defaultFit={viewerDefaultFit}
      onClose={() => { setViewerOpen(false); }}
      {...(viewerHasNavigation ? {
        onPrevious: () => handleViewerStep(-1),
        onNext: () => handleViewerStep(1),
        previousDisabled: !viewerHasPrevious,
        nextDisabled: !viewerHasNext || viewerPendingNextFrom !== null,
        positionLabel: viewerPositionLabel,
        loadingNext: viewerPendingNextFrom !== null,
      } : {})}
    />}
    {capture.kind === "image" && capture.imageUrl && (
      <OcrCropDialog
        open={ocrOpen}
        onOpenChange={setOcrOpen}
        captureId={capture.id}
        imageUrl={capture.imageUrl}
        existingContext={ocrExistingContext}
        mode={ocrMode}
        onApply={applyExtractedText}
        onCopyPrompt={copyOcrPrompt}
      />
    )}
    <VocabularyFocusDialog
      key={capture.id}
      open={vocabFocusOpen}
      onOpenChange={setVocabFocusOpen}
      sourceText={captureSourceText(capture) ?? textOnlySource}
      selectedItems={vocabularySelections[`capture:${capture.id}`] ?? EMPTY_VOCABULARY_SELECTION}
      onSelectedItemsChange={items => setVocabularySelection(`capture:${capture.id}`, items)}
      {...(capture.kind === "image" ? { imagePrompt: { textAvailable: textOnlySource !== null }, onCopyScreenshot: copyScreenshot } : {})}
      onCopy={(items, options) => copyAiPrompt(items, options.includeImage, options.screenshotCopied ?? false)}
      returnFocus={copyPromptTrigger}
    />
    <ThreadEditorSheet
      capture={capture}
      open={threadEditorOpen}
      onOpenChange={setThreadEditorOpen}
      initialItems={threadEditorItems}
      returnFocus={threadEditorReturnFocus}
    />
    <TermDialog
      key={`add-term-${captureId}`}
      captureId={captureId}
      frameId={frames.length > 1 ? activeFrame?.id ?? null : null}
      trigger={null}
      open={addTermOpen}
      onOpenChange={setAddTermOpen}
    />
    <AiResultImportDialog
      key={`ai-import-${captureId}`}
      captureId={captureId}
      frameId={frames.length > 1 ? activeFrame?.id ?? null : null}
      encounters={capture.encounters ?? []}
      currentTranslation={capture.translation}
      trigger={null}
      open={aiImportOpen}
      onOpenChange={setAiImportOpen}
    />
    <VocabularyFocusDialog
      key={threadPromptItem?.id ?? "thread-paragraph"}
      open={threadPromptItem !== null}
      onOpenChange={open => { if (!open) setThreadPromptItem(null); }}
      sourceText={threadPromptItem?.text ?? null}
      selectedItems={threadPromptItem
        ? vocabularySelections[`thread:${capture.id}:${threadPromptItem.id}`] ?? EMPTY_VOCABULARY_SELECTION
        : EMPTY_VOCABULARY_SELECTION}
      onSelectedItemsChange={items => {
        if (threadPromptItem) setVocabularySelection(`thread:${capture.id}:${threadPromptItem.id}`, items);
      }}
      onCopy={items => copyParagraphPrompt(threadPromptItem, items)}
      returnFocus={threadPromptReturnFocus}
    />
    <CaptureDetailsViewSheet
      capture={capture}
      open={detailsViewOpen}
      onOpenChange={setDetailsViewOpen}
      returnFocus={showDetailsTrigger}
    />
    <CaptureDetailsSheet
      capture={capture}
      form={form}
      open={detailsOpen}
      onOpenChange={open => {
        if (!open) {
          closeDetails();
          return;
        }
        setDetailsOpen(true);
      }}
      contextDraft={contextDraft}
      pending={detailsSavePending}
      errorMessage={detailsSaveError}
      onSave={handleSaveFromSheet}
      onExtractFromScreenshot={openSubtitleExtraction}
      onAddSubtitleCue={addSubtitleCue}
      sessionControl={sessionControl}
      activeFrameId={activeFrame?.id ?? null}
      onSelectFrame={setActiveFrameId}
      onSplitFrames={() => splitMutation.mutate()}
      splitPending={splitMutation.isPending}
      onReplaceImage={file => {
        setContentError(null);
        replaceImageMutation.mutate(file);
      }}
      onClearContent={() => {
        setContentError(null);
        clearContentMutation.mutate();
      }}
      contentPending={replaceImageMutation.isPending || clearContentMutation.isPending}
      contentError={contentError}
      returnFocus={detailsTrigger}
    />
  </main>;
}
