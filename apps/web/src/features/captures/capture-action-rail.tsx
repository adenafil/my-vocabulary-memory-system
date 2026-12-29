import * as SelectPrimitive from "@radix-ui/react-select";
import { Eye, Flag, GripHorizontal, Image, Pencil, BadgeCheck, CirclePlus, ClipboardPaste, SlidersHorizontal, Trash, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem } from "@/components/ui/select";
import { useMediaQuery } from "@/lib/use-media-query";
import { captureStatusLabel, captureStatusTone, TONE_INK, TONE_SOFT } from "@/lib/tones";
import { cn, formatSubtitleRange } from "@/lib/utils";
import type { Capture, CaptureStatus } from "@/types/api";
import {
  CAPTURE_ACTION_RAIL_CLICK_SUPPRESSION_MS,
  CAPTURE_ACTION_RAIL_DRAG_THRESHOLD,
  CAPTURE_ACTION_RAIL_KEYBOARD_STEP,
  CAPTURE_ACTION_RAIL_MARGIN,
  clampRailCoordinate,
  clampRailFraction,
  railDockX,
  railFractionFromTop,
  railTopFromFraction,
  readCaptureActionRailDock,
  readCaptureActionRailOpen,
  snapCaptureActionRailSide,
  writeCaptureActionRailDock,
  writeCaptureActionRailOpen,
  type CaptureActionRailDock,
} from "./capture-action-rail-dock";

const RAIL_TILE_CLASS = "flex min-h-[3.75rem] w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 py-1.5 text-center font-mono text-[0.5625rem] font-bold uppercase leading-[1.12] tracking-[0.08em] transition-[transform,box-shadow,background-color,color] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 md:text-[0.625rem] [&_svg]:size-5 [&_svg]:shrink-0";

const COMPACT_RAIL_WIDTH = 80;
const COMPACT_RAIL_HEIGHT = 88;
const DESKTOP_RAIL_WIDTH = 84;
const DESKTOP_RAIL_MAX_HEIGHT = 420;
const RAIL_PANEL_GAP = 6;
const RAIL_PANEL_FLIP_SPACE = 220;
const RAIL_OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog[open], [role="listbox"], [role="menu"]';
// Inline as well as the utility class so layered CSS or a global button
// reset can never let a mobile browser turn the drag into a page scroll.
const RAIL_DRAG_TOUCH_STYLE: CSSProperties = { touchAction: "none" };

type ViewportSize = { width: number; height: number };
type RailSize = { width: number; height: number };
type RailGesture = {
  pointerId: number;
  startX: number;
  startY: number;
  startLeft: number;
  startTop: number;
  width: number;
  height: number;
  moved: boolean;
};

function readViewportSize(): ViewportSize {
  if (typeof window === "undefined") return { width: 1024, height: 768 };
  return {
    width: window.innerWidth || document.documentElement?.clientWidth || 1024,
    height: window.innerHeight || document.documentElement?.clientHeight || 768,
  };
}

function fallbackRailSize(isCompact: boolean, viewportHeight: number, desktopOpen = true): RailSize {
  if (isCompact || !desktopOpen) return { width: isCompact ? COMPACT_RAIL_WIDTH : DESKTOP_RAIL_WIDTH, height: COMPACT_RAIL_HEIGHT };
  return {
    width: DESKTOP_RAIL_WIDTH,
    height: Math.min(DESKTOP_RAIL_MAX_HEIGHT, Math.max(120, viewportHeight - CAPTURE_ACTION_RAIL_MARGIN * 2)),
  };
}

/** Shared tile used by the rail and by dialogs that need a custom trigger. */
export function CaptureRailButton({ icon, label, danger = false, className, ref, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode;
  label: ReactNode;
  danger?: boolean;
  ref?: React.Ref<HTMLButtonElement> | undefined;
}) {
  return <button
    ref={ref}
    type="button"
    className={cn(
      RAIL_TILE_CLASS,
      danger
        ? "border-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
        : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground",
      className,
    )}
    {...props}
  >
    {icon}
    <span className="max-w-full break-words">{label}</span>
  </button>;
}

