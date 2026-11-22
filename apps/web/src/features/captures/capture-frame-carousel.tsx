import { ArrowLeft, ArrowRight, ImageBroken, MagnifyingGlassPlus } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type TouchEvent } from "react";
import { Button } from "@/components/ui/button";
import { Sticker } from "@/components/ui/sticker";
import { formatSubtitleRange } from "@/lib/utils";
import type { CaptureFrame } from "@/types/api";

const SWIPE_THRESHOLD = 56;

type CaptureFrameCarouselProps = {
  /** Frames from the API. Empty for an unmerged capture. */
  frames: CaptureFrame[] | undefined;
  /** Frame the encounter came from; the carousel opens on it. */
  initialFrameId?: string | null;
  fallbackImageUrl: string | null;
  alt: string;
  variant?: "full" | "compact";
  loading?: "lazy" | "eager";
  imageClassName?: string;
  onOpenViewer?: (input: { src: string; alt: string; trigger: HTMLElement }) => void;
  className?: string;
};

/**
 * The image area of a review card or encounter. It opens on the frame the
 * encounter came from, then lets the reader slide through the rest of the
 * merged moment with swipe, arrow keys, or the controls below.
 */
export function CaptureFrameCarousel({
  frames,
  initialFrameId,
  fallbackImageUrl,
  alt,
  variant = "full",
  loading = "lazy",
  imageClassName = "max-h-[70vh]",
  onOpenViewer,
  className = "",
}: CaptureFrameCarouselProps) {
  const imageFrames = useMemo<CaptureFrame[]>(() => {
    const loaded = (frames ?? []).filter((frame) => frame.imageUrl !== null);
    if (loaded.length > 0) return loaded;
    if (!fallbackImageUrl) return [];
    // An unmerged capture has no frame rows; show its display image as one slide.
    return [{
      id: initialFrameId ?? "primary",
      isPrimary: true,
      sourceCaptureId: "",
      imageUrl: fallbackImageUrl,
      mimeType: null,
      width: null,
      height: null,
      subtitleStartMs: null,
      subtitleEndMs: null,
      contextText: null,
      sourceUrl: null,
    }];
  }, [fallbackImageUrl, frames, initialFrameId]);

  const initialIndex = useMemo(() => {
    if (initialFrameId) {
      const match = imageFrames.findIndex((frame) => frame.id === initialFrameId);
      if (match >= 0) return match;
    }
    const primary = imageFrames.findIndex((frame) => frame.isPrimary);
    return primary >= 0 ? primary : 0;
  }, [imageFrames, initialFrameId]);

  const [index, setIndex] = useState(initialIndex);
  useEffect(() => setIndex(initialIndex), [initialIndex]);

  const safeIndex = imageFrames.length === 0 ? 0 : Math.min(Math.max(index, 0), imageFrames.length - 1);
  const active = imageFrames[safeIndex] ?? null;
  const hasMultiple = imageFrames.length > 1;
  const imageAlt = hasMultiple ? `${alt} — frame ${safeIndex + 1} of ${imageFrames.length}` : alt;

  const goTo = (next: number) => {
    if (imageFrames.length === 0) return;
    setIndex(Math.min(Math.max(next, 0), imageFrames.length - 1));
  };

  /**
   * A horizontal swipe moves between frames. The axis lock keeps vertical
   * reading intact, and the suppression window stops the swipe from also
   * opening the zoom viewer.
   */
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const suppressTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
  }, []);

  const handleSwipeStart = (event: TouchEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    if (!hasMultiple || event.touches.length !== 1) {
      swipeStart.current = null;
      return;
    }
    const touch = event.touches[0]!;
    swipeStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSwipeEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || !hasMultiple || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0]!;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
    if (dx < 0 && safeIndex < imageFrames.length - 1) goTo(safeIndex + 1);
    else if (dx > 0 && safeIndex > 0) goTo(safeIndex - 1);
    else return;
    suppressClick.current = true;
    if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
    suppressTimer.current = window.setTimeout(() => { suppressClick.current = false; }, 400);
  };

  const handleClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    if (suppressTimer.current !== null) window.clearTimeout(suppressTimer.current);
    event.preventDefault();
    event.stopPropagation();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!hasMultiple || event.defaultPrevented) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    goTo(safeIndex + (event.key === "ArrowRight" ? 1 : -1));
  };

  if (!active) {
    return <div className={`grid aspect-[16/10] place-items-center bg-muted text-muted-foreground ${className}`}>No image</div>;
  }

  const activeRange = active.subtitleStartMs !== null && active.subtitleEndMs !== null
    ? formatSubtitleRange(active.subtitleStartMs, active.subtitleEndMs)
    : null;
  const initialSlideIndex = initialFrameId ? imageFrames.findIndex((frame) => frame.id === initialFrameId) : -1;
  const showReturn = hasMultiple && initialSlideIndex >= 0 && initialSlideIndex !== safeIndex;

  const image = <img
    src={active.imageUrl ?? undefined}
    alt={imageAlt}
    width={active.width ?? 1600}
    height={active.height ?? 1000}
    loading={loading}
    decoding="async"
    fetchPriority={loading === "eager" ? "high" : undefined}
    className={`${imageClassName} w-full object-contain`}
  />;

  return <div className={className}>
    <div
      role="region"
      aria-label={hasMultiple ? `Capture frames, ${imageFrames.length} available` : "Capture image"}
      tabIndex={hasMultiple ? 0 : undefined}
      className="relative touch-pan-y overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      onTouchStart={handleSwipeStart}
      onTouchEnd={handleSwipeEnd}
      onTouchCancel={() => { swipeStart.current = null; suppressClick.current = false; }}
      onClickCapture={handleClickCapture}
      onKeyDown={handleKeyDown}
    >
      {onOpenViewer
        ? <button
          type="button"
          aria-label="Open image viewer"
          className="group relative grid w-full cursor-zoom-in place-items-center overflow-hidden bg-muted"
          onClick={(event) => onOpenViewer({ src: active.imageUrl!, alt: imageAlt, trigger: event.currentTarget })}
        >
          {image}
          {variant === "full" && <Sticker tone="yellow" className="pointer-events-none absolute right-3 top-3 transition-opacity opacity-0 max-sm:opacity-100 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100"><MagnifyingGlassPlus size={14} weight="bold" /> Tap to zoom</Sticker>}
        </button>
        : <div className="grid w-full place-items-center overflow-hidden bg-muted">{image}</div>}

      {activeRange && <p className="pointer-events-none absolute left-3 top-3 rounded-lg border-2 border-ink bg-card px-2 py-1 font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-foreground shadow-hard-sm">{activeRange}</p>}
    </div>

    {hasMultiple && <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-ink/10 px-4 py-3">
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" size="iconSm" disabled={safeIndex === 0} onClick={() => goTo(safeIndex - 1)} aria-label="Previous frame"><ArrowLeft weight="bold" /></Button>
        <span className="min-w-10 text-center font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground" aria-live="polite">{safeIndex + 1} / {imageFrames.length}</span>
        <Button type="button" variant="secondary" size="iconSm" disabled={safeIndex === imageFrames.length - 1} onClick={() => goTo(safeIndex + 1)} aria-label="Next frame"><ArrowRight weight="bold" /></Button>
      </div>
      {showReturn && <Button type="button" variant="ghost" size="sm" onClick={() => goTo(initialSlideIndex)}>Back to this term&apos;s frame</Button>}
    </div>}

    {hasMultiple && variant === "full" && <div role="group" aria-label="Frames in this capture" className="flex items-center justify-center gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {imageFrames.map((frame, frameIndex) => <button
        key={frame.id}
        type="button"
        onClick={() => goTo(frameIndex)}
        aria-label={`Show frame ${frameIndex + 1}${frame.subtitleStartMs !== null && frame.subtitleEndMs !== null ? `, ${formatSubtitleRange(frame.subtitleStartMs, frame.subtitleEndMs)}` : ""}`}
        aria-pressed={frameIndex === safeIndex}
        className={`relative h-12 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-[border-color,opacity,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${frameIndex === safeIndex ? "border-ink opacity-100 shadow-hard-sm" : "border-ink/20 opacity-60 hover:opacity-90"}`}
      >
        {frame.imageUrl
          ? <img src={frame.imageUrl} alt="" width={frame.width ?? 1600} height={frame.height ?? 1000} loading="lazy" className="h-full w-full object-cover" />
          : <span className="grid h-full place-items-center bg-muted"><ImageBroken size={14} /></span>}
        {frame.id === initialFrameId && <span aria-hidden="true" className="absolute bottom-1 right-1 size-1.5 rounded-full bg-sticker-purple ring-1 ring-card" />}
      </button>)}
    </div>}
  </div>;
}
