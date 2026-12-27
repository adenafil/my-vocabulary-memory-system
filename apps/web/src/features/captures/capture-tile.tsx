import { Check, Image, Play, LayersPlus, TextAlignStart } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Sticker } from "@/components/ui/sticker";
import { LoopContextButton } from "@/features/speech/loop-context-button";
import { getLoopingSpeech, getLoopingSpeechPlaybackFor, startLoopingSpeech, stopLoopingSpeech, subscribeToLoopingSpeech, subscribeToLoopingSpeechPlayback, toggleLoopingSpeech } from "@/features/speech/looping-speech-session";
import { HighlightedText } from "@/features/speech/read-aloud-passage";
import { isSpeechSupported } from "@/features/speech/speech";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { useLongPress, type LongPressHandlers } from "@/lib/use-long-press";
import { cn, formatDate } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { useCaptureIntentPrefetch } from "./capture-prefetch";
import { MomentTimestampBadge, YouTubeMomentThumbnail } from "./moment-thumbnail";
import { useMomentPreview, type MomentPreviewTarget } from "./moment-preview-context";
import { formatMomentTimestamp, isYouTubeCapture, resolveYouTubeMoment, youtubeThumbnailUrl } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

/** Waits out a cursor crossing a card instead of mounting a player for it. */
const HOVER_PREVIEW_DELAY_MS = 200;
/** A second tap inside this window runs the card's sound action instead of opening detail. */
const DOUBLE_TAP_WINDOW_MS = 260;

function textExcerpt(value: string, limit = 140) {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > limit ? `${singleLine.slice(0, limit).trimEnd()}…` : singleLine;
}

/**
 * Reveals the whole caption on hover or keyboard focus while the resting card
 * keeps its one-line clamp. Text captures opt out: their longer caption would
 * change the grid's row height on hover, focus, and selection. Tailwind
 * compiles `group-hover` behind `@media (hover: hover)`, so touch screens never
 * expand a card by tapping it.
 */
const nonTextTitleRevealClasses = "group-hover:overflow-visible group-hover:whitespace-normal group-hover:[text-overflow:clip] group-hover:break-words group-hover:leading-snug group-focus-within:overflow-visible group-focus-within:whitespace-normal group-focus-within:[text-overflow:clip] group-focus-within:break-words group-focus-within:leading-snug";

function momentFrameStatusLabel(status: "queued" | "processing" | "failed") {
  if (status === "queued") return "Frame queued";
  if (status === "processing") return "Rendering frame";
  return "Frame failed";
}

type CaptureCardLinkProps = {
  to: string;
  onOpen?: (() => void) | undefined;
  /** Runs on the second tap inside the window instead of opening the capture. */
  onDoubleTap: () => void;
  className: string;
  id: string;
  children: ReactNode;
  interactionProps: Partial<LongPressHandlers>;
};

/**
 * A card with a sound action keeps one click for curation and two for sound.
 * The first click waits out the double-tap window, so the second click can
 * cancel the trip instead of landing on the capture page. Keyboard activation
 * and modified clicks keep their native behavior.
 */
function CaptureCardLink({ to, onOpen, onDoubleTap, className, id, children, interactionProps }: CaptureCardLinkProps) {
  const navigate = useNavigate();
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    // Keyboard activation and modified clicks keep their native navigation and
    // skip the double-tap window, but still record the visit like before.
    if (modified || event.detail === 0) {
      onOpen?.();
      return;
    }

    event.preventDefault();
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      onDoubleTap();
      return;
    }

    timer.current = window.setTimeout(() => {
      timer.current = null;
      onOpen?.();
      navigate(to);
    }, DOUBLE_TAP_WINDOW_MS);
  };

  return <Link {...interactionProps} to={to} id={id} className={className} onClick={handleClick}>{children}</Link>;
}

type CaptureTileProps = {
  capture: Capture;
  selected: boolean;
  selecting: boolean;
  onToggle: () => void;
  onStartSelection?: () => void;
  showSession?: boolean;
  search?: string;
  highlighted?: boolean;
  /** Dims this tile while another capture in the grid is selected. */
  dimUnselected?: boolean;
  onOpen?: () => void;
};

