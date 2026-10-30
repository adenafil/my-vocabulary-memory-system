import { ArrowLeft, ArrowRight, CaretDown, Check, Copy, ImageBroken, Scan, ShareNetwork } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { formatDate } from "@/lib/utils";
import type { Capture } from "@/types/api";

export type SharePhase = "idle" | "preparing" | "ready";

type CaptureStageProps = {
  capture: Capture;
  isMobile: boolean;
  isDirty: boolean;
  promptCopied: boolean;
  sharePhase: SharePhase;
  textSharePending: boolean;
  navEnabled: boolean;
  navIndex: number;
  navItemCount: number;
  navHasNextPage: boolean;
  onBack: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCopyPrompt: () => void;
  onOpenOcr: () => void;
  onShareImage: () => void;
  onShareText: () => void;
  onOpenViewer: (trigger: HTMLElement) => void;
};

/**
 * The dark media stage and its route-level chrome. On mobile the explicit
 * Hide/Show toggle tucks the whole stage away, leaving a slim bar with only the
 * toggle so the capture form can use the screen. Desktop always shows the
 * stage. Focus follows the toggle in both directions, and a breakpoint change
 * that unmounts the focused control hands focus back to the stage, so a
 * keyboard user is never dropped onto the document.
 */
export function CaptureStage({ capture, isMobile, isDirty, promptCopied, sharePhase, textSharePending, navEnabled, navIndex, navItemCount, navHasNextPage, onBack, onPrevious, onNext, onCopyPrompt, onOpenOcr, onShareImage, onShareText, onOpenViewer }: CaptureStageProps) {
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

  return <section onFocus={event => { lastStageFocus.current = event.target; }} className="capture-stage sticky top-[var(--header-offset)] z-10 flex max-h-[clamp(240px,60dvh,560px)] min-w-0 flex-col bg-stage text-white before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-stage before:content-[''] lg:sticky lg:top-[80px] lg:z-auto lg:h-[calc(100dvh-80px)] lg:max-h-none lg:min-h-[55dvh] lg:p-8 lg:before:hidden xl:p-12">
    {detailsHidden
      ? <div className="flex items-center justify-end px-4 py-3 lg:px-0">
        <Button ref={showButton} type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={() => setDetails(true)} aria-expanded="false">Show capture <CaretDown weight="bold" /></Button>
      </div>
      : <>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-0 lg:pt-0">
          <Button ref={backButton} type="button" variant="ghost" className="w-fit border-white/35 text-white hover:bg-white/10" onClick={onBack}><ArrowLeft weight="bold" /> Back</Button>
          {navEnabled && navIndex >= 0 && <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex <= 0} onClick={onPrevious} aria-label="Previous capture"><ArrowLeft weight="bold" /></Button>
            <span className="min-w-16 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-white/70">{navIndex + 1} / {navHasNextPage ? `${navItemCount}+` : navItemCount}</span>
            <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex >= navItemCount - 1 && !navHasNextPage} onClick={onNext} aria-label="Next capture"><ArrowRight weight="bold" /></Button>
          </div>}
        </div>
        {capture.kind === "text"
          ? <div className="grid min-h-0 flex-auto place-items-center overflow-y-auto px-4 py-4 lg:px-0 lg:py-6">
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
          : <div className="grid min-h-0 flex-auto place-items-center px-4 py-4 lg:px-0 lg:py-6">
            {capture.imageUrl
              ? <button type="button" className="flex max-h-full min-h-0 w-full cursor-zoom-in flex-col items-center justify-center gap-3" aria-label="Enlarge screenshot" onClick={event => onOpenViewer(event.currentTarget)}>
                <span className="capture-stage-shot" style={{ aspectRatio: capture.width && capture.height ? `${capture.width} / ${capture.height}` : undefined }}>
                  <img src={capture.imageUrl} alt="Screenshot being curated" decoding="async" fetchPriority="high" className="min-h-0 max-h-full max-w-full border-2 border-white/30 object-contain shadow-[6px_6px_0_rgba(255,255,255,0.08)] lg:shadow-[10px_10px_0_rgba(255,255,255,0.08)]" />
                </span>
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-white/60 lg:hidden">Tap image to enlarge</span>
              </button>
              : <ImageBroken size={52} className="text-white/55" />}
          </div>}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 lg:px-0">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onCopyPrompt} aria-live="polite">{promptCopied ? <><Check weight="bold" /> Copied</> : <><Copy weight="bold" /> Copy AI prompt</>}</Button>
            {capture.kind === "image" && capture.imageUrl && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onOpenOcr}><Scan weight="bold" /> Copy AI prompt + OCR</Button>}
            {capture.kind === "image" && capture.imageUrl && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onShareImage} disabled={sharePhase === "preparing"} aria-live="polite">{sharePhase === "preparing" ? "Preparing image…" : sharePhase === "ready" ? "Tap to share" : <><ShareNetwork weight="bold" /> Share image</>}</Button>}
            {capture.kind === "text" && capture.textContent && <Button type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={onShareText} disabled={textSharePending} aria-live="polite"><ShareNetwork weight="bold" /> Share text</Button>}
          </div>
          {((capture.kind === "image" && capture.imageUrl) || (capture.kind === "text" && capture.textContent))
            ? <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">{capture.kind === "text" ? "Share the text to your AI chat — the prompt is included" : "Share the image for visual analysis, or use the OCR prompt without it"}</p>
            : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/25 px-4 py-4 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 lg:px-0 lg:pt-4">
          <span className="capture-stage-date">{formatDate(capture.uploadedAt, { dateStyle: "medium", timeStyle: "short" })}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span>{isDirty ? "Unsaved changes" : "All changes saved"}</span>
            {isMobile && <Button ref={hideButton} type="button" variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" onClick={() => setDetails(false)} aria-expanded="true" aria-label="Hide capture">Hide <CaretDown weight="bold" className="rotate-180 transition-transform" /></Button>}
          </div>
        </div>
      </>}
  </section>;
}
