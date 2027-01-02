import { ArrowLeft, ArrowRight, ChevronDown, Check, Copy, ImageOff, ImagePlus, LogOut, Scan, Share2, Captions } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { ReadAloudPassage, SpokenText } from "@/features/speech/read-aloud-passage";
import { formatSubtitleRange } from "@/lib/utils";
import type { Capture, CaptureFrame } from "@/types/api";
import { captureContentSupport } from "./capture-content";
import { readCaptureMediaViewPreference, readCapturePdfViewPreference, writeCaptureMediaViewPreference, writeCapturePdfViewPreference, type CapturePdfView } from "./capture-media-view";
import { isPdfPageCapture, splitPdfSpansIntoParagraphs, splitTextIntoThreadParagraphs } from "./thread-split";
import { useCaptureSwipe, type CaptureSwipeDirection } from "./use-capture-swipe";
import { youtubeThumbnailUrl, type YouTubeMoment } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

export type SharePhase = "idle" | "preparing" | "ready";

type MediaMode = "primary" | "video";

type CaptureStageProps = {
  capture: Capture;
  frames: CaptureFrame[];
  activeFrameIndex: number;
  moment: YouTubeMoment | null;
  momentPaused: boolean;
  isMobile: boolean;
  promptCopied: boolean;
  sharePhase: SharePhase;
  textSharePending: boolean;
  navEnabled: boolean;
  navIndex: number;
  navItemCount: number;
  navHasNextPage: boolean;
  showExit: boolean;
  onBack: () => void;
  onExit: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onFrameChange: (index: number) => void;
  onCopyPrompt: () => void;
  /** Returns focus to the prompt trigger after its vocabulary sheet closes. */
  copyPromptRef?: Ref<HTMLButtonElement>;
  onOpenOcr: () => void;
  onShareImage: () => void;
  onShareText: () => void;
  onOpenViewer: (trigger: HTMLElement) => void;
  /** Opens the content editor to replace or refill cleared image/text content. */
  onRefillContent?: () => void;
};

function hasPrimaryMedia(capture: Capture): boolean {
  return capture.kind === "text" ? Boolean(capture.textContent?.trim()) : Boolean(capture.imageUrl);
}

/**
 * Readable PDF paragraphs mirror the Thread: saved Thread items win, otherwise
 * split the page text with the same helper the Thread builder uses. This stays
 * read-only so the reading view never diverges from what a built Thread saves.
 */
function pdfReadingParagraphs(capture: Capture): string[] {
  if (capture.kind !== "image" || !isPdfPageCapture(capture)) return [];
  const thread = [...(capture.threadItems ?? [])]
    .sort((left, right) => left.position - right.position)
    .map((item) => item.text.trim())
    .filter(Boolean);
  if (thread.length > 0) return thread;
  if (capture.pdfTextSpans && capture.pdfTextSpans.length > 0) {
    const fromSpans = splitPdfSpansIntoParagraphs(capture.pdfTextSpans).map((item) => item.text.trim()).filter(Boolean);
    if (fromSpans.length > 0) return fromSpans;
  }
  const pageText = capture.pdfPageText?.trim();
  if (!pageText) return [];
  return splitTextIntoThreadParagraphs(pageText).map((item) => item.text.trim()).filter(Boolean);
}

function resolveInitialMediaMode(capture: Capture, moment: YouTubeMoment | null): MediaMode {
  if (!moment) return "primary";
  if (!hasPrimaryMedia(capture)) return "video";
  // Text captures stay reading-first; the remembered choice is for image frames.
  if (capture.kind !== "image") return "primary";
  return readCaptureMediaViewPreference() === "video" ? "video" : "primary";
}

/**
 * The dark media stage and its route-level chrome. On mobile the Hide/Show
 * control in the top bar tucks the whole stage away, leaving a slim bar so the
 * capture form can use the screen; the capture date lives in the details panel
 * instead of the stage. Desktop always shows the stage. Focus follows the
 * toggle in both directions, and a breakpoint change that unmounts the focused
 * control hands focus back to the stage, so a keyboard user is never dropped
 * onto the document.
 */
