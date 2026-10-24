import { ArrowRight, ImageSquare, X, TextAlignLeft } from "@phosphor-icons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { listExploreCaptures, type MomentSort } from "@/features/captures/capture-api";
import { isDialogOpen } from "@/features/shortcuts/shortcuts";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { formatDate } from "@/lib/utils";

const positionKey = (sort: MomentSort, seed: string) => `moments-position:${sort}:${seed}`;
const documentSeedRegistry = new WeakMap<object, { navigationType: string | null; seed: string }>();
export function __resetMomentsSeedForTests() {
  if (typeof window !== "undefined") documentSeedRegistry.delete(window.document);
}
function createSeed() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replaceAll("-", "").slice(0, 12)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function savePosition(key: string, captureId: string, scrollTop: number) {
  try { window.sessionStorage.setItem(key, JSON.stringify({ captureId, scrollTop })); }
  catch { /* storage can be unavailable in private browsing */ }
}

function readPosition(key: string): { captureId: string; scrollTop: number } | null {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (typeof value === "object" && value !== null && "captureId" in value && typeof value.captureId === "string" && "scrollTop" in value && typeof value.scrollTop === "number") return { captureId: value.captureId, scrollTop: value.scrollTop };
  } catch { /* use the initial feed position */ }
  return null;
}

function ZoomViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const lastTap = useRef(0);
  const pointerStart = useRef<{ x: number; y: number; offset: { x: number; y: number } } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const pinchGesture = useRef(false);
  const image = useRef<HTMLImageElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focusReturn = useRef<HTMLElement | null>(null);
  useEffect(() => {
    focusReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    return () => focusReturn.current?.focus();
  }, []);
  const clamp = (next: { x: number; y: number }, scale: number) => {
    const maxX = Math.max(0, (((image.current?.offsetWidth ?? 0) * scale - (area.current?.offsetWidth ?? 0)) / 2) + 30);
    const maxY = Math.max(0, (((image.current?.offsetHeight ?? 0) * scale - (area.current?.offsetHeight ?? 0)) / 2) + 30);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  };
  const changeOffset = (next: { x: number; y: number }) => {
    offsetRef.current = next;
    setOffset(next);
  };
  const changeZoom = (next: number) => {
    const value = Math.min(4, Math.max(1, next));
    zoomRef.current = value;
    setZoom(value);
    changeOffset(value === 1 ? { x: 0, y: 0 } : clamp(offsetRef.current, value));
  };
  const endPointer = (pointerId: number) => {
    pointers.current.delete(pointerId);
    pinch.current = null;
    const remaining = [...pointers.current.values()][0];
    pointerStart.current = remaining && zoomRef.current > 1 ? { ...remaining, offset: offsetRef.current } : null;
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "+" || event.key === "=") changeZoom(zoom + 0.5);
      if (event.key === "-") changeZoom(zoom - 0.5);
      if (event.key === "0") changeZoom(1);
      if (event.key.startsWith("Arrow") && zoom > 1) {
        const step = 40;
        const delta = event.key === "ArrowLeft" ? { x: step, y: 0 } : event.key === "ArrowRight" ? { x: -step, y: 0 } : event.key === "ArrowUp" ? { x: 0, y: step } : { x: 0, y: -step };
        changeOffset(clamp({ x: offsetRef.current.x + delta.x, y: offsetRef.current.y + delta.y }, zoom));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, zoom]);
  return <div role="dialog" aria-modal="true" aria-label="Image detail viewer" tabIndex={-1} className="fixed inset-0 z-[70] flex flex-col bg-black/95 p-2 sm:p-4" onKeyDown={event => {
    if (event.key !== "Tab") return;
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>("button, [tabindex]:not([tabindex='-1'])")];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === event.currentTarget) { event.preventDefault(); last?.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === event.currentTarget)) { event.preventDefault(); first?.focus(); }
  }} onClick={onClose}>
    <div className="flex items-center justify-end gap-2" onClick={event => event.stopPropagation()}>
      <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" className="text-white hover:bg-white/15" onClick={() => changeZoom(zoom - 0.5)}>−</Button>
      <span className="min-w-12 text-center font-mono text-xs text-white">{Math.round(zoom * 100)}%</span>
      <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" className="text-white hover:bg-white/15" onClick={() => changeZoom(zoom + 0.5)}>+</Button>
      <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" className="text-white hover:bg-white/15" onClick={() => changeZoom(1)}>1:1</Button>
      <button ref={closeButton} type="button" aria-label="Close image viewer" className="inline-flex size-11 items-center justify-center text-white hover:bg-white/15" onClick={onClose}><X weight="bold" /></button>
    </div>
    <div ref={area} tabIndex={0} aria-label="Image zoom area; use arrow keys to pan" className="grid min-h-0 flex-1 touch-none place-items-center overflow-hidden" onClick={event => event.stopPropagation()} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (pointers.current.size === 2) { pinchGesture.current = true; const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: zoomRef.current }; } else if (zoomRef.current > 1) pointerStart.current = { x: event.clientX, y: event.clientY, offset: offsetRef.current }; }} onPointerMove={event => { if (!pointers.current.has(event.pointerId)) return; pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (pointers.current.size === 2 && pinch.current) { const [a, b] = [...pointers.current.values()]; changeZoom(pinch.current.zoom * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.distance)); } else if (zoomRef.current > 1 && pointerStart.current) changeOffset(clamp({ x: pointerStart.current.offset.x + event.clientX - pointerStart.current.x, y: pointerStart.current.offset.y + event.clientY - pointerStart.current.y }, zoomRef.current)); }} onPointerUp={event => endPointer(event.pointerId)} onPointerCancel={event => endPointer(event.pointerId)}>
      <img ref={image} src={src} alt={alt} draggable={false} onDoubleClick={() => changeZoom(zoomRef.current > 1 ? 1 : 2)} onTouchEnd={event => { if (pinchGesture.current || event.touches.length > 0 || event.changedTouches.length !== 1) { lastTap.current = 0; if (event.touches.length === 0) pinchGesture.current = false; return; } const now = Date.now(); if (now - lastTap.current < 300) changeZoom(zoomRef.current > 1 ? 1 : 2); lastTap.current = now; }} className="max-h-full max-w-full select-none object-contain transition-transform duration-150" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }} />
    </div>
  </div>;
}

