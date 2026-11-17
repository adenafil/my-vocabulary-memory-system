import { Check, ImageSquare, Play, StackPlus, TextAlignLeft } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Sticker } from "@/components/ui/sticker";
import { CompactReadAloudButton } from "@/features/speech/compact-read-aloud-button";
import { isSpeechSupported } from "@/features/speech/speech";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { useLongPress, type LongPressHandlers } from "@/lib/use-long-press";
import { cn, formatDate, formatSubtitleTime } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { useMomentPreview } from "./moment-preview-context";
import { resolveYouTubeMoment } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

/** Waits out a cursor crossing a card instead of mounting a player for it. */
const HOVER_PREVIEW_DELAY_MS = 200;
/** A second tap inside this window plays with sound instead of opening detail. */
const DOUBLE_TAP_WINDOW_MS = 260;

function textExcerpt(value: string, limit = 140) {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > limit ? `${singleLine.slice(0, limit).trimEnd()}…` : singleLine;
}

function momentFrameStatusLabel(status: "queued" | "processing" | "failed") {
  if (status === "queued") return "Frame queued";
  if (status === "processing") return "Rendering frame";
  return "Frame failed";
}

type MomentCaptureLinkProps = {
  to: string;
  onOpen?: (() => void) | undefined;
  onPlay: () => void;
  className: string;
  id: string;
  children: ReactNode;
  interactionProps: Partial<LongPressHandlers>;
};

/**
 * A playable card keeps one click for curation and two for sound. The first
 * click waits out the double-tap window, so the second click can cancel the
 * trip instead of landing on the capture page. Keyboard activation and
 * modified clicks keep their native behavior.
 */
