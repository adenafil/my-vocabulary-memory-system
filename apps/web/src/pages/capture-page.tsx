import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, CaretDown, Check, CheckCircle, Copy, FloppyDisk, ImageBroken, LinkSimple, MagicWand, NotePencil, Scan, ShareNetwork, Trash, X } from "@phosphor-icons/react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { HelpLabel } from "@/components/ui/field-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { Textarea } from "@/components/ui/textarea";
import { deleteCapture, getCapture, listCaptures, listSessionCaptures, setCaptureSession, uniqueCaptures, updateCapture } from "@/features/captures/capture-api";
import { buildAiAnalysisPrompt, copyTextToClipboard } from "@/features/captures/ai-prompt";
import { mergeOcrContext } from "@/features/captures/context-text";
import { OcrCropDialog, type OcrApplyMode, type OcrDialogMode } from "@/features/captures/ocr-crop-dialog";
import { downloadImageFile, fetchCaptureImageFile, fileShareSupport, shareImageFile } from "@/features/captures/share-image";
import { shareTextContent } from "@/features/captures/share-text";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { listAllSessions } from "@/features/sessions/session-api";
import { EncounterList } from "@/features/terms/encounter-list";
import { TermDialog } from "@/features/terms/term-dialog";
import { emptyToNull, formatDate, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/utils";
import type { Capture, CaptureStatus } from "@/types/api";

const formSchema = z.object({ textContent: z.string().max(10_000), contextText: z.string().max(10_000), translation: z.string().max(10_000), personalNote: z.string().max(10_000), sourceType: z.string().max(100), sourceTitle: z.string().max(500), sourceDetail: z.string().max(1_000), sourceUrl: z.union([z.literal(""), z.url("Enter a valid URL.")]), encounteredAt: z.string() });
type FormValues = z.infer<typeof formSchema>;

const navStatuses: CaptureStatus[] = ["inbox", "in_progress", "curated", "archived"];
const sessionNavStatuses = ["all", "inbox", "in_progress", "curated", "archived"] as const;
type SessionNavStatus = (typeof sessionNavStatuses)[number];

const minZoom = 1;
const maxZoom = 4;

function ZoomableImage({ src, alt }: { src: string; alt: string }) {
  const [scale, setScale] = useState(minZoom);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const pan = useRef<{ x: number; y: number; offset: { x: number; y: number } } | null>(null);
  const lastTap = useRef(0);

  const clampOffset = (next: { x: number; y: number }, scaleValue: number) => {
    const container = containerRef.current;
    const img = imgRef.current;
    if (!container || !img) return next;
    const containerWidth = container.offsetWidth || 1;
    const containerHeight = container.offsetHeight || 1;
    const imgWidth = img.offsetWidth || containerWidth;
    const imgHeight = img.offsetHeight || containerHeight;
    const maxX = Math.max(0, ((imgWidth * scaleValue - containerWidth) / 2) + 24);
    const maxY = Math.max(0, ((imgHeight * scaleValue - containerHeight) / 2) + 24);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  };
  const applyZoom = (next: number) => {
    const clamped = Math.min(maxZoom, Math.max(minZoom, next));
    setScale(clamped);
    setOffset(current => (clamped === minZoom ? { x: 0, y: 0 } : clampOffset(current, clamped)));
  };

  const distance = (points: { x: number; y: number }[]) => Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    pinch.current = null;
    pan.current = null;
    if (points.length === 2) pinch.current = { distance: distance(points), scale };
    else if (points.length === 1 && scale > minZoom) pan.current = { x: event.clientX, y: event.clientY, offset };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    if (points.length >= 2 && pinch.current) {
      const next = Math.min(maxZoom, Math.max(minZoom, pinch.current.scale * (distance(points) / pinch.current.distance)));
      setScale(next);
      setOffset(current => (next === minZoom ? { x: 0, y: 0 } : clampOffset(current, next)));
    } else if (points.length === 1 && pan.current && scale > minZoom) {
      setOffset(clampOffset({ x: pan.current.offset.x + event.clientX - pan.current.x, y: pan.current.offset.y + event.clientY - pan.current.y }, scale));
    }
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    pinch.current = null;
    pan.current = null;
    const points = [...pointers.current.values()];
    if (points.length >= 2) pinch.current = { distance: distance(points), scale };
    else if (points.length === 1) pan.current = { x: points[0]!.x, y: points[0]!.y, offset };
  };
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const now = Date.now();
    if (now - lastTap.current < 300) {
      applyZoom(scale > minZoom ? minZoom : 2);
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "+" || event.key === "=") { event.preventDefault(); applyZoom(scale + 0.5); }
    else if (event.key === "-" || event.key === "_") { event.preventDefault(); applyZoom(scale - 0.5); }
    else if (event.key === "0") { event.preventDefault(); applyZoom(minZoom); }
    else if (event.key.startsWith("Arrow") && scale > minZoom) {
      event.preventDefault();
      const step = 40;
      const delta = event.key === "ArrowLeft" ? { x: step, y: 0 } : event.key === "ArrowRight" ? { x: -step, y: 0 } : event.key === "ArrowUp" ? { x: 0, y: step } : { x: 0, y: -step };
      setOffset(current => clampOffset({ x: current.x + delta.x, y: current.y + delta.y }, scale));
    }
  };

  return <div ref={containerRef} tabIndex={0} role="application" aria-label="Screenshot zoom area. Press plus to zoom in, minus to zoom out, arrow keys to pan, zero to reset." className="relative grid h-full w-full touch-none place-items-center overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClick={onClick} onKeyDown={onKeyDown}>
    <img ref={imgRef} src={src} alt={alt} draggable={false} className="max-h-full max-w-full object-contain transition-transform duration-150" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} />
    {scale > minZoom && <button type="button" className="absolute bottom-3 left-1/2 -translate-x-1/2 border-2 border-white/50 bg-ink/80 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-white hover:bg-ink" onClick={event => { event.stopPropagation(); applyZoom(minZoom); }}>Reset zoom</button>}
  </div>;
}

