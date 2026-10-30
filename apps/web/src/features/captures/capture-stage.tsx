import { ArrowLeft, ArrowRight, Check, Copy, ImageBroken, Scan, ShareNetwork } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useChromeHidden } from "@/components/shell/chrome-visibility";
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
 * One row of the capture stage chrome. On mobile the grid wrapper animates its
 * own height down to zero, so the screenshot can take the stage while reading;
 * `inert` keeps the collapsed controls out of the tab order and the
 * accessibility tree.
 */
function StageChrome({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return <div className="capture-stage-chrome" data-hidden={hidden} inert={hidden || undefined}><div className="min-h-0 overflow-hidden">{children}</div></div>;
}

/**
 * The dark media stage and its route-level chrome. It owns the shared
 * visibility read so the rest of the capture page (the curation form) does not
 * re-render when the header tucks away.
 */
export function CaptureStage({ capture, isMobile, isDirty, promptCopied, sharePhase, textSharePending, navEnabled, navIndex, navItemCount, navHasNextPage, onBack, onPrevious, onNext, onCopyPrompt, onOpenOcr, onShareImage, onShareText, onOpenViewer }: CaptureStageProps) {
  const chromeHidden = useChromeHidden();
  const stageChromeHidden = isMobile && chromeHidden;
  return <section className="capture-stage sticky top-[var(--header-offset)] z-10 flex max-h-[clamp(240px,60dvh,560px)] min-w-0 flex-col bg-stage text-white before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-stage before:content-[''] lg:sticky lg:top-[80px] lg:z-auto lg:h-[calc(100dvh-80px)] lg:max-h-none lg:min-h-[55dvh] lg:p-8 lg:before:hidden xl:p-12">
    <StageChrome hidden={stageChromeHidden}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 lg:px-0 lg:pt-0">
        <Button type="button" variant="ghost" className="w-fit border-white/35 text-white hover:bg-white/10" onClick={onBack}><ArrowLeft weight="bold" /> Back</Button>
        {navEnabled && navIndex >= 0 && <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex <= 0} onClick={onPrevious} aria-label="Previous capture"><ArrowLeft weight="bold" /></Button>
          <span className="min-w-16 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-white/70">{navIndex + 1} / {navHasNextPage ? `${navItemCount}+` : navItemCount}</span>
          <Button variant="ghost" size="sm" className="border-white/35 text-white hover:bg-white/10" disabled={navIndex >= navItemCount - 1 && !navHasNextPage} onClick={onNext} aria-label="Next capture"><ArrowRight weight="bold" /></Button>
        </div>}
      </div>
    </StageChrome>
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
          ? <button type="button" className="capture-stage-image flex max-h-full min-h-0 w-full cursor-zoom-in flex-col items-center justify-center gap-3" data-chrome-hidden={stageChromeHidden} aria-label="Enlarge screenshot" onClick={event => onOpenViewer(event.currentTarget)}>
            <span className="capture-stage-shot" style={{ aspectRatio: capture.width && capture.height ? `${capture.width} / ${capture.height}` : undefined }}>
              <img src={capture.imageUrl} alt="Screenshot being curated" decoding="async" fetchPriority="high" className="min-h-0 max-h-full max-w-full border-2 border-white/30 object-contain shadow-[6px_6px_0_rgba(255,255,255,0.08)] lg:shadow-[10px_10px_0_rgba(255,255,255,0.08)]" />
            </span>
            <span className="capture-stage-hint shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-white/60 lg:hidden" data-hidden={stageChromeHidden} aria-hidden={stageChromeHidden || undefined}>
              <span className="min-h-0 overflow-hidden">Tap image to enlarge</span>
            </span>
          </button>
          : <ImageBroken size={52} className="text-white/55" />}
      </div>}
    <StageChrome hidden={stageChromeHidden}>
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
    </StageChrome>
    <StageChrome hidden={stageChromeHidden}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/25 px-4 py-4 font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 lg:px-0 lg:pt-4"><span>{formatDate(capture.uploadedAt, { dateStyle: "medium", timeStyle: "short" })}</span><span>{isDirty ? "Unsaved changes" : "All changes saved"}</span></div>
    </StageChrome>
  </section>;
}