export function CaptureStage({ capture, frames, activeFrameIndex, moment, momentPaused, isMobile, promptCopied, sharePhase, textSharePending, navEnabled, navIndex, navItemCount, navHasNextPage, showExit, onBack, onExit, onPrevious, onNext, onFrameChange, onCopyPrompt, copyPromptRef, onOpenOcr, onShareImage, onShareText, onOpenViewer, onRefillContent }: CaptureStageProps) {
  // A merged moment can hold image-less source cues after its still exists.
  // Only frames with an image become slides; the rest stay in Curation details.
  const imageFrames = capture.kind === "image" ? frames.filter((frame) => frame.imageUrl !== null) : [];
  // `activeFrameIndex` addresses the full frame list, which can include
  // image-less source moments; map by id before indexing the image slides.
  const selectedFrame = frames[activeFrameIndex] ?? null;
  const selectedImageIndex = selectedFrame ? imageFrames.findIndex((frame) => frame.id === selectedFrame.id) : -1;
  const safeFrameIndex = selectedImageIndex >= 0 ? selectedImageIndex : 0;
  const activeFrame = imageFrames[safeFrameIndex] ?? null;
  const selectImageFrame = (imageIndex: number) => {
    const target = imageFrames[imageIndex];
    if (!target) return;
    const fullIndex = frames.findIndex((frame) => frame.id === target.id);
    if (fullIndex >= 0) onFrameChange(fullIndex);
  };
  const hasMultipleFrames = imageFrames.length > 1;
  const activeImageUrl = activeFrame ? activeFrame.imageUrl : (capture.kind === "image" ? capture.imageUrl : null);
  const activeWidth = activeFrame ? activeFrame.width : (capture.kind === "image" ? capture.width : null);
  const activeHeight = activeFrame ? activeFrame.height : (capture.kind === "image" ? capture.height : null);
  const activeFrameIsPrimary = activeFrame?.isPrimary ?? true;
  // A timestamp-only moment has no saved frame. The YouTube cover is only a
  // poster; the cue itself still comes from Generate still frame.
  const momentPosterUrl = activeImageUrl ?? (moment ? youtubeThumbnailUrl(moment, "maxresdefault") : null);
  const momentPosterFallbackUrl = activeImageUrl || !moment ? null : youtubeThumbnailUrl(moment);
  const momentPosterFit = activeImageUrl ? "contain" as const : "cover" as const;
  const hasPrimary = hasPrimaryMedia(capture);
  const canRefillContent = captureContentSupport(capture) === "supported";
  const momentKey = moment ? `${moment.videoId}:${moment.startMs}:${moment.endMs}` : "";
  const initialMediaMode = useMemo(
    () => resolveInitialMediaMode(capture, moment),
    // The moment's values are the stable identity; its object is rebuilt on saves.
    [capture.id, capture.kind, capture.imageUrl, capture.textContent, momentKey],
  );
  const [mediaChoice, setMediaChoice] = useState<{ captureId: string; mode: MediaMode } | null>(null);
  const activeMediaMode: MediaMode = mediaChoice?.captureId === capture.id ? mediaChoice.mode : initialMediaMode;
  const effectiveMediaMode: MediaMode = !moment ? "primary" : !hasPrimary ? "video" : activeMediaMode;
  const canSwitchMedia = Boolean(moment) && hasPrimary;
  const primaryMediaLabel = capture.kind === "text" ? "Text" : "Image";

  const chooseMediaMode = (next: MediaMode) => {
    setMediaChoice({ captureId: capture.id, mode: next });
    if (capture.kind === "image" && moment) {
      writeCaptureMediaViewPreference(next === "video" ? "video" : "image");
    }
  };

  const handleMediaSwitchKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "Home" && event.key !== "End") return;
    if (!canSwitchMedia) return;
    event.preventDefault();
    const next: MediaMode = event.key === "Home"
      ? "primary"
      : event.key === "End"
        ? "video"
        : effectiveMediaMode === "primary"
          ? "video"
          : "primary";
    chooseMediaMode(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-media-mode="${next}"]`)?.focus();
  };

  const pdfParagraphs = useMemo(() => pdfReadingParagraphs(capture), [capture]);
  const canReadPdfText = pdfParagraphs.length > 0;
  const [pdfViewChoice, setPdfViewChoice] = useState<{ captureId: string; view: CapturePdfView } | null>(null);
  const preferredPdfView: CapturePdfView = pdfViewChoice?.captureId === capture.id ? pdfViewChoice.view : readCapturePdfViewPreference();
  const effectivePdfView: CapturePdfView = canReadPdfText ? preferredPdfView : "page";
  const showPdfText = effectivePdfView === "text";
  const showPdfViewSwitch = canReadPdfText && effectiveMediaMode === "primary";
  const choosePdfView = (view: CapturePdfView) => {
    setPdfViewChoice({ captureId: capture.id, view });
    writeCapturePdfViewPreference(view);
  };
  const handlePdfViewKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next: CapturePdfView = event.key === "Home"
      ? "text"
      : event.key === "End"
        ? "page"
        : effectivePdfView === "text"
          ? "page"
          : "text";
    choosePdfView(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-pdf-view="${next}"]`)?.focus();
  };

  const [detailsOpen, setDetailsOpen] = useState(true);
  const detailsHidden = isMobile && !detailsOpen;
  const showButton = useRef<HTMLButtonElement>(null);
  const hideButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const lastStageFocus = useRef<HTMLElement | null>(null);
  const wasMobile = useRef(isMobile);
  const pendingFocus = useRef<"show" | "hide" | null>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    (target === "show" ? showButton : hideButton).current?.focus();
  }, [detailsOpen]);

  /**
   * A breakpoint change can unmount the focused control (the Hide toggle on
   * desktop, or every control while the stage is hidden), dropping focus onto
   * the document. Hand it back to the stage instead.
   */
  useEffect(() => {
    if (wasMobile.current === isMobile) return;
    wasMobile.current = isMobile;
    const previous = lastStageFocus.current;
    if (!previous || previous.isConnected) return;
    if (document.activeElement !== document.body) return;
    (detailsHidden ? showButton : backButton).current?.focus();
  }, [detailsHidden, isMobile]);

  const setDetails = (open: boolean) => {
    if (open === detailsOpen) return;
    pendingFocus.current = open ? "hide" : "show";
    setDetailsOpen(open);
  };

  /**
   * A horizontal drag slides the active image with the finger, then moves to
   * the next/previous frame or capture once the distance or flick threshold is
   * met. A short drag springs back; vertical reading, the frame thumbnail
   * scroller, and tap-to-enlarge stay with the browser and the buttons.
   */
  const canNextFrame = hasMultipleFrames && safeFrameIndex < imageFrames.length - 1;
  const canPreviousFrame = hasMultipleFrames && safeFrameIndex > 0;
  const canNextCapture = navEnabled && navIndex >= 0 && (navIndex < navItemCount - 1 || navHasNextPage);
  const canPreviousCapture = navEnabled && navIndex > 0;
  const canSwipeTo = (direction: CaptureSwipeDirection) => direction === 1
    ? canNextFrame || canNextCapture
    : canPreviousFrame || canPreviousCapture;
  const navigateSwipe = (direction: CaptureSwipeDirection) => {
    if (direction === 1) {
      if (canNextFrame) selectImageFrame(safeFrameIndex + 1);
      else if (canNextCapture) onNext();
      return;
    }
    if (canPreviousFrame) selectImageFrame(safeFrameIndex - 1);
    else if (canPreviousCapture) onPrevious();
  };
  const swipeSlidesMedia = effectiveMediaMode === "primary" && capture.kind === "image" && Boolean(activeImageUrl) && !showPdfText;
  const swipeResetKey = `${capture.id}:${activeFrame?.id ?? "primary"}:${effectiveMediaMode}:${showPdfText ? "text" : "page"}`;
  const { setSurfaceNode, setContentNode } = useCaptureSwipe({
    canNavigate: canSwipeTo,
    onNavigate: navigateSwipe,
    slidesContent: swipeSlidesMedia,
    resetKey: swipeResetKey,
  });
  /**
   * Arrow keys move inside the carousel while the media region has focus. At
   * either edge they continue to the neighbouring Capture, matching the swipe
   * behaviour. preventDefault also stops the page-level capture shortcut.
   */
  const handleMediaKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!hasMultipleFrames || event.defaultPrevented) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = safeFrameIndex + step;
    if (nextIndex >= 0 && nextIndex < imageFrames.length) {
      event.preventDefault();
      selectImageFrame(nextIndex);
      return;
    }
    if (!navEnabled) return;
    event.preventDefault();
    if (step === 1) onNext(); else onPrevious();
  };
  // Dragging across the PDF text layer selects words; that drag should not
  // also open the zoom viewer when the mouse comes back up.
  const handlePdfTextClick = (event: ReactMouseEvent<HTMLSpanElement>) => {
    if (!window.getSelection()?.toString()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const pdfTextSpans = capture.kind === "image" && activeFrameIsPrimary ? capture.pdfTextSpans ?? [] : [];
  const pdfPageAspect = activeWidth && activeHeight ? activeHeight / activeWidth : 1;

  return <section onFocus={event => { lastStageFocus.current = event.target; }} className="capture-stage sticky top-[var(--header-offset)] z-10 flex max-h-[clamp(240px,60dvh,560px)] min-w-0 flex-col bg-stage text-white before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-stage before:content-[''] lg:sticky lg:z-auto lg:h-[calc(100dvh_-_var(--header-offset))] lg:max-h-none lg:min-h-[55dvh] lg:p-8 xl:p-12">
    {detailsHidden
      ? <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 lg:px-0">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button ref={backButton} type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onBack}><ArrowLeft strokeWidth={2.25} /> Back</Button>
          {showExit && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onExit}><LogOut strokeWidth={2.25} /> Exit</Button>}
        </div>
        <Button ref={showButton} type="button" variant="ghost" size="sm" className="ml-auto shrink-0 border-white/35 text-white hover:bg-white/10" onClick={() => setDetails(true)} aria-expanded="false">Show capture <ChevronDown strokeWidth={2.25} /></Button>
      </div>
      : <>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-0 lg:pt-0">
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={backButton} type="button" variant="ghost" className="w-fit border-white/35 text-white hover:bg-white/10" onClick={onBack}><ArrowLeft strokeWidth={2.25} /> Back</Button>
            {showExit && <Button type="button" variant="ghost" className="w-fit border-white/35 text-white hover:bg-white/10" onClick={onExit}><LogOut strokeWidth={2.25} /> Exit</Button>}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {navEnabled && navIndex >= 0 && <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex <= 0} onClick={onPrevious} aria-label="Previous capture"><ArrowLeft strokeWidth={2.25} /></Button>
              <span className="min-w-16 text-center font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-white/70">{navIndex + 1} / {navHasNextPage ? `${navItemCount}+` : navItemCount}</span>
              <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex >= navItemCount - 1 && !navHasNextPage} onClick={onNext} aria-label="Next capture"><ArrowRight strokeWidth={2.25} /></Button>
            </div>}
            {isMobile && <Button ref={hideButton} type="button" variant="ghost" size="iconSm" className="border-white/35 text-white hover:bg-white/10" onClick={() => setDetails(false)} aria-expanded="true" aria-label="Hide capture"><ChevronDown strokeWidth={2.25} className="rotate-180" /></Button>}
          </div>
        </div>
        {/* Safe centering keeps tall pages scrollable from the top: center when
            the media fits, start-align when it overflows the scroll area. */}
        <div
          ref={setSurfaceNode}
          data-testid="capture-swipe-area"
          role="region"
          aria-label="Capture media"
          className="grid min-h-0 flex-auto touch-pan-y place-items-center-safe overflow-x-hidden overflow-y-auto px-4 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:px-0 lg:py-6"
          onKeyDown={handleMediaKeyDown}
        >
          {effectiveMediaMode === "video" && moment
            ? <div className="w-full">
              <YouTubeMomentPlayer
                moment={moment}
                posterUrl={momentPosterUrl}
                posterFallbackUrl={momentPosterFallbackUrl}
                posterFit={momentPosterFit}
                title={capture.sourceTitle}
                channel={capture.sourceDetail}
                paused={momentPaused}
                variant="stage"
              />
            </div>
            : capture.kind === "text"
              ? hasPrimary
                ? <figure className="flex max-h-full w-full flex-col overflow-hidden rounded-2xl border-2 border-sticker-ink bg-sticker-ivory p-6 text-sticker-ink shadow-hard-lg md:p-8">
                  <ReadAloudPassage text={capture.textContent ?? ""}>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
                      <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-current/60">Text capture</p>
                      <ReadAloudButton />
                    </div>
                    <div className="mt-3 min-h-0 overflow-y-auto">
                      <blockquote className="whitespace-pre-wrap text-lg leading-relaxed md:text-xl"><SpokenText text={capture.textContent ?? ""} /></blockquote>
                    </div>
                  </ReadAloudPassage>
                </figure>
                : <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-white/35 bg-white/5 p-6 text-center">
                  <ImageOff size={36} className="text-white/60" />
                  <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-white/60">Content cleared</p>
                  <p className="text-sm text-white/80">This capture has no saved text. Add a passage without losing its details or linked encounters.</p>
                  {canRefillContent && onRefillContent && <Button type="button" variant="secondary" size="sm" onClick={onRefillContent}>Add text</Button>}
                </div>
              : showPdfText
                ? <figure data-testid="pdf-text-reader" aria-label="PDF page text" className="flex max-h-full w-full flex-col overflow-hidden rounded-2xl border-2 border-sticker-ink bg-sticker-ivory p-6 text-sticker-ink shadow-hard-lg md:p-8">
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-sticker-ink/15 pb-3">
                    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-current/60">Page text</p>
                    {(capture.kind === "image" && (capture.pdfDocumentName || capture.pdfPageNumber)) && <p className="min-w-0 truncate font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-current/60">
                      {[capture.pdfDocumentName, capture.pdfPageNumber != null ? `p. ${capture.pdfPageNumber}${capture.pdfPageCount != null ? ` / ${capture.pdfPageCount}` : ""}` : null].filter(Boolean).join(" · ")}
                    </p>}
                  </div>
                  <div className="mt-4 min-h-0 overflow-y-auto pr-1">
                    <div className="space-y-5">
                      {pdfParagraphs.map((paragraph, index) => <section key={index} data-pdf-paragraph={index + 1} aria-label={`Paragraph p${index + 1}`}>
                        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-current/50">p{index + 1}</p>
                        <p className="mt-1 whitespace-pre-wrap break-words font-serif text-lg leading-relaxed md:text-xl">{paragraph}</p>
                      </section>)}
                    </div>
                  </div>
                </figure>
                : <div className="grid min-h-0 w-full min-w-0 place-items-center gap-3">
                  {activeImageUrl
                    ? <>
                      <button ref={setContentNode} type="button" className="flex max-h-full min-h-0 w-full min-w-0 cursor-zoom-in flex-col items-center justify-center" aria-label={hasMultipleFrames ? `Enlarge frame ${safeFrameIndex + 1}` : "Enlarge screenshot"} onClick={event => onOpenViewer(event.currentTarget)}>
                        <span className="capture-stage-shot relative" style={{ aspectRatio: activeWidth && activeHeight ? `${activeWidth} / ${activeHeight}` : undefined, containerType: "inline-size" }}>
                          <img src={activeImageUrl} alt={hasMultipleFrames ? `Frame ${safeFrameIndex + 1} of ${imageFrames.length} being curated` : "Screenshot being curated"} width={activeWidth ?? 1600} height={activeHeight ?? 1000} decoding="async" fetchPriority="high" className="h-full min-h-0 w-full border-2 border-white/30 object-contain shadow-[6px_6px_0_rgba(255,255,255,0.08)] lg:shadow-[10px_10px_0_rgba(255,255,255,0.08)]" />
                          {pdfTextSpans.length > 0 && <span data-testid="pdf-text-overlay" aria-label="Selectable PDF page text" onClick={handlePdfTextClick} className="absolute inset-0 overflow-hidden">
                            {pdfTextSpans.map((span, index) => <span
                              key={index}
                              className="absolute overflow-hidden whitespace-pre text-transparent selection:bg-sticker-yellow/50"
                              style={{
                                left: `${span.x * 100}%`,
                                top: `${span.y * 100}%`,
                                width: `${span.width * 100}%`,
                                height: `${span.height * 100}%`,
                                fontSize: `${span.height * 100 * pdfPageAspect}cqw`,
                                lineHeight: 1,
                              }}
                            >{span.text}</span>)}
                          </span>}
                        </span>
                      </button>
                      {hasMultipleFrames && <div className="flex w-full min-w-0 max-w-2xl flex-col items-center gap-2">
                        {capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && (
                          <p className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2 py-1 text-center font-mono text-[0.6875rem] tracking-[0.08em] text-white/75">
                            <Captions strokeWidth={2.25} /> {imageFrames.length} frames · {formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}
                          </p>
                        )}
                        <div data-testid="capture-frame-carousel" role="group" aria-label="Frames in this capture" className="flex w-full min-w-0 items-center justify-center gap-2">
                          <Button type="button" variant="ghost" size="iconSm" className="shrink-0 border-white/30 text-white hover:bg-white/10" disabled={safeFrameIndex === 0} onClick={() => selectImageFrame(safeFrameIndex - 1)} aria-label="Previous frame"><ArrowLeft strokeWidth={2.25} /></Button>
                          <div className="flex min-w-0 flex-1 items-center justify-start gap-1.5 overflow-x-auto px-0.5 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:justify-center">
                            {imageFrames.map((frame, index) => <button
                              key={frame.id}
                              type="button"
                              onClick={() => selectImageFrame(index)}
                              aria-label={`Show frame ${index + 1}${frame.subtitleStartMs !== null && frame.subtitleEndMs !== null ? `, ${formatSubtitleRange(frame.subtitleStartMs, frame.subtitleEndMs)}` : ""}`}
                              aria-pressed={index === safeFrameIndex}
                              className={`h-10 w-16 shrink-0 overflow-hidden rounded-md border-2 transition-[border-color,opacity,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${index === safeFrameIndex ? "border-sticker-ivory opacity-100 shadow-[2px_2px_0_rgba(255,255,255,0.28)]" : "border-white/25 opacity-60 hover:opacity-90"}`}
                            >
                              {frame.imageUrl
                                ? <img src={frame.imageUrl} alt="" width={frame.width ?? 1600} height={frame.height ?? 1000} loading="lazy" className="h-full w-full object-cover" />
                                : <span className="grid h-full place-items-center bg-white/10"><ImageOff size={14} /></span>}
                            </button>)}
                          </div>
                          <Button type="button" variant="ghost" size="iconSm" className="shrink-0 border-white/30 text-white hover:bg-white/10" disabled={safeFrameIndex === imageFrames.length - 1} onClick={() => selectImageFrame(safeFrameIndex + 1)} aria-label="Next frame"><ArrowRight strokeWidth={2.25} /></Button>
                          <span className="min-w-10 shrink-0 text-center font-mono text-[0.6875rem] tracking-[0.08em] text-white/65" aria-live="polite">{safeFrameIndex + 1} / {imageFrames.length}</span>
                        </div>
                      </div>}
                    </>
                    : capture.kind === "image"
                      ? <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-white/35 bg-white/5 p-6 text-center">
                        <ImageOff size={40} className="text-white/60" />
                        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-white/60">Content cleared</p>
                        <p className="text-sm text-white/80">This capture has no image. Add a new image without losing its details or linked encounters.</p>
                        {canRefillContent && onRefillContent && <Button type="button" variant="secondary" size="sm" onClick={onRefillContent}><ImagePlus strokeWidth={2.25} /> Add image</Button>}
                      </div>
                      : <ImageOff size={52} className="text-white/55" />}
                </div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 lg:px-0">
          <div className="flex flex-wrap items-center gap-2">
            {showPdfViewSwitch && <div
              role="radiogroup"
              aria-label="PDF view"
              aria-orientation="horizontal"
              className="relative inline-grid shrink-0 grid-cols-2 rounded-full border border-white/25 bg-white/10 p-0.5"
              onKeyDown={handlePdfViewKeyDown}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-sticker-ivory shadow-[1px_2px_0_rgba(0,0,0,0.28)] transition-transform duration-200 motion-reduce:transition-none ${effectivePdfView === "page" ? "translate-x-full" : "translate-x-0"}`}
              />
              <button
                type="button"
                role="radio"
                aria-checked={effectivePdfView === "text"}
                tabIndex={effectivePdfView === "text" ? 0 : -1}
                data-pdf-view="text"
                onClick={() => choosePdfView("text")}
                className={`relative z-10 min-h-9 rounded-full px-3.5 text-[0.6875rem] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${effectivePdfView === "text" ? "text-sticker-ink" : "text-white/70 hover:text-white"}`}
              >Text</button>
              <button
                type="button"
                role="radio"
                aria-checked={effectivePdfView === "page"}
                tabIndex={effectivePdfView === "page" ? 0 : -1}
                data-pdf-view="page"
                onClick={() => choosePdfView("page")}
                className={`relative z-10 min-h-9 rounded-full px-3.5 text-[0.6875rem] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${effectivePdfView === "page" ? "text-sticker-ink" : "text-white/70 hover:text-white"}`}
              >Page</button>
            </div>}
            {canSwitchMedia && <div
              role="radiogroup"
              aria-label="Media view"
              aria-orientation="horizontal"
              className="relative inline-grid shrink-0 grid-cols-2 rounded-full border border-white/25 bg-white/10 p-0.5"
              onKeyDown={handleMediaSwitchKeyDown}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-sticker-ivory shadow-[1px_2px_0_rgba(0,0,0,0.28)] transition-transform duration-200 motion-reduce:transition-none ${effectiveMediaMode === "video" ? "translate-x-full" : "translate-x-0"}`}
              />
              <button
                type="button"
                role="radio"
                aria-checked={effectiveMediaMode === "primary"}
                tabIndex={effectiveMediaMode === "primary" ? 0 : -1}
                data-media-mode="primary"
                onClick={() => chooseMediaMode("primary")}
                className={`relative z-10 min-h-9 rounded-full px-3.5 text-[0.6875rem] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${effectiveMediaMode === "primary" ? "text-sticker-ink" : "text-white/70 hover:text-white"}`}
              >{primaryMediaLabel}</button>
              <button
                type="button"
                role="radio"
                aria-checked={effectiveMediaMode === "video"}
                tabIndex={effectiveMediaMode === "video" ? 0 : -1}
                data-media-mode="video"
                onClick={() => chooseMediaMode("video")}
                className={`relative z-10 min-h-9 rounded-full px-3.5 text-[0.6875rem] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${effectiveMediaMode === "video" ? "text-sticker-ink" : "text-white/70 hover:text-white"}`}
              >Video</button>
            </div>}
            <Button ref={copyPromptRef} type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onCopyPrompt}>{promptCopied ? <><Check strokeWidth={2.25} /> Copied</> : <><Copy strokeWidth={2.25} /> Copy AI prompt</>}</Button>
            {capture.kind === "image" && activeImageUrl && activeFrameIsPrimary && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onOpenOcr}><Scan strokeWidth={2.25} /> Copy AI prompt + OCR</Button>}
            {capture.kind === "image" && activeImageUrl && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onShareImage} disabled={sharePhase === "preparing"}>{sharePhase === "preparing" ? "Preparing image…" : sharePhase === "ready" ? "Tap to share" : <><Share2 strokeWidth={2.25} /> Share image</>}</Button>}
            {capture.kind === "text" && hasPrimary && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onShareText} disabled={textSharePending}><Share2 strokeWidth={2.25} /> Share text</Button>}
            {capture.kind === "image" && !hasPrimary && effectiveMediaMode === "video" && canRefillContent && onRefillContent && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onRefillContent}><ImagePlus strokeWidth={2.25} /> Add image</Button>}
          </div>
          <p className="sr-only" aria-live="polite">
            {promptCopied ? "AI prompt copied." : sharePhase === "preparing" ? "Preparing image to share." : sharePhase === "ready" ? "Image ready to share." : textSharePending ? "Preparing text to share." : ""}
          </p>
          {!isMobile && (moment || hasPrimary)
            ? <p className="font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-white/60">{effectiveMediaMode === "video" ? "Loop the cue while you shadow the speaker, or open YouTube for the full player" : showPdfText ? "Read the page text, or switch to Page to check the scan" : capture.kind === "text" ? "Share the text to your AI chat — the prompt is included" : "Share the image for visual analysis, or use the OCR prompt without it"}</p>
            : null}
        </div>
      </>}
  </section>;
}