export function CapturePage() {
  const { captureId = "" } = useParams();
  const activeCaptureId = useRef(captureId);
  activeCaptureId.current = captureId;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [formOpen, setFormOpen] = useState(() => {
    try { return window.localStorage.getItem("capture-form-open") !== "0"; }
    catch { return true; }
  });
  const toggleForm = () => setFormOpen(open => {
    try { window.localStorage.setItem("capture-form-open", open ? "0" : "1"); }
    catch { /* private mode: keep in-memory only */ }
    return !open;
  });
  const openCurationForm = () => {
    setFormOpen(previous => {
      if (!previous) {
        try { window.localStorage.setItem("capture-form-open", "1"); }
        catch { /* private mode: keep in-memory only */ }
      }
      return true;
    });
  };
  const [viewerOpen, setViewerOpen] = useState(false);
  const viewerRef = useRef<HTMLDivElement>(null);
  const viewerTriggerRef = useRef<HTMLElement | null>(null);
  const openViewer = (event: React.MouseEvent<HTMLElement>) => { viewerTriggerRef.current = event.currentTarget; setViewerOpen(true); };
  useEffect(() => {
    if (!viewerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const trigger = viewerTriggerRef.current;
    const frame = window.requestAnimationFrame(() => viewerRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setViewerOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKeyDown); window.cancelAnimationFrame(frame); trigger?.focus?.(); };
  }, [viewerOpen]);
  const trapViewerTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const root = event.currentTarget;
    const focusables = [...root.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(element => !element.hasAttribute("disabled"));
    if (focusables.length === 0) { event.preventDefault(); return; }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const [promptCopied, setPromptCopied] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrMode, setOcrMode] = useState<OcrDialogMode>("context");
  const [ocrExistingContext, setOcrExistingContext] = useState("");
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);
  const [sharePhase, setSharePhase] = useState<"idle" | "preparing" | "ready">("idle");
  const preparedShare = useRef<{ captureId: string; file: File } | null>(null);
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
  const navSortSuffix = `${navSort !== "default" ? `&sort=${navSort}` : ""}${navSeed ? `&seed=${encodeURIComponent(navSeed)}` : ""}`;
  const navList = useInfiniteQuery({
    queryKey: navFromSession ? ["captures", "session", navSessionId, navSessionStatus, navSort, navSeed ?? ""] : ["captures", navStatus, navSort, navSeed ?? ""],
    queryFn: ({ pageParam }) => navFromSession
      ? listSessionCaptures({ sessionId: navSessionId, status: navSessionStatus, sort: navSort, ...(navSeed ? { seed: navSeed } : {}), ...(pageParam ? { cursor: pageParam } : {}) })
      : listCaptures({ status: navStatus, sort: navSort, ...(navSeed ? { seed: navSeed } : {}), ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
    enabled: navEnabled && Boolean(captureId),
  });
  const navContextKey = navFromSession ? `session:${navSessionId}:${navSessionStatus}:${navSort}:${navSeed ?? ""}` : `inbox:${navStatus}:${navSort}:${navSeed ?? ""}`;
  const freshNavItems = uniqueCaptures(navList.data?.pages.flatMap(page => page.captures) ?? []);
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
  const navItems = freshContainsCurrent ? freshNavItems : pinnedContainsCurrent ? uniqueCaptures([...pinnedNav.items, ...freshNavItems.filter(item => !pinnedNav.items.some(pinned => pinned.id === item.id))]) : freshNavItems;
  const navIndex = navItems.findIndex(item => item.id === captureId);
  const [pendingStep, setPendingStep] = useState<1 | -1 | null>(null);
  const fromMoments = from === "moments" || from === "explore";
  const contextSearch = fromMoments ? `?from=moments&sort=${params.get("sort") ?? "random"}${params.get("seed") ? `&seed=${encodeURIComponent(params.get("seed")!)}` : ""}&captureId=${params.get("captureId") ?? captureId}` : navFromSession ? `?from=session&sessionId=${navSessionId}${navSessionStatus !== "all" ? `&status=${navSessionStatus}` : ""}${navSortSuffix}` : `?from=inbox&status=${navStatus}${navSortSuffix}`;
  const momentsParams = new URLSearchParams({ sort: params.get("sort") ?? "random", ...(params.get("seed") ? { seed: params.get("seed")! } : {}) });
  const backTo = fromMoments ? `/moments?${momentsParams}#moment-${params.get("captureId") ?? captureId}` : navFromSession ? `/sessions/${navSessionId}${navSessionStatus !== "all" || navSort !== "default" || navSeed ? `?${new URLSearchParams({ ...(navSessionStatus !== "all" ? { status: navSessionStatus } : {}), ...(navSort !== "default" ? { sort: navSort } : {}), ...(navSeed ? { seed: navSeed } : {}) })}` : ""}` : navFromInbox && (navStatus !== "inbox" || navSort !== "default" || navSeed) ? `/inbox?${new URLSearchParams({ ...(navStatus !== "inbox" ? { status: navStatus } : {}), ...(navSort !== "default" ? { sort: navSort } : {}), ...(navSeed ? { seed: navSeed } : {}) })}` : "/inbox";
  const goBack = () => {
    if (fromMoments) void navigate(backTo);
    else if (typeof window !== "undefined" && typeof window.history.state?.idx === "number" && window.history.state.idx > 0) navigate(-1);
    else void navigate(backTo);
  };
  const go = (step: 1 | -1) => {
    if (navIndex < 0) return;
    const target = navItems[navIndex + step];
    if (target) { setPendingStep(null); void navigate(`/captures/${target.id}${contextSearch}`); }
    else if (step === 1 && navList.hasNextPage && !navList.isFetchingNextPage) { setPendingStep(1); void navList.fetchNextPage(); }
  };
  useEffect(() => {
    if (pendingStep === 1 && navIndex >= 0 && navItems[navIndex + 1]) {
      setPendingStep(null);
      void navigate(`/captures/${navItems[navIndex + 1]!.id}${contextSearch}`);
    }
  }, [pendingStep, navIndex, navItems, navigate, contextSearch]);
  useEffect(() => {
    if (!navEnabled || viewerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || target.closest('[role="tablist"]'))) return;
      event.preventDefault();
      go(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
  const captureQuery = useQuery({ queryKey: ["capture", captureId], queryFn: () => getCapture(captureId), enabled: Boolean(captureId) });
  const sessionsQuery = useQuery({ queryKey: ["sessions", "all"], queryFn: listAllSessions });
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: { textContent: "", contextText: "", translation: "", personalNote: "", sourceType: "", sourceTitle: "", sourceDetail: "", sourceUrl: "", encounteredAt: "" } });
  const contextDraft = form.watch("contextText");
  const capture = captureQuery.data?.capture;
  const hydratedCaptureId = useRef<string | null>(null);
  useEffect(() => {
    if (!capture) return;
    const sameCapture = hydratedCaptureId.current === capture.id;
    hydratedCaptureId.current = capture.id;
    form.reset({ textContent: capture.kind === "text" ? capture.textContent : "", contextText: capture.contextText ?? "", translation: capture.translation ?? "", personalNote: capture.personalNote ?? "", sourceType: capture.sourceOverrides.sourceType ?? "", sourceTitle: capture.sourceOverrides.sourceTitle ?? "", sourceDetail: capture.sourceOverrides.sourceDetail ?? "", sourceUrl: capture.sourceOverrides.sourceUrl ?? "", encounteredAt: capture.sourceOverrides.encounteredAt ? toDateTimeLocalValue(capture.sourceOverrides.encounteredAt) : "" }, { keepDirtyValues: sameCapture });
  }, [capture, form]);
  useEffect(() => { const onBeforeUnload = (event: BeforeUnloadEvent) => { if (form.formState.isDirty) event.preventDefault(); }; window.addEventListener("beforeunload", onBeforeUnload); return () => window.removeEventListener("beforeunload", onBeforeUnload); }, [form.formState.isDirty]);
  const blocker = useBlocker(form.formState.isDirty);

  const mutation = useMutation({
    mutationFn: ({ values, status, captureId: targetId }: { values: FormValues; status?: CaptureStatus; captureId: string }) => updateCapture(targetId, {
      ...(status ? { status } : {}), ...(capture?.kind === "text" ? { textContent: emptyToNull(values.textContent) } : {}), contextText: emptyToNull(values.contextText), translation: emptyToNull(values.translation), personalNote: emptyToNull(values.personalNote), sourceType: emptyToNull(values.sourceType), sourceTitle: emptyToNull(values.sourceTitle), sourceDetail: emptyToNull(values.sourceDetail), sourceUrl: emptyToNull(values.sourceUrl), encounteredAt: values.encounteredAt ? fromDateTimeLocalValue(values.encounteredAt, capture?.sourceOverrides.encounteredAt) : null,
    }),
    onSuccess: async (data, variables) => { await queryClient.invalidateQueries({ queryKey: ["capture", variables.captureId] }); await queryClient.invalidateQueries({ queryKey: ["captures"] }); await queryClient.invalidateQueries({ queryKey: ["capture-counts"] }); await queryClient.invalidateQueries({ queryKey: ["stats-activity"] }); if (variables.captureId === activeCaptureId.current) form.reset(form.getValues()); toast.success(!variables.status && capture?.status === "inbox" && data.capture.status === "in_progress" ? "Saved. Moved to in progress." : variables.status === "curated" ? "Capture marked as curated." : "Capture saved."); },
  });
  const mutationCaptureId = mutation.variables?.captureId;
  useEffect(() => { if (mutationCaptureId && mutationCaptureId !== captureId && !mutation.isPending) mutation.reset(); }, [captureId, mutationCaptureId, mutation.isPending]);
  const saveErrorMessage = mutation.isError && mutation.variables?.captureId === captureId ? mutation.error.message : null;
  // Mark curated shares this mutation, but the floating bar can only retry a
  // details save. Its failures stay next to the action that caused them.
  const detailsSavePending = mutation.isPending && !mutation.variables?.status;
  const detailsSaveError = mutation.variables && !mutation.variables.status ? saveErrorMessage : null;
  const showSaveBar = form.formState.isDirty || detailsSavePending || detailsSaveError !== null;
  const handleSave = form.handleSubmit(values => mutation.mutate({ values, captureId }), () => { openCurationForm(); });
  const handleMarkCurated = form.handleSubmit(values => mutation.mutate({ values, status: "curated", captureId }), () => { openCurationForm(); });
  const statusMutation = useMutation({
    mutationFn: (status: CaptureStatus) => updateCapture(captureId, { status }),
    onSuccess: async data => {
      queryClient.setQueryData(["capture", captureId], current => {
        const cached = current as { capture: typeof capture } | undefined;
        return cached?.capture ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters, ...(cached.capture.imageUrl ? { imageUrl: cached.capture.imageUrl } : {}) } } : current;
      });
      await queryClient.invalidateQueries({ queryKey: ["captures"] });
      await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success("Status updated. Your unsaved fields are still here.");
    },
  });
  const deleteMutation = useMutation({ mutationFn: () => deleteCapture(captureId), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["captures"] }); await queryClient.invalidateQueries({ queryKey: ["capture-counts"] }); await queryClient.invalidateQueries({ queryKey: ["sessions"] }); await queryClient.invalidateQueries({ queryKey: ["stats-activity"] }); toast.success("Capture and linked encounters deleted."); await navigate(capture?.captureSessionId ? `/sessions/${capture.captureSessionId}` : "/inbox", { replace: true }); } });
  const sessionMutation = useMutation({ mutationFn: (captureSessionId: string | null) => setCaptureSession([captureId], captureSessionId, captureSessionId ? "adopt_destination" : "preserve_current"), onSuccess: async () => { const wasInbox = capture?.status === "inbox"; await Promise.all([queryClient.invalidateQueries({ queryKey: ["capture", captureId] }), queryClient.invalidateQueries({ queryKey: ["captures"] }), queryClient.invalidateQueries({ queryKey: ["capture-counts"] }), queryClient.invalidateQueries({ queryKey: ["sessions"] })]); toast.success(wasInbox ? "Session membership updated. Moved to in progress." : "Session membership updated."); } });
  const copyAiPrompt = async () => {
    if (!capture) return;
    try {
      await copyTextToClipboard(buildAiAnalysisPrompt(capture));
      setPromptCopied(true);
      toast.success(capture.kind === "text" ? "Analysis prompt copied. Paste it in your AI chat." : "Analysis prompt copied. Attach the screenshot in your AI chat.");
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setPromptCopied(false), 2000);
    } catch {
      toast.error("Could not copy the prompt.");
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
  const copyOcrPrompt = async (text: string) => {
    if (!capture) return false;
    try {
      await copyTextToClipboard(buildAiAnalysisPrompt(capture, { ocrText: text }));
    } catch {
      toast.error("Could not copy the prompt. The extracted text is still here — try again.");
      return false;
    }

    const merged = mergeOcrContext(form.getValues("contextText"), text);
    const shouldSave = merged.action !== "unchanged" || Boolean(form.formState.dirtyFields.contextText);
    if (!shouldSave) {
      toast.success("AI prompt copied. Context already has this subtitle.");
      return true;
    }

    const value = merged.value.trim();
    form.setValue("contextText", value, { shouldDirty: true, shouldValidate: true });
    openCurationForm();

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
          : "AI prompt copied. Context already matched the subtitle and is now saved.");
      return true;
    } catch {
      toast.error("AI prompt copied, but Context couldn't be saved. It's still in the form — save it manually.");
      return true;
    }
  };
  const shareImage = async () => {
    if (!capture || capture.kind !== "image" || !capture.imageUrl || sharePhase === "preparing") return;
    const currentId = capture.id;
    const prepared = preparedShare.current;
    if (prepared && prepared.captureId === currentId && sharePhase === "ready") {
      try {
        const outcome = await shareImageFile(prepared.file);
        if (activeCaptureId.current !== currentId) return;
        if (outcome === "shared") {
          preparedShare.current = null;
          setSharePhase("idle");
          toast.success("Image shared. Paste the copied prompt in your AI chat.");
        }
      } catch {
        if (activeCaptureId.current !== currentId) return;
        toast.error("Could not open the share sheet.");
      }
      return;
    }
    setSharePhase("preparing");
    try {
      const file = await fetchCaptureImageFile(currentId, capture.mimeType);
      if (activeCaptureId.current !== currentId) return;
      if (fileShareSupport(file) !== "shareable") {
        downloadImageFile(file);
        setSharePhase("idle");
        toast.success("Sharing isn't supported here — the image was downloaded instead.");
        return;
      }
      try {
        const outcome = await shareImageFile(file);
        if (activeCaptureId.current !== currentId) return;
        if (outcome === "shared") {
          preparedShare.current = null;
          setSharePhase("idle");
          toast.success("Image shared. Paste the copied prompt in your AI chat.");
        } else {
          setSharePhase("idle");
        }
      } catch (error) {
        if (activeCaptureId.current !== currentId) return;
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          preparedShare.current = { captureId: currentId, file };
          setSharePhase("ready");
          toast.success("Image ready — tap Share image again to open the share sheet.");
        } else {
          throw error;
        }
      }
    } catch {
      if (activeCaptureId.current !== currentId) return;
      preparedShare.current = null;
      setSharePhase("idle");
      toast.error("Could not prepare the image. Try again.");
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
        toast.success("Text shared. Send it in your AI chat.");
      } else if (outcome === "copied") {
        toast.success("Sharing isn't supported here — the prompt was copied instead.");
      }
    } catch {
      if (activeCaptureId.current !== currentId) return;
      toast.error("Could not open the share sheet.");
    } finally {
      setTextSharePending(false);
    }
  };

  if (captureQuery.isPending) return <main className="grid min-h-[calc(100dvh-80px)] lg:grid-cols-2"><Skeleton className="min-h-[55dvh]" /><div className="space-y-6 p-8"><Skeleton className="h-16 w-3/4" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div></main>;
  if (captureQuery.isError || !capture) return <main className="mx-auto max-w-3xl p-8"><Alert>{captureQuery.error?.message ?? "Capture not found."}</Alert></main>;

  return <main className="grid min-h-[calc(100dvh-80px)] w-full min-w-0 overflow-x-clip lg:grid-cols-[minmax(0,1.03fr)_minmax(0,0.97fr)]">
    <section className="flex min-w-0 flex-col bg-stage text-white lg:sticky lg:top-[80px] lg:h-[calc(100dvh-80px)] lg:min-h-[55dvh] lg:p-8 xl:p-12">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-0 lg:pt-0">
        <Button type="button" variant="ghost" className="w-fit border-white/35 text-white hover:bg-white/10" onClick={goBack}><ArrowLeft weight="bold" /> Back</Button>
        {navEnabled && navIndex >= 0 && <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex <= 0} onClick={() => go(-1)} aria-label="Previous capture"><ArrowLeft weight="bold" /></Button>
          <span className="min-w-16 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-white/70">{navIndex + 1} / {navList.hasNextPage ? `${navItems.length}+` : navItems.length}</span>
          <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex >= navItems.length - 1 && !navList.hasNextPage} onClick={() => go(1)} aria-label="Next capture"><ArrowRight weight="bold" /></Button>
        </div>}
      </div>
      {capture.kind === "text"
        ? <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto px-4 py-4 lg:px-0 lg:py-6">
          <figure className="flex max-h-full w-full flex-col overflow-hidden rounded-2xl border-2 border-sticker-ink bg-sticker-ivory p-6 text-sticker-ink shadow-hard-lg md:p-8">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-current/60">Text capture</p>
              <ReadAloudButton text={capture.textContent} />
            </div>
            <div className="mt-3 min-h-0 overflow-y-auto">
              <blockquote className="whitespace-pre-wrap text-lg leading-relaxed md:text-xl">{capture.textContent}</blockquote>
            </div>
          </figure>
        </div>
        : <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 py-4 lg:py-6">
          {capture.imageUrl
            ? <button type="button" className="grid w-full place-items-center cursor-zoom-in lg:w-auto" aria-label="Enlarge screenshot" onClick={openViewer}><img src={capture.imageUrl} alt="Screenshot being curated" className="max-h-[55dvh] w-full border-2 border-white/30 object-contain shadow-[10px_10px_0_rgba(255,255,255,0.08)] lg:max-h-full lg:w-auto lg:max-w-full" /></button>
            : <ImageBroken size={52} className="text-white/55" />}
          {capture.imageUrl && <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60 lg:hidden">Tap image to enlarge</p>}
        </div>}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 lg:px-0">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={() => void copyAiPrompt()} aria-live="polite">{promptCopied ? <><Check weight="bold" /> Copied</> : <><Copy weight="bold" /> Copy AI prompt</>}</Button>
          {capture.kind === "image" && capture.imageUrl && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={openOcrPrompt}><Scan weight="bold" /> Copy AI prompt + OCR</Button>}
          {capture.kind === "image" && capture.imageUrl && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={() => void shareImage()} disabled={sharePhase === "preparing"} aria-live="polite">{sharePhase === "preparing" ? "Preparing image…" : sharePhase === "ready" ? "Tap to share" : <><ShareNetwork weight="bold" /> Share image</>}</Button>}
          {capture.kind === "text" && capture.textContent && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={() => void shareText()} disabled={textSharePending} aria-live="polite"><ShareNetwork weight="bold" /> Share text</Button>}
        </div>
        {((capture.kind === "image" && capture.imageUrl) || (capture.kind === "text" && capture.textContent))
          ? <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">{capture.kind === "text" ? "Share the text to your AI chat — the prompt is included" : "Share the image for visual analysis, or use the OCR prompt without it"}</p>
          : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/25 px-4 py-4 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 lg:px-0 lg:pt-4"><span>{formatDate(capture.uploadedAt, { dateStyle: "medium", timeStyle: "short" })}</span><span>{form.formState.isDirty ? "Unsaved changes" : "All changes saved"}</span></div>
    </section>
    <section className={`min-w-0 px-5 pt-5 md:px-9 md:pt-9 xl:px-14 xl:pt-14 ${showSaveBar ? "pb-44 md:pb-36" : "pb-5 md:pb-9 xl:pb-14"}`}>
      <header className="flex min-w-0 flex-col gap-6 border-b-2 border-ink pb-8 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><h1 className="mt-4 text-[clamp(2.5rem,5vw,4.6rem)] font-black leading-[0.92] tracking-[-0.04em]">What happened here?</h1></div><div className="min-w-40"><HelpLabel label="capture status" help="Where this capture sits in your workflow: inbox, in progress, curated, or archived. Editing an inbox capture — fields, Session, or linked terms — moves it to in progress automatically.">Status</HelpLabel><Select value={capture.status} onValueChange={value => statusMutation.mutate(value as CaptureStatus)} disabled={statusMutation.isPending}><SelectTrigger className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="inbox">Inbox</SelectItem><SelectItem value="in_progress">In progress</SelectItem><SelectItem value="curated">Curated</SelectItem><SelectItem value="archived">Archived</SelectItem></SelectContent></Select>{capture.status !== "curated" && <Button type="button" className="mt-3 w-full" disabled={mutation.isPending} onClick={handleMarkCurated}><CheckCircle weight="bold" /> Mark curated</Button>}{saveErrorMessage !== null && capture.status !== "curated" && !formOpen && <p className="mt-2 text-sm font-semibold text-destructive">{saveErrorMessage}</p>}</div></header>
      <div className="mt-8 flex items-center justify-between gap-3 border-b-2 border-ink pb-4"><div><h2 className="text-xl font-black tracking-[-0.03em]">Curation details</h2><p className="mt-1 text-sm text-muted-foreground">Optional context, source, and notes for this capture.</p></div><Button type="button" variant="secondary" size="sm" onClick={toggleForm} aria-expanded={formOpen}>{formOpen ? "Hide" : "Show"} <CaretDown weight="bold" className={formOpen ? "rotate-180 transition-transform" : "transition-transform"} /></Button></div>
      <div className={formOpen ? "min-w-0" : "hidden"}><div className="mt-8 min-w-0 space-y-2"><HelpLabel label="session" help="Group this capture with one activity or source. Moving adopts that Session's source info; detaching keeps the current values on this capture.">Session</HelpLabel><Select value={capture.captureSessionId ?? "none"} onValueChange={value => sessionMutation.mutate(value === "none" ? null : value)} disabled={sessionMutation.isPending}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No Session</SelectItem>{sessionsQuery.data?.sessions.map(session => <SelectItem key={session.id} value={session.id}>{session.name || session.sourceTitle || "Untitled Session"}</SelectItem>)}</SelectContent></Select><p className="min-w-0 break-words text-xs text-muted-foreground">Moving adopts the destination Session metadata. Detaching preserves the current effective source fields.</p></div>
      <form className="grid min-w-0 gap-6 py-9 sm:grid-cols-2 [&>*]:min-w-0" onSubmit={handleSave}>
        {capture.kind === "text" && <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="textContent" label="text" help="The saved passage itself. It must not be empty.">Text</HelpLabel><Textarea id="textContent" rows={6} placeholder="The passage you saved" {...form.register("textContent")} /></div>}
        <div className="space-y-2 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <HelpLabel htmlFor="contextText" label="context" help="The sentence or dialogue around the term in this capture. Write what you saw or heard, in the original language, or extract it from the screenshot.">Context</HelpLabel>
              {capture.contextSource === "ocr" && (
                <Badge variant="secondary" className="font-mono text-[10px] uppercase tracking-[0.08em]" title="This Context was read from the screenshot by OCR. Edit it to make it yours.">
                  Auto-extracted
                </Badge>
              )}
            </div>
            {capture.kind === "image" && capture.imageUrl && (
              <Button type="button" variant="secondary" size="sm" onClick={openSubtitleExtraction}>
                <MagicWand weight="bold" /> Extract from screenshot
              </Button>
            )}
          </div>
          <MarkdownTextarea id="contextText" placeholder="The sentence or surrounding dialogue" previewValue={contextDraft} {...form.register("contextText")} />
          {capture.kind === "image" && capture.ocrStatus === "suggested" && capture.ocrText && !contextDraft?.trim() && (
            <div className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  OCR suggestion{capture.ocrConfidence !== null ? ` · ${capture.ocrConfidence}% confidence` : ""}
                </p>
                <Button type="button" variant="secondary" size="sm" onClick={() => form.setValue("contextText", capture.ocrText ?? "", { shouldDirty: true, shouldValidate: true })}>
                  Use suggestion
                </Button>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm italic text-muted-foreground">{capture.ocrText}</p>
            </div>
          )}
        </div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="translation" label="translation" help="Your own translation of the context above. Keep it in your own words; nothing is filled in automatically.">Translation</HelpLabel><MarkdownTextarea id="translation" placeholder="Your translation, in your own words" previewValue={form.watch("translation")} {...form.register("translation")} /></div>
        {capture.captureSessionId && <p className="min-w-0 break-words sm:col-span-2 rounded-xl border-2 border-ink bg-sticker-cyan/20 p-3 text-sm text-muted-foreground">These fields are capture-specific overrides. Blank fields inherit from <strong className="break-words">{capture.sessionName || "the Session"}</strong>.</p>}
        <div className="space-y-2"><HelpLabel htmlFor="sourceType" label="source type" help="What kind of source this is — film, series, article, book, conversation, and so on. Blank inherits the Session value.">Source type</HelpLabel><Input id="sourceType" placeholder={capture.sourceType || "Film, article, conversation…"} {...form.register("sourceType")} /></div>
        <div className="space-y-2"><HelpLabel htmlFor="sourceTitle" label="source title" help="The title of the source, for example the series or book name. Blank inherits the Session value.">Source title</HelpLabel><Input id="sourceTitle" placeholder={capture.sourceTitle ?? undefined} {...form.register("sourceTitle")} /></div>
        <div className="space-y-2"><HelpLabel htmlFor="sourceDetail" label="source detail" help="Episode, chapter, timestamp, or any detail locating the moment. Blank inherits the Session value.">Source detail</HelpLabel><Input id="sourceDetail" placeholder="Episode, timestamp, chapter…" {...form.register("sourceDetail")} /></div>
        <div className="space-y-2"><HelpLabel htmlFor="encounteredAt" label="encountered at" help="When you encountered this moment, if you know it. Blank inherits the Session value.">Encountered at</HelpLabel><Input id="encounteredAt" type="datetime-local" {...form.register("encounteredAt")} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="sourceUrl" label="source URL" help="Optional link to the source. Blank inherits the Session value.">Source URL</HelpLabel><div className="relative"><LinkSimple className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><Input id="sourceUrl" type="url" className="pl-10" placeholder="https://…" {...form.register("sourceUrl")} /></div>{form.formState.errors.sourceUrl && <p className="text-sm font-semibold text-destructive">{form.formState.errors.sourceUrl.message}</p>}</div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="personalNote" label="personal note" help="Anything you want to remember about this whole screenshot, as opposed to one specific term.">Personal note</HelpLabel><MarkdownTextarea id="personalNote" previewValue={form.watch("personalNote")} {...form.register("personalNote")} /></div>
        {saveErrorMessage !== null && formOpen && <Alert className="sm:col-span-2">{saveErrorMessage}</Alert>}
        <div className="flex flex-col-reverse gap-3 sm:col-span-2 sm:flex-row sm:justify-end"><Button type="submit" variant="secondary" disabled={mutation.isPending}><FloppyDisk weight="bold" /> Save changes</Button></div>
      </form></div>
      <section className="border-t-2 border-ink pt-9"><div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-end"><div><Sticker tone="purple"><NotePencil weight="bold" /> Terms in this moment</Sticker><h2 className="mt-4 text-3xl font-black tracking-[-0.035em]">Language worth keeping.</h2><p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">Link this moment to a canonical term while preserving the exact form and meaning you encountered.</p></div><TermDialog captureId={captureId} /></div><div className="mt-7"><EncounterList captureId={captureId} encounters={capture.encounters ?? []} /></div></section>
      <section className="mt-10 border-t-2 border-destructive pt-6"><AlertDialog><AlertDialogTrigger asChild><Button variant="destructive"><Trash /> Delete capture</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this capture permanently?</AlertDialogTitle><AlertDialogDescription>This removes the {capture.kind === "text" ? "text" : "image"}, notes, source overrides, and {capture.encounters?.length ?? 0} linked encounters. Canonical terms remain available.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate()}>Delete permanently</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></section>
      {showSaveBar && <div className="fixed left-3 right-3 bottom-[calc(92px_+_env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-card px-3 py-2 shadow-hard-lg md:bottom-[calc(16px_+_env(safe-area-inset-bottom))] lg:bottom-5 lg:left-[calc(50.75%+2.25rem)] lg:right-9 xl:left-[calc(50.75%+3.5rem)] xl:right-14"><span role="status" className="min-w-0 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{detailsSavePending ? "Saving…" : detailsSaveError !== null ? "Save failed — try again" : "Draft has unsaved changes"}</span><Button size="sm" className="shrink-0" disabled={mutation.isPending} onClick={handleSave}><FloppyDisk /> Save details</Button></div>}
    </section>
    <AlertDialog open={blocker.state === "blocked"}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Leave with unsaved changes?</AlertDialogTitle><AlertDialogDescription>Your edits to this capture have not been saved. Leaving now will discard them.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel onClick={() => blocker.reset?.()}>Keep editing</AlertDialogCancel><AlertDialogAction onClick={() => blocker.proceed?.()}>Discard and leave</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    {viewerOpen && capture.kind === "image" && capture.imageUrl && <div ref={viewerRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Screenshot viewer" className="fixed inset-0 z-[60] flex flex-col bg-ink/95 p-3 focus:outline-none" onClick={() => setViewerOpen(false)} onKeyDown={trapViewerTab}>
      <div className="flex items-center justify-between gap-3 pb-2"><p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">Pinch or + to zoom · arrows pan · 0 resets</p><Button type="button" variant="ghost" size="icon" aria-label="Close screenshot viewer" className="border-white/40 text-white hover:bg-white/10" onClick={() => setViewerOpen(false)}><X weight="bold" /></Button></div>
      <div className="grid min-h-0 flex-1 place-items-center overflow-hidden"><ZoomableImage src={capture.imageUrl} alt="Screenshot enlarged" /></div>
    </div>}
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
  </main>;
}