function MomentCaptureLink({ to, onOpen, onPlay, className, id, children, interactionProps }: MomentCaptureLinkProps) {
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
      onPlay();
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
  const contextTitle = markdownToPlainText(capture.contextText ?? "");
  const momentTimestamp = capture.kind === "moment" && capture.subtitleStartMs !== null
    ? formatSubtitleTime(capture.subtitleStartMs)
    : null;
  const title = capture.kind === "text"
    ? contextTitle || textExcerpt(capture.textContent) || "Uncurated encounter"
    : contextTitle || (capture.kind === "moment" ? "YouTube moment" : capture.originalFilename) || "Uncurated encounter";
  const sessionLabel = showSession ? `${capture.sessionName || "No Session"} · ` : "";
  // The control reads the context typed on the capture page, so it only shows
  // when that field has text. It stays put in selection mode so a card can be
  // listened to without losing the selection, and so reading continues when
  // selection begins.
  const readAloudText = contextTitle.trim();
  const showReadAloud = isSpeechSupported() && readAloudText.length > 0;
  // The suppression lives in the hook so the release click that lands on the
  // replacement selection button is swallowed as well.
  const longPress = useLongPress({
    onLongPress: () => {
      navigator.vibrate?.(8);
      onStartSelection?.();
    },
    disabled: selecting || !onStartSelection,
  });
  const interactionProps = onStartSelection ? longPress : {};
  const dimmed = dimUnselected && !selected;
  // A light tap is the whole selection gesture on a phone, so confirm it the
  // way the long-press entry does. Browsers without the API simply ignore it.
  const toggle = () => {
    navigator.vibrate?.(8);
    onToggle();
  };

  const moment = useMemo(() => resolveYouTubeMoment(capture), [capture]);
  const { active: previewActive, activate: activatePreview, deactivate: deactivatePreview } = useMomentPreview(capture.id);
  // Listening is the point of the preview, so start with sound. A deliberate
  // mute sticks until this card's preview closes.
  const [previewSound, setPreviewSound] = useState(true);
  const hoverTimer = useRef<number | null>(null);
  const lastPointerType = useRef<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimer.current === null) return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }, []);

  const closePreview = useCallback(() => {
    clearHoverTimer();
    deactivatePreview();
    setPreviewSound(true);
  }, [clearHoverTimer, deactivatePreview]);

  const playPreviewWithSound = useCallback(() => {
    if (!moment) return;
    clearHoverTimer();
    activatePreview();
    setPreviewSound(true);
  }, [moment, clearHoverTimer, activatePreview]);

  useEffect(() => () => clearHoverTimer(), [clearHoverTimer]);

  // Selection mode owns the tap, so a preview left over from hovering must not
  // reappear when the selection ends or a refetch re-renders the grid.
  useEffect(() => {
    if (!selecting) return;
    closePreview();
  }, [selecting, closePreview]);

  const openPreviewSoon = () => {
    if (!moment) return;
    clearHoverTimer();
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      // A preview already running belongs to this card: leave its sound state
      // alone so a deliberate mute survives focus moving between controls.
      if (previewActive) return;
      activatePreview();
      setPreviewSound(true);
    }, HOVER_PREVIEW_DELAY_MS);
  };

  // Touch has no hover. Leaving the preview unmounted keeps the second tap of
  // a double tap on the link, where it can cancel navigation and ask for sound.
  const previewHandlers = moment && !selecting ? {
    onPointerEnter: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "mouse") return;
      openPreviewSoon();
    },
    onPointerDownCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      lastPointerType.current = event.pointerType;
    },
    onFocus: () => {
      // Pointer focus is not a request to preview; keyboard focus is. Use the
      // same delay as hover so tabbing through a grid does not load a player
      // for every card it crosses.
      const pointerType = lastPointerType.current;
      lastPointerType.current = null;
      if (pointerType !== null) return;
      openPreviewSoon();
    },
    // A preview keeps playing once it starts. Leaving the card only cancels a
    // pending hover, never the playback the user is listening to.
    onBlur: () => {
      lastPointerType.current = null;
      clearHoverTimer();
    },
  } : {};

  // Native pointerleave only fires when the pointer truly leaves the card.
  // React's synthetic leave can fire while the pointer is still inside the
  // card's own preview, because pointerout may arrive without a relatedTarget.
  const hoverEnabled = Boolean(moment) && !selecting;
  useEffect(() => {
    const node = wrapperRef.current;
    if (!node || !hoverEnabled) return;
    const handlePointerLeave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearHoverTimer();
    };
    node.addEventListener("pointerleave", handlePointerLeave);
    return () => node.removeEventListener("pointerleave", handlePointerLeave);
  }, [hoverEnabled, clearHoverTimer]);

  const media = <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border-2 border-ink shadow-hard">
    {capture.kind === "text"
      ? <div className="grid h-full place-items-center bg-sticker-ivory p-5 text-left text-sticker-ink"><div className="min-w-0"><Sticker tone="cyan"><TextAlignLeft weight="bold" /> Text</Sticker><p className="mt-3 line-clamp-4 text-sm font-bold leading-snug">{textExcerpt(capture.textContent, 220)}</p></div></div>
      : capture.kind === "moment"
        ? <div className="flex h-full flex-col justify-between bg-sticker-ink p-4 text-left text-sticker-ivory">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <Sticker tone="yellow"><Play weight="fill" /> Moment</Sticker>
              <span className="shrink-0 font-mono text-[11px] font-bold uppercase tracking-wider text-sticker-ivory/80">{momentTimestamp ?? "YouTube"}</span>
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full border-2 border-sticker-ivory bg-sticker-yellow text-sticker-ink"><Play size={18} weight="fill" /></span>
              <p className="line-clamp-3 min-w-0 text-sm font-bold leading-snug">{textExcerpt(contextTitle || "Listen to this timestamped moment", 180)}</p>
            </div>
          </div>
        : capture.imageUrl ? <img src={capture.imageUrl} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center bg-muted text-muted-foreground"><ImageSquare size={40} /></div>}
    {/* The selected wash covers the largest surface of the tile, so the state
        survives a busy screenshot and sunlit phone screens. It sits below the
        badges, which keep their own contrast. */}
    <span aria-hidden className={`pointer-events-none absolute inset-0 bg-ring/20 transition-opacity duration-150 motion-reduce:transition-none ${selected ? "opacity-100" : "opacity-0"}`} />
    {selecting && <span aria-hidden className={`absolute left-2 top-2 z-10 grid size-8 place-items-center rounded-full border-2 border-ink shadow-hard-sm transition-colors ${selected ? "bg-ring text-background" : "bg-card text-muted-foreground"}`}>{selected && <Check size={16} weight="bold" />}</span>}
    {!selecting && capture.kind !== "moment" && capture.contextSource === "subtitle_auto" && <Sticker tone="yellow" className="absolute left-2 top-2">Auto caption</Sticker>}
    {capture.kind === "image" && (capture.frameCount ?? 0) > 1 && <span className="absolute bottom-2 left-2" aria-label={`${capture.frameCount} frames in this capture`}><Sticker tone="cyan"><ImageSquare size={11} weight="bold" /> {capture.frameCount} frames</Sticker></span>}
    {capture.kind === "moment" && (capture.frameCount ?? 0) > 1 && !capture.frameStatus && <span className="absolute bottom-2 left-2" aria-label={`${capture.frameCount} moments in this capture`}><Sticker tone="cyan"><StackPlus size={11} weight="bold" /> {capture.frameCount} moments</Sticker></span>}
    {capture.kind === "moment" && capture.frameStatus && <span className="absolute bottom-2 left-2"><Sticker tone={capture.frameStatus === "failed" ? "pink" : "cyan"}>{momentFrameStatusLabel(capture.frameStatus)}</Sticker></span>}
    <Sticker tone={selected ? "pink" : captureStatusTone(capture.status)} className="absolute right-2 top-2 z-10">{selected ? <><Check size={11} weight="bold" aria-hidden /> Selected</> : captureStatusLabel[capture.status]}</Sticker>
  </div>;

  const caption = <div className={`min-w-0 py-4 ${showReadAloud ? "pr-12" : ""}`}>
    <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{sessionLabel}{formatDate(capture.uploadedAt)}</p>
    <h2 className="mt-1 truncate text-base font-bold tracking-[-0.02em]">{title}</h2>
  </div>;

  // Kept outside the media control and in the same slot in both modes so it is
  // a stable sibling: selection mode must not unmount a passage mid-read.
  const readAloud = showReadAloud ? <CompactReadAloudButton text={readAloudText} className="absolute bottom-2 right-0 z-10" /> : null;

  // Dimming is a selection-mode aid only: it starts once at least one capture
  // is chosen, and keyboard focus restores the tile so a dimmed card is never
  // a dead end.
  const wrapperClass = cn("capture-tile group relative w-full min-w-0 transition-opacity duration-150 motion-reduce:transition-none", dimmed && "opacity-60 focus-within:opacity-100");

  if (selecting) {
    // Like a phone gallery: only the media toggles the capture. The caption and
    // the rest of the page are dismissal targets, handled by the page. The
    // read-aloud control is a button, so the page leaves it alone.
    return <div ref={wrapperRef} className={wrapperClass}>
      <div {...interactionProps} id={`capture-${capture.id}`} className={cn(
        "group block w-full min-w-0 select-none touch-manipulation border-t-2 border-ink pt-3 text-left outline-4 outline-offset-2 transition-[background-color,outline-color] duration-150 motion-reduce:transition-none [-webkit-touch-callout:none]",
        selected ? "rounded-2xl bg-ring/10 outline-ring" : highlighted ? "rounded-xl bg-sticker-yellow/25 outline-transparent" : "rounded-xl outline-transparent hover:bg-secondary/60",
      )}>
        <button type="button" onClick={toggle} aria-pressed={selected} aria-label={`${selected ? "Deselect" : "Select"} ${title}`} className="block w-full min-w-0 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/60">{media}</button>
        {caption}
      </div>
      {readAloud}
    </div>;
  }

  const cardClass = cn("group block w-full min-w-0 select-none touch-manipulation rounded-xl border-t-2 border-ink pt-3 transition-colors [-webkit-touch-callout:none]", highlighted ? "bg-sticker-yellow/25" : "hover:bg-secondary/60");

  return <div ref={wrapperRef} className={wrapperClass} {...previewHandlers}>
    {moment
      ? <MomentCaptureLink interactionProps={interactionProps} to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onOpen={onOpen} onPlay={playPreviewWithSound} className={cardClass}>{media}{caption}</MomentCaptureLink>
      : <Link {...interactionProps} to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onClick={onOpen} className={cardClass}>{media}{caption}</Link>}
    {readAloud}
    {/* The player is a sibling of the link, not a child: embedding interactive
        controls inside an anchor is invalid and would steal every tap. It also
        stays after the read-aloud control so selection mode keeps that control
        in the same slot instead of unmounting it mid-read. Clicks pass through
        to the link so one click still opens the capture and two clicks can
        unmute; only the preview's own controls opt back into pointer events. */}
    {previewActive && moment && !selecting && <div role="group" aria-label="Moment preview" className="pointer-events-none absolute inset-x-0 top-3.5 z-20 aspect-[16/10] overflow-hidden rounded-2xl border-2 border-ink bg-sticker-ink shadow-hard">
      <YouTubeMomentPlayer preview autoActivate moment={moment} posterUrl={capture.imageUrl} title={capture.sourceTitle} channel={capture.sourceDetail} soundOn={previewSound} onSoundChange={setPreviewSound} />
    </div>}
  </div>;
}