/** Shared delete confirmation so the rail tile and Ctrl/Cmd+D open the same alert. */
export function CaptureDeleteDialog({ capture, open, onOpenChange, onDelete, deletePending = false, returnFocus }: {
  capture: Capture;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  deletePending?: boolean;
  returnFocus?: React.RefObject<HTMLElement | null>;
}) {
  return <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent data-capture-shortcut-layer="delete" onCloseAutoFocus={event => {
      const target = returnFocus?.current;
      if (!target?.isConnected) return;
      event.preventDefault();
      target.focus();
    }}>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete this capture permanently?</AlertDialogTitle>
        <AlertDialogDescription>
          This removes the {capture.kind === "text" ? "text" : capture.kind === "moment" ? "timestamped moment" : "image"}, notes, source overrides, and {capture.encounters?.length ?? 0} linked encounters. Canonical terms remain available.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
        <AlertDialogAction disabled={deletePending} onClick={onDelete}>Delete permanently</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

type CaptureActionRailProps = {
  capture: Capture;
  onAddTerm: () => void;
  onPasteAiResult: () => void;
  onStatusChange: (status: CaptureStatus) => void;
  statusPending?: boolean;
  onMarkCurated: () => void;
  markCuratedPending?: boolean;
  onShowDetails: () => void;
  showDetailsRef?: React.Ref<HTMLButtonElement> | undefined;
  onEditDetails: () => void;
  editDetailsRef?: React.Ref<HTMLButtonElement> | undefined;
  hasDetails: boolean;
  errorMessage?: string | null;
  onRequestFrame: () => void;
  framePending?: boolean;
  /** The last still-frame failure, shown in the retry confirmation. */
  frameError?: string | null;
  onRequestDelete: (trigger: HTMLButtonElement) => void;
  deletePending?: boolean;
};

/**
 * The capture page's action dock. It floats over an edge of the page and never
 * takes a column or gutter of its own: the detail column stays the full width
 * it would have if this rail did not exist. At every width it can fold to one
 * Actions tab and unfold in place. Phones start folded; desktop starts expanded
 * and remembers that choice per device. Dragging the rail (from its handle or
 * the compact tab) follows the pointer and then snaps to the nearest left/right
 * edge at the same vertical fraction; the dock choice is remembered per device.
 */
export function CaptureActionRail({
  capture,
  onAddTerm,
  onPasteAiResult,
  onStatusChange,
  statusPending = false,
  onMarkCurated,
  markCuratedPending = false,
  onShowDetails,
  showDetailsRef,
  onEditDetails,
  editDetailsRef,
  hasDetails,
  errorMessage = null,
  onRequestFrame,
  framePending = false,
  frameError = null,
  onRequestDelete,
  deletePending = false,
}: CaptureActionRailProps) {
  const isCompact = useMediaQuery("(max-width: 1023.98px)");
  const [desktopOpen, setDesktopOpen] = useState(readCaptureActionRailOpen);
  const desktopOpenRef = useRef(desktopOpen);
  desktopOpenRef.current = desktopOpen;
  const [compactOpen, setCompactOpen] = useState(false);
  const actionsOpen = isCompact ? compactOpen : desktopOpen;
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const collapseTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingDesktopFocusRef = useRef<"tab" | "collapse" | null>(null);
  const pendingDesktopTransitionRef = useRef<boolean | null>(null);
  const transitionFromHeightRef = useRef(COMPACT_RAIL_HEIGHT);
  const railRef = useRef<HTMLElement>(null);
  const [dock, setDock] = useState<CaptureActionRailDock>(() => readCaptureActionRailDock());
  const dockRef = useRef(dock);
  dockRef.current = dock;
  const [viewport, setViewport] = useState<ViewportSize>(readViewportSize);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const [railSize, setRailSize] = useState<RailSize>(() => fallbackRailSize(isCompact, viewport.height, desktopOpen));
  const railSizeRef = useRef(railSize);
  railSizeRef.current = railSize;
  const [dragPosition, setDragPosition] = useState<{ left: number; top: number } | null>(null);
  const dragPositionRef = useRef<{ left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const gestureRef = useRef<RailGesture | null>(null);
  const suppressClickRef = useRef(false);
  const suppressClickTimer = useRef<number | null>(null);
  const isCompactRef = useRef(isCompact);
  isCompactRef.current = isCompact;

  // Moving to another capture (or shrinking into the compact rail) folds the
  // mobile panel. The desktop preference is left alone.
  useEffect(() => { setCompactOpen(false); }, [capture.id, isCompact]);

  // Clamp the remembered dock position whenever the viewport shrinks or rotates.
  useEffect(() => {
    const updateViewport = () => {
      const next = readViewportSize();
      setViewport(current => current.width === next.width && current.height === next.height ? current : next);
    };
    window.addEventListener("resize", updateViewport);
    window.addEventListener("orientationchange", updateViewport);
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener?.("resize", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("orientationchange", updateViewport);
      visualViewport?.removeEventListener?.("resize", updateViewport);
    };
  }, []);

  // Measured anchor size keeps the rail inside the viewport and gives the
  // compact panel the room actually available above or below the tab. When the
  // desktop rail toggles, convert the stored dock fraction so its visual centre
  // stays put instead of jumping between the folded and expanded heights.
  useLayoutEffect(() => {
    const node = railRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const fallback = fallbackRailSize(isCompactRef.current, viewportRef.current.height, desktopOpenRef.current);
    const next: RailSize = {
      width: rect.width > 0 ? rect.width : fallback.width,
      height: rect.height > 0 ? rect.height : fallback.height,
    };
    const pendingOpen = pendingDesktopTransitionRef.current;
    if (pendingOpen !== null) {
      if (!isCompact && pendingOpen === desktopOpen) {
        pendingDesktopTransitionRef.current = null;
        const fromHeight = transitionFromHeightRef.current;
        if (fromHeight > 0 && next.height > 0 && fromHeight !== next.height) {
          const currentDock = dockRef.current;
          const viewportHeight = viewportRef.current.height;
          const center = railTopFromFraction(currentDock.y, viewportHeight, fromHeight) + fromHeight / 2;
          const nextTop = clampRailCoordinate(center - next.height / 2, next.height, viewportHeight);
          const adjusted = { side: currentDock.side, y: railFractionFromTop(nextTop, viewportHeight, next.height) };
          setDock(adjusted);
          writeCaptureActionRailDock(adjusted);
        }
      } else if (isCompact) {
        pendingDesktopTransitionRef.current = null;
      }
    }
    setRailSize(current => current.width === next.width && current.height === next.height ? current : next);
  }, [isCompact, desktopOpen, viewport.width, viewport.height, capture.id, capture.status, errorMessage]);

  useEffect(() => {
    const node = railRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const rect = node.getBoundingClientRect();
      const fallback = fallbackRailSize(isCompactRef.current, viewportRef.current.height, desktopOpenRef.current);
      const next: RailSize = {
        width: rect.width > 0 ? rect.width : fallback.width,
        height: rect.height > 0 ? rect.height : fallback.height,
      };
      setRailSize(current => current.width === next.width && current.height === next.height ? current : next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [isCompact, desktopOpen]);

  useEffect(() => () => {
    if (suppressClickTimer.current !== null) window.clearTimeout(suppressClickTimer.current);
  }, []);

  useEffect(() => {
    const updateDrag = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (!gesture.moved) {
        if (Math.hypot(dx, dy) <= CAPTURE_ACTION_RAIL_DRAG_THRESHOLD) return;
        gesture.moved = true;
        try { railRef.current?.setPointerCapture(event.pointerId); } catch { /* Pointer capture is best-effort. */ }
        setDragging(true);
        if (isCompactRef.current) setCompactOpen(false);
      }
      if (event.cancelable) event.preventDefault();
      const currentViewport = viewportRef.current;
      const next = {
        left: clampRailCoordinate(gesture.startLeft + dx, gesture.width, currentViewport.width),
        top: clampRailCoordinate(gesture.startTop + dy, gesture.height, currentViewport.height),
      };
      dragPositionRef.current = next;
      setDragPosition(next);
    };
    const finishDrag = (event: PointerEvent, canceled: boolean) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      gestureRef.current = null;
      try { railRef.current?.releasePointerCapture?.(event.pointerId); } catch { /* Already released. */ }
      if (!gesture.moved) return;
      setDragging(false);
      const lastPosition = dragPositionRef.current;
      dragPositionRef.current = null;
      setDragPosition(null);
      if (canceled) return;
      const currentViewport = viewportRef.current;
      const left = lastPosition?.left ?? clampRailCoordinate(gesture.startLeft + (event.clientX - gesture.startX), gesture.width, currentViewport.width);
      const top = lastPosition?.top ?? clampRailCoordinate(gesture.startTop + (event.clientY - gesture.startY), gesture.height, currentViewport.height);
      const nextDock: CaptureActionRailDock = {
        side: snapCaptureActionRailSide(left, gesture.width, currentViewport.width),
        y: railFractionFromTop(top, currentViewport.height, gesture.height),
      };
      setDock(nextDock);
      writeCaptureActionRailDock(nextDock);
      suppressClickRef.current = true;
      if (suppressClickTimer.current !== null) window.clearTimeout(suppressClickTimer.current);
      suppressClickTimer.current = window.setTimeout(() => {
        suppressClickTimer.current = null;
        suppressClickRef.current = false;
      }, CAPTURE_ACTION_RAIL_CLICK_SUPPRESSION_MS);
    };
    const onPointerMove = (event: PointerEvent) => updateDrag(event);
    const onPointerUp = (event: PointerEvent) => finishDrag(event, false);
    const onPointerCancel = (event: PointerEvent) => finishDrag(event, true);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || gestureRef.current) return;
    const node = railRef.current;
    if (!node) return;
    const target = event.target;
    // Portaled dialogs, selects, and popovers keep their React tree under this
    // rail, so their pointer events still bubble here even though their DOM
    // lives under document.body. Only gestures starting inside the rail drag it.
    if (!(target instanceof Node) || !node.contains(target)) return;
    if (target instanceof Element) {
      // The explicit collapse control only folds the desktop rail.
      if (target.closest("[data-capture-rail-collapse]")) return;
      // Tiles inside the unfolded panel scroll and activate; they are not a drag surface.
      if (target.closest("[data-capture-rail-panel]")) return;
      // Radix Select opens on press; leave that tile to the menu.
      if (target.closest('[role="combobox"], [aria-haspopup="listbox"]')) return;
    }
    suppressClickRef.current = false;
    if (suppressClickTimer.current !== null) {
      window.clearTimeout(suppressClickTimer.current);
      suppressClickTimer.current = null;
    }
    const rect = node.getBoundingClientRect();
    const size = railSizeRef.current;
    const currentViewport = viewportRef.current;
    const currentLeft = dragPositionRef.current?.left ?? railDockX(dockRef.current.side, size.width, currentViewport.width);
    const currentTop = dragPositionRef.current?.top ?? railTopFromFraction(dockRef.current.y, currentViewport.height, size.height);
    const width = rect.width > 0 ? rect.width : size.width;
    const height = rect.height > 0 ? rect.height : size.height;
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: rect.width > 0 ? rect.left : currentLeft,
      startTop: rect.height > 0 ? rect.top : currentTop,
      width,
      height,
      moved: false,
    };
  };

  const handleClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    if (suppressClickTimer.current !== null) {
      window.clearTimeout(suppressClickTimer.current);
      suppressClickTimer.current = null;
    }
    // Keyboard activation reports no click count and is never the tail of a
    // pointer drag, so it must still operate the control.
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const moveDock = (next: CaptureActionRailDock) => {
    const normalized = { side: next.side, y: clampRailFraction(next.y) };
    setDock(normalized);
    writeCaptureActionRailDock(normalized);
  };

  const handleHandleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    let next: CaptureActionRailDock | null = null;
    if (event.key === "ArrowUp") next = { ...dock, y: clampRailFraction(dock.y - CAPTURE_ACTION_RAIL_KEYBOARD_STEP) };
    else if (event.key === "ArrowDown") next = { ...dock, y: clampRailFraction(dock.y + CAPTURE_ACTION_RAIL_KEYBOARD_STEP) };
    else if (event.key === "ArrowLeft") next = { ...dock, side: "left" };
    else if (event.key === "ArrowRight") next = { ...dock, side: "right" };
    else if (event.key === "Home") next = { ...dock, y: 0 };
    else if (event.key === "End") next = { ...dock, y: 1 };
    if (!next) return;
    event.preventDefault();
    if (next.side === dock.side && next.y === dock.y) return;
    moveDock(next);
  };

  const expandDesktop = () => {
    transitionFromHeightRef.current = railSizeRef.current.height;
    pendingDesktopTransitionRef.current = true;
    pendingDesktopFocusRef.current = "collapse";
    setDesktopOpen(true);
    writeCaptureActionRailOpen(true);
  };

  const collapseDesktop = (returnFocus: boolean) => {
    if (isCompactRef.current) return;
    transitionFromHeightRef.current = railSizeRef.current.height;
    pendingDesktopTransitionRef.current = false;
    pendingDesktopFocusRef.current = returnFocus ? "tab" : null;
    setDesktopOpen(false);
    writeCaptureActionRailOpen(false);
  };

  const toggleCompact = () => setCompactOpen(open => !open);

  // Keep keyboard focus on a real control as the desktop rail swaps between
  // its collapsed Actions tab and its expanded collapse button.
  useEffect(() => {
    if (isCompact) return;
    const pending = pendingDesktopFocusRef.current;
    if (pending === null) return;
    pendingDesktopFocusRef.current = null;
    (pending === "tab" ? actionsTriggerRef.current : collapseTriggerRef.current)?.focus();
  }, [isCompact, desktopOpen]);

  // The unfolded rail behaves like a popover: Escape folds it, but an open
  // select or dialog above it keeps the key. Mobile returns focus to the tab;
  // desktop only takes focus back when the rail itself had it.
  useEffect(() => {
    if (!actionsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector(RAIL_OVERLAY_SELECTOR) !== null) return;
      if (isCompactRef.current) {
        setCompactOpen(false);
        actionsTriggerRef.current?.focus();
      } else {
        collapseDesktop(railRef.current?.contains(document.activeElement) ?? false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [actionsOpen, isCompact]);

  // On desktop an outside press folds the rail without a backdrop, so the
  // press still reaches the page. Portaled dialogs, selects, and menus keep
  // the rail open while they own the interaction.
  useEffect(() => {
    if (isCompact || !desktopOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || railRef.current?.contains(target)) return;
      if (document.querySelector(RAIL_OVERLAY_SELECTOR) !== null) return;
      collapseDesktop(false);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [isCompact, desktopOpen]);

  const statusTone = captureStatusTone(capture.status);
  const frameStatus = capture.kind === "moment" ? capture.frameStatus : null;
  const frameBusy = framePending || frameStatus === "queued" || frameStatus === "processing";
  const frameLabel = framePending ? "Queueing" : frameStatus === "queued" ? "Queued" : frameStatus === "processing" ? "Rendering" : frameStatus === "failed" ? "Retry" : "Frame";
  const frameDescription = capture.kind === "moment" && capture.subtitleStartMs !== null && capture.subtitleEndMs !== null
    ? `The video worker re-downloads this section around ${formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}, burns the saved caption into the image, then deletes the video again.`
    : "The video worker re-downloads the video around this timestamp, burns the saved caption into the image, then deletes the video again.";

  const tiles = <>
    <Select value={capture.status} onValueChange={value => onStatusChange(value as CaptureStatus)} disabled={statusPending}>
      <SelectPrimitive.Trigger
        aria-label={`Edit status. Currently ${captureStatusLabel[capture.status]}.`}
        title={`Status: ${captureStatusLabel[capture.status]}. Click to change.`}
        className={cn(RAIL_TILE_CLASS, "shadow-hard-sm", TONE_SOFT[statusTone], TONE_INK[statusTone])}
      >
        <Flag fill={capture.status === "curated" ? "currentColor" : "none"} aria-hidden />
        <span className="max-w-full break-words">{captureStatusLabel[capture.status]}</span>
      </SelectPrimitive.Trigger>
      <SelectContent side={dock.side === "left" ? "right" : "left"} align="center" className="w-44">
        <SelectItem value="inbox">Inbox</SelectItem>
        <SelectItem value="in_progress">In progress</SelectItem>
        <SelectItem value="curated">Curated</SelectItem>
        <SelectItem value="archived">Archived</SelectItem>
      </SelectContent>
    </Select>

    {capture.status !== "curated" && <CaptureRailButton
      icon={<BadgeCheck strokeWidth={2.25} aria-hidden />}
      label="Curate"
      aria-label="Mark curated"
      title="Mark curated"
      disabled={markCuratedPending}
      onClick={onMarkCurated}
    />}

    <CaptureRailButton
      ref={editDetailsRef}
      icon={<Pencil strokeWidth={2.25} aria-hidden />}
      label="Edit"
      aria-label={hasDetails ? "Edit details" : "Add details"}
      title={hasDetails ? "Edit details" : "Add details"}
      aria-haspopup="dialog"
      onClick={onEditDetails}
    />

    <CaptureRailButton
      ref={showDetailsRef}
      icon={<Eye strokeWidth={2.25} aria-hidden />}
      label="Details"
      aria-label="Show details"
      title="Show details"
      aria-haspopup="dialog"
      onClick={onShowDetails}
    />

    <CaptureRailButton
      icon={<CirclePlus strokeWidth={2.25} aria-hidden />}
      label="Add term"
      aria-label="Add term"
      title="Add term"
      aria-haspopup="dialog"
      onClick={onAddTerm}
    />

    <CaptureRailButton
      icon={<ClipboardPaste strokeWidth={2.25} aria-hidden />}
      label="Paste AI"
      aria-label="Paste AI result"
      title="Paste AI result"
      aria-haspopup="dialog"
      onClick={onPasteAiResult}
    />

    {capture.kind === "moment" && (frameBusy
      ? <CaptureRailButton
        icon={<Image strokeWidth={2.25} aria-hidden />}
        label={frameLabel}
        aria-label={frameStatus === "queued" ? "Still frame queued" : frameStatus === "processing" ? "Still frame rendering" : "Queueing still frame"}
        disabled
      />
      : <AlertDialog>
        <AlertDialogTrigger asChild>
          <CaptureRailButton
            icon={<Image strokeWidth={2.25} aria-hidden />}
            label={frameLabel}
            aria-label={frameStatus === "failed" ? "Retry still frame" : "Generate still frame"}
            title={frameStatus === "failed" ? "Retry still frame" : "Generate still frame"}
          />
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{frameStatus === "failed" ? "Generate a still frame again?" : "Generate a still frame?"}</AlertDialogTitle>
            <AlertDialogDescription>{frameDescription}</AlertDialogDescription>
            {frameError !== null && <p className="break-words text-sm font-semibold text-destructive">Last attempt: {frameError}</p>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onRequestFrame}>{frameStatus === "failed" ? "Try again" : "Generate still frame"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>)}

    <div className="my-0.5 border-t-2 border-ink/10" role="presentation" />

    <CaptureRailButton
      icon={<Trash strokeWidth={2.25} aria-hidden />}
      label="Delete"
      aria-label="Delete capture"
      title="Delete capture"
      danger
      disabled={deletePending}
      onClick={event => onRequestDelete(event.currentTarget)}
    />
  </>;

  const errorAlert = errorMessage !== null && <p role="alert" className="mt-1.5 shrink-0 rounded-xl border-2 border-destructive bg-card px-2 py-1.5 text-[0.625rem] font-semibold leading-snug text-destructive shadow-hard-sm">{errorMessage}</p>;

  const computedLeft = dragPosition
    ? clampRailCoordinate(dragPosition.left, railSize.width, viewport.width)
    : railDockX(dock.side, railSize.width, viewport.width);
  const computedTop = dragPosition
    ? clampRailCoordinate(dragPosition.top, railSize.height, viewport.height)
    : railTopFromFraction(dock.y, viewport.height, railSize.height);
  const railStyle: CSSProperties = {
    left: computedLeft,
    top: computedTop,
    maxHeight: Math.max(0, viewport.height - CAPTURE_ACTION_RAIL_MARGIN * 2),
  };
  const railMotionClass = dragging
    ? "transition-none"
    : "motion-safe:transition-[left,top] motion-safe:duration-200 motion-safe:ease-out";
  const dragHandle = (extraClass?: string) => <button
    type="button"
    aria-label="Move capture actions"
    title="Drag to move. Arrow keys reposition."
    style={RAIL_DRAG_TOUCH_STYLE}
    onKeyDown={handleHandleKeyDown}
    className={cn(
      "flex min-h-6 w-full touch-none items-center justify-center text-muted-foreground/75 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 focus-visible:ring-inset",
      dragging ? "cursor-grabbing" : "cursor-grab",
      extraClass,
    )}
  >
    <GripHorizontal size={14} strokeWidth={2.25} aria-hidden />
  </button>;

  const actionsTab = <>
    {dragHandle("border-b border-ink/10")}
    <button
      ref={actionsTriggerRef}
      type="button"
      aria-label="Capture actions"
      aria-expanded={actionsOpen}
      aria-controls={actionsOpen ? "capture-action-tiles" : undefined}
      title={errorMessage ?? (actionsOpen ? "Hide capture actions" : "Show capture actions")}
      style={RAIL_DRAG_TOUCH_STYLE}
      onClick={() => { if (isCompact) toggleCompact(); else expandDesktop(); }}
      className={cn(
        "relative flex min-h-[3.75rem] w-full touch-none flex-col items-center justify-center gap-1 px-1 py-2 font-mono text-[0.5625rem] font-bold uppercase leading-[1.12] tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 md:text-[0.625rem] [&_svg]:size-5",
        actionsOpen
          ? "border-b-2 border-ink/10 bg-primary text-sticker-ink"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      <SlidersHorizontal strokeWidth={2.25} aria-hidden />
      <span>Actions</span>
      {errorMessage !== null && <span aria-hidden className="absolute right-1.5 top-1.5 size-2 rounded-full bg-destructive" />}
    </button>
  </>;

  if (isCompact) {
    const spaceAbove = Math.max(0, computedTop - CAPTURE_ACTION_RAIL_MARGIN - RAIL_PANEL_GAP);
    const spaceBelow = Math.max(0, viewport.height - (computedTop + railSize.height) - CAPTURE_ACTION_RAIL_MARGIN - RAIL_PANEL_GAP);
    const opensUpward = spaceBelow < RAIL_PANEL_FLIP_SPACE && spaceBelow < spaceAbove;
    const panelMaxHeight = Math.max(0, opensUpward ? spaceAbove : spaceBelow);
    return <>
      {actionsOpen && <div
        aria-hidden
        data-capture-actions-backdrop
        className="fixed inset-0 z-[35]"
        onClick={() => setCompactOpen(false)}
      />}
      <aside
        ref={railRef}
        aria-label="Capture actions"
        data-capture-actions
        data-capture-rail-side={dock.side}
        data-dragging={dragging ? "true" : undefined}
        className={cn("fixed z-[36] w-[5rem] select-none", railMotionClass)}
        style={railStyle}
        onPointerDown={handlePointerDown}
        onClickCapture={handleClickCapture}
      >
        <div className="relative">
          <div className="overflow-hidden rounded-[22px] border-2 border-ink bg-card shadow-hard-lg">
            {actionsTab}
          </div>
          {actionsOpen && <div
            id="capture-action-tiles"
            data-capture-rail-panel=""
            data-open-direction={opensUpward ? "up" : "down"}
            style={{
              maxHeight: panelMaxHeight,
              ...(opensUpward
                ? { bottom: `calc(100% + ${RAIL_PANEL_GAP}px)` }
                : { top: `calc(100% + ${RAIL_PANEL_GAP}px)` }),
            }}
            className="absolute inset-x-0 grid gap-1 overflow-y-auto overscroll-contain rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {tiles}
            {errorAlert}
          </div>}
        </div>
      </aside>
    </>;
  }

  if (!desktopOpen) {
    return <aside
      ref={railRef}
      aria-label="Capture actions"
      data-capture-actions
      data-capture-rail-side={dock.side}
      data-dragging={dragging ? "true" : undefined}
      className={cn("fixed z-20 w-[5.25rem] select-none", railMotionClass)}
      style={railStyle}
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
    >
      <div className="overflow-hidden rounded-[22px] border-2 border-ink bg-card shadow-hard-lg">
        {actionsTab}
      </div>
    </aside>;
  }

  return <aside
    ref={railRef}
    aria-label="Capture actions"
    data-capture-actions
    data-capture-rail-side={dock.side}
    data-dragging={dragging ? "true" : undefined}
    className={cn("fixed z-20 flex w-[5.25rem] select-none flex-col", railMotionClass)}
    style={railStyle}
    onPointerDown={handlePointerDown}
    onClickCapture={handleClickCapture}
  >
    <div className="flex min-h-0 flex-col overflow-hidden rounded-[22px] border-2 border-ink bg-card shadow-hard-lg">
      <div className="flex items-center border-b border-ink/10 pr-1">
        {dragHandle("w-auto flex-1")}
        <button
          ref={collapseTriggerRef}
          type="button"
          data-capture-rail-collapse=""
          aria-label="Collapse capture actions"
          aria-expanded="true"
          aria-controls="capture-action-tiles"
          title="Hide capture actions"
          onClick={() => collapseDesktop(true)}
          className="flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
        >
          <X size={14} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
      <div id="capture-action-tiles" data-capture-rail-panel="" className="grid min-h-0 gap-1 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tiles}</div>
    </div>
    {errorAlert}
  </aside>;
}