export function ExplorePage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const pathAtMount = typeof window === "undefined" ? "/moments" : window.location.pathname;
  const [{ seed: feedSeed, reloadOverride }, setSeedState] = useState(() => {
    if (typeof window === "undefined") return { seed: createSeed(), reloadOverride: false };
    const documentRef = window.document;
    const navigation = typeof performance === "undefined" ? undefined : performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const prior = documentSeedRegistry.get(documentRef);
    const requested = params.get("seed")?.trim();
    let loadedPath = pathAtMount;
    if (navigation?.name) {
      try { loadedPath = new URL(navigation.name).pathname; } catch { /* retain current pathname */ }
    }
    const momentsReload = navigation?.type === "reload" && (loadedPath === "/moments" || loadedPath === "/explore") && !prior;
    // A URL seed identifies a feed when returning from another page, but the
    // first mount of a reloaded Moments document starts a new random order.
    // `prior` tracks whether Explore already mounted in this document, so the
    // sticky reload navigation entry only rotates the seed once.
    if (requested && !momentsReload) {
      documentSeedRegistry.set(documentRef, { navigationType: navigation?.type ?? null, seed: requested });
      return { seed: requested, reloadOverride: false };
    }
    if (prior && !momentsReload) return { seed: prior.seed, reloadOverride: false };
    const seed = createSeed();
    documentSeedRegistry.set(documentRef, { navigationType: navigation?.type ?? null, seed });
    return { seed, reloadOverride: momentsReload };
  });
  const sort: MomentSort = params.get("sort") === "oldest" || params.get("sort") === "newest" ? params.get("sort") as MomentSort : "random";
  const rawSeed = params.get("seed")?.trim();
  const stableSeed = sort === "random" ? reloadOverride ? feedSeed : rawSeed || feedSeed : undefined;
  const feed = useInfiniteQuery({
    queryKey: ["moments", sort, stableSeed ?? ""],
    queryFn: ({ pageParam }) => listExploreCaptures({ sort, ...(stableSeed ? { seed: stableSeed } : {}), ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const captures = feed.data?.pages.flatMap(page => page.captures) ?? [];
  const scroller = useRef<HTMLElement>(null);
  const restoredKey = useRef<string | null>(null);
  const requestedTarget = useRef<string | null>(null);
  const restoringTarget = useRef<{ key: string; captureId: string } | null>(null);
  const [activeId, setActiveId] = useState("");
  const [viewerCapture, setViewerCapture] = useState<{ src: string; alt: string } | null>(null);
  const stateKey = positionKey(sort, stableSeed || "ordered");

  useEffect(() => {
    if (sort !== "random") return;
    if (rawSeed === feedSeed) {
      if (reloadOverride) setSeedState(current => (current.reloadOverride ? { seed: current.seed, reloadOverride: false } : current));
      return;
    }
    if (reloadOverride || !rawSeed) {
      const next = new URLSearchParams(params);
      next.set("sort", "random");
      next.set("seed", feedSeed);
      void navigate({ pathname: location.pathname, search: `?${next}`, hash: location.hash }, { replace: true });
      return;
    }
    try {
      const navigation = typeof performance === "undefined" ? undefined : performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      documentSeedRegistry.set(window.document, { navigationType: navigation?.type ?? null, seed: rawSeed });
    } catch { /* keep the in-memory feed identity */ }
    requestedTarget.current = null;
    setSeedState({ seed: rawSeed, reloadOverride: false });
  }, [sort, params, rawSeed, feedSeed, reloadOverride, navigate, location.pathname, location.hash]);

  useEffect(() => {
    if (feed.isPending || feed.isError || restoredKey.current === stateKey || captures.length === 0) return;
    if (restoringTarget.current?.key !== stateKey) restoringTarget.current = null;
    const saved = readPosition(stateKey);
    const hashId = location.hash.startsWith("#moment-") ? location.hash.slice("#moment-".length) : "";
    if (hashId) requestedTarget.current = hashId;
    const targetCaptureId = requestedTarget.current || restoringTarget.current?.captureId || saved?.captureId;
    if (targetCaptureId) restoringTarget.current = { key: stateKey, captureId: targetCaptureId };
    const target = targetCaptureId && captures.some(capture => capture.id === targetCaptureId)
      ? document.getElementById(`moment-${targetCaptureId}`)
      : null;
    if (targetCaptureId && !target && feed.isFetchingNextPage) return;
    if (targetCaptureId && !target && feed.hasNextPage && !feed.isFetchingNextPage) {
      void feed.fetchNextPage();
      return;
    }
    if (target) {
      requestAnimationFrame(() => scroller.current?.scrollTo({ top: target.offsetTop, behavior: "instant" as ScrollBehavior }));
      setActiveId(targetCaptureId!);
      requestedTarget.current = null;
    } else if (targetCaptureId) {
      if (requestedTarget.current && feed.hasNextPage) return;
      restoringTarget.current = null;
      scroller.current?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      setActiveId(captures[0]!.id);
      requestedTarget.current = null;
    } else {
      if (scroller.current && scroller.current.scrollTop !== 0) scroller.current.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      setActiveId(captures[0]!.id);
    }
    restoredKey.current = stateKey;
  }, [captures, feed.fetchNextPage, feed.hasNextPage, feed.isError, feed.isFetchingNextPage, feed.isPending, stateKey, location.hash]);

  useEffect(() => {
    const root = scroller.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      const current = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      const id = current?.target.getAttribute("data-capture-id");
      if (!id) return;
      if (restoringTarget.current?.key === stateKey) {
        if (id !== restoringTarget.current.captureId) return;
        restoringTarget.current = null;
      }
      setActiveId(id);
      savePosition(stateKey, id, root.scrollTop);
      const index = captures.findIndex(capture => capture.id === id);
      if (index >= captures.length - 4 && feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage();
    }, { root, threshold: [0.55, 0.8] });
    root.querySelectorAll("[data-capture-id]").forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [captures, feed.fetchNextPage, feed.hasNextPage, feed.isFetchingNextPage, feed.isFetchNextPageError, stateKey]);

  const move = useCallback((step: -1 | 1) => {
    const index = captures.findIndex(capture => capture.id === activeId);
    const target = captures[index + step];
    if (target) document.getElementById(`moment-${target.id}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    else if (step > 0 && feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage();
  }, [activeId, captures, feed.fetchNextPage, feed.hasNextPage, feed.isFetchingNextPage, feed.isFetchNextPageError]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewerCapture || isDialogOpen()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, a, input, textarea, select, [role='combobox'], [data-moment-scroll-area]")) return;
      if (event.key === "ArrowDown" || event.key === "PageDown") { event.preventDefault(); move(1); }
      if (event.key === "ArrowUp" || event.key === "PageUp") { event.preventDefault(); move(-1); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [move, viewerCapture]);

  useEffect(() => {
    if (stableSeed) {
      try { window.sessionStorage.setItem("moments-active-seed", stableSeed); } catch { /* optional */ }
    }
  }, [stableSeed]);

  useEffect(() => {
    if (!viewerCapture) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setViewerCapture(null);
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onKeyDown); };
  }, [viewerCapture]);

  return <main className="mx-auto flex h-full min-h-0 w-full max-w-[1240px] flex-col overflow-hidden px-0 py-0 md:px-4 md:py-0">

    {feed.isPending && <div className="min-h-0 flex-1"><Skeleton className="h-full rounded-2xl border-2 border-ink/20" /></div>}
    {feed.isError && captures.length === 0 && <div className="space-y-3 p-4 sm:p-6"><Alert>{feed.error.message}</Alert><div className="flex flex-wrap gap-3"><Button variant="secondary" onClick={() => void feed.refetch()}>Try again</Button><Button asChild variant="secondary"><Link to="/inbox">Open inbox</Link></Button><Button asChild variant="ghost"><Link to="/terms">Browse terms</Link></Button></div></div>}
    {!feed.isPending && !feed.isError && captures.length === 0 && <div className="grid min-h-[55dvh] place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><div><IconSticker tone="yellow" size="lg" className="mx-auto"><ImageSquare size={30} weight="bold" /></IconSticker><h2 className="mt-4 text-2xl font-black">No moments yet</h2><p className="mt-2 max-w-md text-sm text-muted-foreground">Curate a capture and link at least one term to find it in this feed.</p><Button asChild variant="secondary" className="mt-5"><Link to="/inbox">Open inbox</Link></Button></div></div>}

    {captures.length > 0 && <div className="relative min-h-0 flex-1 overflow-hidden">
      <section ref={scroller} data-scroll-root="true" tabIndex={0} aria-label="Saved capture feed. Use the up and down arrow keys to move between captures." className="h-full min-h-0 snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-y-contain bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ scrollBehavior: "smooth" }}>
        {captures.map((capture, index) => <article key={capture.id} id={`moment-${capture.id}`} data-capture-id={capture.id} aria-label={`Moment ${index + 1}`} className="relative flex h-full min-h-0 snap-start snap-always flex-col overflow-hidden bg-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)] lg:grid-rows-1">
            <div className="grid min-h-0 place-items-center overflow-hidden border-b-2 border-ink bg-muted lg:border-b-0 lg:border-r-2">
              {capture.kind === "text" ? <div data-moment-scroll-area tabIndex={0} aria-label="Capture text" className="max-h-full overflow-y-auto p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-8"><Sticker tone="cyan"><TextAlignLeft weight="bold" /> Text capture</Sticker><blockquote className="mt-4 max-w-prose whitespace-pre-wrap break-words text-lg font-medium leading-relaxed sm:text-2xl">{capture.textContent}</blockquote></div> : capture.imageUrl ? <button type="button" aria-label="Open image viewer" className="grid h-full min-h-0 w-full cursor-zoom-in place-items-center bg-muted p-0" onClick={() => setViewerCapture({ src: capture.imageUrl!, alt: capture.contextText || capture.originalFilename || "Saved screenshot" })}><img src={capture.imageUrl} alt={capture.contextText || capture.originalFilename || "Saved screenshot context"} loading={index < 2 ? "eager" : "lazy"} className="h-full w-full object-contain drop-shadow-[0_1px_6px_rgb(0_0_0/0.25)]" /></button> : <div className="flex items-center gap-2 text-sm text-muted-foreground"><ImageSquare size={32} /> Image unavailable</div>}
            </div>
            <div className="flex min-h-0 flex-col overflow-hidden">
              <div data-moment-scroll-area tabIndex={0} aria-label={`Capture details, ${capture.encounters.length} linked terms`} className="min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {capture.contextText && <p className="border-l-2 border-ink pl-3 text-sm italic leading-relaxed text-muted-foreground">{capture.contextText}</p>}
              {capture.translation && <div className="mt-3"><Sticker tone="cyan">Translation</Sticker><p className="mt-2 text-sm leading-relaxed">{capture.translation}</p></div>}
              {capture.personalNote && <div className="mt-3"><Sticker tone="yellow">Capture note</Sticker><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{capture.personalNote}</p></div>}
              <div className="mt-4 divide-y-2 divide-ink border-y-2 border-ink">{capture.encounters.map(encounter => <section key={encounter.id} className="py-3 first:pt-3 last:pb-3">
                <div className="flex flex-wrap items-start justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><Link to={`/terms/${encounter.term.id}?from=moments&sort=${sort}${stableSeed ? `&seed=${encodeURIComponent(stableSeed)}` : ""}&captureId=${capture.id}`} className="break-words text-xl font-black underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{encounter.term.canonicalForm}</Link><PronounceButton text={encounter.term.canonicalForm} />{encounter.term.partOfSpeech && <Badge variant="secondary">{encounter.term.partOfSpeech}</Badge>}</div><RecognitionBadge value={encounter.recognition} /></div>
                {encounter.surfaceForm && <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2"><p className="min-w-0 break-words font-bold">“{encounter.surfaceForm}”</p><PronounceButton text={encounter.surfaceForm} label={`Play pronunciation of the form shown “${encounter.surfaceForm}”`} /></div>}
                {encounter.meaningInContext && <div className="mt-2"><Sticker tone="purple">Meaning here</Sticker><p className="mt-2 text-sm leading-relaxed">{encounter.meaningInContext}</p></div>}
                {encounter.term.generalNote && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Term note: {encounter.term.generalNote}</p>}
                {encounter.note && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Note: {encounter.note}</p>}
              </section>)}</div>
              </div>
              <div className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-t-2 border-ink bg-background px-4 py-3 sm:px-6"><span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{[([capture.sourceType, capture.sourceTitle, capture.sourceDetail].filter(Boolean).join(" · ") || capture.sessionName || "Saved context"), formatDate(capture.encounteredAt ?? capture.uploadedAt, { dateStyle: "medium" })].join(" · ")}</span><Button asChild variant="secondary" size="sm" className="shrink-0"><Link to={`/captures/${capture.id}?from=moments&sort=${sort}${stableSeed ? `&seed=${encodeURIComponent(stableSeed)}` : ""}&captureId=${capture.id}`}>Open capture <ArrowRight weight="bold" /></Link></Button></div>
            </div>
          </div>
        </article>)}
      </section>
    </div>}
    {feed.isFetchNextPageError && <div className="shrink-0 border-t-2 border-ink bg-background px-4 py-3"><Alert>{feed.error.message}<Button variant="secondary" size="sm" className="ml-3" onClick={() => void feed.fetchNextPage()}>Retry</Button></Alert></div>}
    {captures.length > 0 && feed.isRefetchError && !feed.isFetchNextPageError && <div className="shrink-0 border-t-2 border-ink bg-background px-4 py-3"><Alert>{feed.error.message}<Button variant="secondary" size="sm" className="ml-3" onClick={() => void feed.refetch()}>Retry</Button></Alert></div>}
    {feed.hasNextPage && feed.isFetchingNextPage && <p className="sr-only" role="status">Loading more captures…</p>}
    {viewerCapture && <ZoomViewer src={viewerCapture.src} alt={viewerCapture.alt} onClose={() => setViewerCapture(null)} />}
  </main>;
}