export function CaptureTile({ capture, selected, selecting, onToggle, onStartSelection, showSession = true, search = "", highlighted = false, dimUnselected = false, onOpen }: CaptureTileProps) {
  const loopActive = useSyncExternalStore(subscribeToLoopingSpeech, getLoopingSpeech, () => null);
  const loopPlayback = useSyncExternalStore(subscribeToLoopingSpeechPlayback, () => getLoopingSpeechPlaybackFor(capture.id), () => null);
  const looping = loopActive?.id === capture.id;
  const loopRange = looping ? loopPlayback?.range ?? null : null;
  const contextTitle = markdownToPlainText(capture.contextText ?? "");
  const momentTimestamp = capture.kind === "moment" && capture.subtitleStartMs !== null
    ? formatMomentTimestamp(capture.subtitleStartMs)
    : null;
  const isTextCapture = capture.kind === "text";
  // A text card is a scanning surface, not a reader. Its title stays clamped
  // except while it is actively being read aloud, so hover, keyboard focus,
  // and selection never change the grid's row height but the spoken word can
  // scroll into view. Translation stays on the capture detail page; the caption
  // only shows the original Context or a passage excerpt. Image and moment
  // cards keep the reveal behavior.
  const passageTitle = textExcerpt(capture.textContent ?? "");
  const title = isTextCapture
    ? contextTitle || passageTitle || "Uncurated encounter"
    : contextTitle || (capture.kind === "moment" ? "YouTube moment" : capture.originalFilename) || "Uncurated encounter";
  const sessionLabel = showSession ? `${capture.sessionName || "No Session"} · ` : "";
  // The looping reader reads the Context typed on the capture page, so it only
  // offers itself when that field has text. YouTube captures already have a
  // video player and are left alone.
  const loopText = contextTitle.trim();
  const canLoop = isSpeechSupported() && loopText.length > 0 && !isYouTubeCapture(capture);
  const toggleContextLoop = useCallback(() => {
    if (!canLoop) return;
    toggleLoopingSpeech({ id: capture.id, text: loopText });
  }, [canLoop, capture.id, loopText]);

  const moment = useMemo(() => resolveYouTubeMoment(capture), [capture]);
  const preview = useMomentPreview(capture.id);
  const { active: previewActive, activate: activatePreview, deactivate: deactivatePreview, register: registerPreview, unregister: unregisterPreview, warm: warmPreview, setSoundOn: setPreviewSound } = preview;
  // A timestamp-only moment has no saved frame. The YouTube thumbnail keeps
  // the loading poster from becoming a black rectangle.
  const previewPosterUrl = capture.imageUrl ?? (moment ? youtubeThumbnailUrl(moment) : null);
  const previewPosterFit = capture.imageUrl ? "contain" as const : "cover" as const;
  const hoverTimer = useRef<number | null>(null);
  const lastPointerType = useRef<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLDivElement | null>(null);
  // Selection taps own the preview the way they own the Context loop. These
  // refs separate a preview started by the selection gesture from one left
  // over from hovering, so entering selection mode can silence the latter.
  const selectionPreviewRef = useRef(false);
  const pendingSelectionPlayRef = useRef(false);
  const intentPrefetch = useCaptureIntentPrefetch(capture, { enabled: !selecting });

  const previewTarget = useCallback((): MomentPreviewTarget | null => {
    const anchor = mediaRef.current;
    if (!moment || !anchor) return null;
    return {
      captureId: capture.id,
      moment,
      posterUrl: previewPosterUrl,
      posterFit: previewPosterFit,
      title: capture.sourceTitle,
      channel: capture.sourceDetail,
      anchor,
    };
  }, [capture.id, capture.sourceDetail, capture.sourceTitle, moment, previewPosterFit, previewPosterUrl]);

  // The shared provider needs every moment card in the grid before page-load
  // warming can choose the first videos. Registration updates in place so a
  // refetch does not close the card's open preview.
  useEffect(() => {
    const target = previewTarget();
    if (target) registerPreview(target);
    else unregisterPreview();
  }, [previewTarget, registerPreview, unregisterPreview]);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimer.current === null) return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }, []);

  const closePreview = useCallback(() => {
    clearHoverTimer();
    selectionPreviewRef.current = false;
    pendingSelectionPlayRef.current = false;
    deactivatePreview();
  }, [clearHoverTimer, deactivatePreview]);

  const playPreviewWithSound = useCallback(() => {
    const target = previewTarget();
    if (!target) return;
    clearHoverTimer();
    selectionPreviewRef.current = false;
    // A double tap or a selection is an explicit request for sound even when
    // the hover preview was muted or the card was not the previous owner.
    setPreviewSound(true);
    activatePreview(target);
  }, [previewTarget, clearHoverTimer, setPreviewSound, activatePreview]);

  /** Selection asks for the video the way a hold asks for the Context loop. */
  const startMomentPreview = useCallback(() => {
    const target = previewTarget();
    if (!target) return;
    clearHoverTimer();
    selectionPreviewRef.current = true;
    setPreviewSound(true);
    activatePreview(target);
  }, [previewTarget, clearHoverTimer, setPreviewSound, activatePreview]);

  /** Stops this card's preview without touching another card's owner. */
  const stopMomentPreview = useCallback(() => {
    clearHoverTimer();
    selectionPreviewRef.current = false;
    pendingSelectionPlayRef.current = false;
    deactivatePreview();
  }, [clearHoverTimer, deactivatePreview]);

  // A hold is both the selection entry and a request to hear this capture: the
  // Context loop for a passage, the video for a YouTube moment. The suppression
  // lives in the hook so the release click that lands on the replacement
  // selection button is swallowed as well.
  const longPress = useLongPress({
    onLongPress: () => {
      navigator.vibrate?.(8);
      if (moment) pendingSelectionPlayRef.current = true;
      else toggleContextLoop();
      onStartSelection?.();
    },
    disabled: selecting || !onStartSelection,
  });
  const interactionProps = onStartSelection ? longPress : {};
  const dimmed = dimUnselected && !selected;
  // A light tap is the whole selection gesture on a phone, so confirm it the
  // way the long-press entry does. Selecting also asks for that capture's
  // sound — the Context loop for a passage, the video for a moment — and
  // deselecting silences only that capture.
  const toggle = () => {
    navigator.vibrate?.(8);
    if (selected) {
      if (moment) stopMomentPreview();
      else stopLoopingSpeech(capture.id);
    } else if (moment) {
      startMomentPreview();
    } else if (canLoop) {
      startLoopingSpeech({ id: capture.id, text: loopText });
    }
    onToggle();
  };

  useEffect(() => () => clearHoverTimer(), [clearHoverTimer]);

  // Selection mode owns the tap, so a hover preview must not keep speaking
  // once the mode starts. A preview requested by the hold itself starts after
  // the card is actually selected.
  useEffect(() => {
    if (!selecting) return;
    if (pendingSelectionPlayRef.current) {
      pendingSelectionPlayRef.current = false;
      if (selected) startMomentPreview();
      return;
    }
    if (previewActive && !selectionPreviewRef.current) closePreview();
  }, [selecting, selected, previewActive, startMomentPreview, closePreview]);

  // Deselecting this card stops its video; deselecting another card leaves the
  // active preview alone because the provider only clears a matching owner.
  // Watching the edge matters: a sibling starting its own preview re-renders
  // this card with `selected` still false and must not silence the newcomer.
  const wasSelectedRef = useRef(selected);
  useEffect(() => {
    if (wasSelectedRef.current && !selected) stopMomentPreview();
    wasSelectedRef.current = selected;
  }, [selected, stopMomentPreview]);

  // Leaving selection mode closes the preview it opened, and any hover preview
  // that was waiting out the mode change.
  const wasSelectingRef = useRef(selecting);
  useEffect(() => {
    if (wasSelectingRef.current && !selecting) closePreview();
    wasSelectingRef.current = selecting;
  }, [selecting, closePreview]);

  const openPreviewSoon = () => {
    if (!moment) return;
    clearHoverTimer();
    // Start the player and its poster immediately. The delay only decides when
    // the overlay appears, not when the video begins loading.
    const warmTarget = previewTarget();
    if (warmTarget) warmPreview(warmTarget);
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      // A preview already running belongs to this card: leave its sound state
      // alone so a deliberate mute survives focus moving between controls.
      if (previewActive) return;
      const target = previewTarget();
      if (target) activatePreview(target);
    }, HOVER_PREVIEW_DELAY_MS);
  };

  // Touch has no hover. Leaving the preview unmounted keeps the second tap of
  // a double tap on the link, where it can cancel navigation and ask for sound.
  // The same handlers warm the detail query on intent, so a tap that becomes a
  // navigation does not wait for the capture page's first request.
  const previewHandlers = selecting ? {} : {
    onPointerEnter: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "mouse") return;
      intentPrefetch.schedule();
      openPreviewSoon();
    },
    onPointerDownCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      lastPointerType.current = event.pointerType;
      intentPrefetch.now();
      // A phone hold takes ~500ms to become selection. Start the player at
      // touch-down so the cue has a head start by the time it is visible.
      if (event.pointerType !== "mouse" && moment) {
        const target = previewTarget();
        if (target) warmPreview(target);
      }
    },
    onFocus: () => {
      // Pointer focus is not a request to preview; keyboard focus is. Use the
      // same delay as hover so tabbing through a grid does not load a player
      // for every card it crosses.
      const pointerType = lastPointerType.current;
      lastPointerType.current = null;
      if (pointerType !== null) return;
      intentPrefetch.now();
      openPreviewSoon();
    },
    // A preview keeps playing once it starts. Leaving the card only cancels a
    // pending hover, never the playback the user is listening to.
    onBlur: () => {
      lastPointerType.current = null;
      clearHoverTimer();
      intentPrefetch.cancel();
    },
  };

  // Native pointerleave only fires when the pointer truly leaves the card.
  // React's synthetic leave can fire while the pointer is still inside the
  // card's own preview, because pointerout may arrive without a relatedTarget.
  useEffect(() => {
    const node = wrapperRef.current;
    if (!node || selecting) return;
    const handlePointerLeave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearHoverTimer();
      intentPrefetch.cancel();
    };
    node.addEventListener("pointerleave", handlePointerLeave);
    return () => node.removeEventListener("pointerleave", handlePointerLeave);
  }, [selecting, clearHoverTimer, intentPrefetch]);

  const media = <div ref={mediaRef} data-capture-media className="relative aspect-[16/10] overflow-hidden rounded-2xl border-2 border-ink shadow-hard">
    {capture.kind === "text"
      ? <div className="grid h-full place-items-center bg-sticker-ivory p-5 text-left text-sticker-ink"><div className="min-w-0"><Sticker tone="cyan"><TextAlignStart strokeWidth={2.25} /> Text</Sticker><p className="mt-3 line-clamp-4 text-sm font-bold leading-snug">{textExcerpt(capture.textContent, 220)}</p></div></div>
      : capture.kind === "moment"
        ? <div className="relative h-full overflow-hidden bg-sticker-ink text-left text-sticker-ivory">
            {moment && <YouTubeMomentThumbnail moment={moment} className="absolute inset-0 h-full w-full object-cover" />}
            <Sticker tone="yellow" className="absolute left-3 top-3"><Play fill="currentColor" /> Moment</Sticker>
            <span aria-hidden className="absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-sm"><Play size={18} fill="currentColor" /></span>
            {momentTimestamp && <MomentTimestampBadge timestamp={momentTimestamp} className="absolute bottom-3 right-3" />}
          </div>
        : capture.imageUrl ? <img src={capture.imageUrl} alt="" width={capture.width ?? 1600} height={capture.height ?? 1000} loading="lazy" draggable={false} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center bg-muted text-muted-foreground"><Image size={40} /></div>}
    {/* The selected wash covers the largest surface of the tile, so the state
        survives a busy screenshot and sunlit phone screens. It sits below the
        badges, which keep their own contrast. */}
    <span aria-hidden className={`pointer-events-none absolute inset-0 bg-ring/20 transition-opacity duration-150 motion-reduce:transition-none ${selected ? "opacity-100" : "opacity-0"}`} />
    {selecting && <span aria-hidden className={`absolute left-2 top-2 z-10 grid size-8 place-items-center rounded-full border-2 border-ink shadow-hard-sm transition-colors ${selected ? "bg-ring text-background" : "bg-card text-muted-foreground"}`}>{selected && <Check size={16} strokeWidth={2.25} />}</span>}
    {!selecting && capture.kind !== "moment" && capture.contextSource === "subtitle_auto" && <Sticker tone="yellow" className="absolute left-2 top-2">Auto caption</Sticker>}
    {capture.kind === "image" && (capture.frameCount ?? 0) > 1 && <span className="absolute bottom-2 left-2" aria-label={`${capture.frameCount} frames in this capture`}><Sticker tone="cyan"><Image size={11} strokeWidth={2.25} /> {capture.frameCount} frames</Sticker></span>}
    {capture.kind === "moment" && (capture.frameCount ?? 0) > 1 && !capture.frameStatus && <span className="absolute bottom-2 left-2" aria-label={`${capture.frameCount} moments in this capture`}><Sticker tone="cyan"><LayersPlus size={11} strokeWidth={2.25} /> {capture.frameCount} moments</Sticker></span>}
    {capture.kind === "moment" && capture.frameStatus && <span className="absolute bottom-2 left-2"><Sticker tone={capture.frameStatus === "failed" ? "pink" : "cyan"}>{momentFrameStatusLabel(capture.frameStatus)}</Sticker></span>}
    <Sticker tone={selected ? "pink" : captureStatusTone(capture.status)} className="absolute right-2 top-2 z-10">{selected ? <><Check size={11} strokeWidth={2.25} aria-hidden /> Selected</> : captureStatusLabel[capture.status]}</Sticker>
  </div>;

  const caption = <div className={`min-w-0 py-4 ${canLoop ? "pr-12" : ""}`}>
    <p className="truncate font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">{sessionLabel}{formatDate(capture.uploadedAt)}</p>
    <h2 className={cn(
      "mt-1 text-base font-bold tracking-[-0.02em]",
      looping
        ? "whitespace-normal break-words leading-snug"
        : isTextCapture ? "line-clamp-2 break-words" : selected ? "break-words leading-snug" : "truncate",
      !isTextCapture && !selected && !looping && nonTextTitleRevealClasses,
    )}>{looping && loopRange ? <HighlightedText text={title} range={loopRange} /> : title}</h2>
  </div>;

  // Kept outside the media control and in the same slot in both modes so it is
  // a stable sibling: selection mode must not unmount a passage mid-read.
  const loopContext = canLoop ? <LoopContextButton captureId={capture.id} text={loopText} revealOnHover className="absolute bottom-2 right-0 z-10" /> : null;

  // The shared provider draws one overlay over the active card. A standalone
  // tile (tests, embedded surfaces without the provider) keeps its own player.
  const momentPreview = !preview.shared && previewActive && moment ? <div role="group" aria-label="Moment preview" className="pointer-events-none absolute inset-x-0 top-3.5 z-20 aspect-[16/10] overflow-hidden rounded-2xl border-2 border-ink bg-sticker-ink shadow-hard">
    <YouTubeMomentPlayer preview autoActivate moment={moment} posterUrl={previewPosterUrl} posterFit={previewPosterFit} title={capture.sourceTitle} channel={capture.sourceDetail} soundOn={preview.soundOn} onSoundChange={preview.setSoundOn} />
  </div> : null;

  // Dimming is a selection-mode aid only: it starts once at least one capture
  // is chosen, and keyboard focus restores the tile so a dimmed card is never
  // a dead end.
  const wrapperClass = cn("capture-tile cv-auto group relative w-full min-w-0 transition-opacity duration-150 motion-reduce:transition-none", dimmed && "opacity-60 focus-within:opacity-100");

  if (selecting) {
    // Like a phone gallery: only the media toggles the capture. The caption and
    // the rest of the page are dismissal targets, handled by the page. The
    // looping and preview controls are buttons, so the page leaves them alone.
    return <div ref={wrapperRef} className={wrapperClass} data-preview-active={previewActive ? "" : undefined}>
      <div {...interactionProps} id={`capture-${capture.id}`} className={cn(
        "group block w-full min-w-0 select-none touch-manipulation border-t-2 border-ink pt-3 text-left outline-4 outline-offset-2 transition-[background-color,outline-color] duration-150 motion-reduce:transition-none [-webkit-touch-callout:none]",
        selected ? "rounded-2xl bg-ring/10 outline-ring" : highlighted ? "rounded-xl bg-sticker-yellow/25 outline-transparent" : "rounded-xl outline-transparent hover:bg-secondary/60",
      )}>
        <button type="button" onClick={toggle} aria-pressed={selected} aria-label={`${selected ? "Deselect" : "Select"} ${title}`} className="block w-full min-w-0 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/60">{media}</button>
        {caption}
      </div>
      {loopContext}
      {momentPreview}
    </div>;
  }

  const cardClass = cn("group block w-full min-w-0 select-none touch-manipulation rounded-xl border-t-2 border-ink pt-3 transition-colors [-webkit-touch-callout:none]", highlighted ? "bg-sticker-yellow/25" : "hover:bg-secondary/60");

  return <div ref={wrapperRef} className={wrapperClass} data-preview-active={previewActive ? "" : undefined} {...previewHandlers}>
    {moment
      ? <CaptureCardLink interactionProps={interactionProps} to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onOpen={onOpen} onDoubleTap={playPreviewWithSound} className={cardClass}>{media}{caption}</CaptureCardLink>
      : canLoop
        ? <CaptureCardLink interactionProps={interactionProps} to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onOpen={onOpen} onDoubleTap={toggleContextLoop} className={cardClass}>{media}{caption}</CaptureCardLink>
        : <Link {...interactionProps} to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onClick={onOpen} className={cardClass}>{media}{caption}</Link>}
    {loopContext}
    {momentPreview}
  </div>;
}
