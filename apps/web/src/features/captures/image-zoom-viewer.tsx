import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";

type ImageZoomViewerProps = {
  src: string;
  alt: string;
  onClose: () => void;
  returnFocus?: HTMLElement | null;
  onPrevious?: (() => void) | undefined;
  onNext?: (() => void) | undefined;
  previousDisabled?: boolean | undefined;
  nextDisabled?: boolean | undefined;
  /** Position indicator such as "2 / 5" or "2 / 5 · Frame 1 / 3". */
  positionLabel?: string | undefined;
  loadingNext?: boolean | undefined;
};

const VIEWER_SWIPE_THRESHOLD = 56;

export function ImageZoomViewer({
  src,
  alt,
  onClose,
  returnFocus,
  onPrevious,
  onNext,
  previousDisabled = false,
  nextDisabled = false,
  positionLabel,
  loadingNext = false,
}: ImageZoomViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const lastTap = useRef(0);
  const pointerDownTarget = useRef<EventTarget | null>(null);
  const pointerStart = useRef<{ x: number; y: number; offset: { x: number; y: number } } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const pinchGesture = useRef(false);
  const dragged = useRef(false);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressClickTimer = useRef<number | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // Safari does not focus buttons on tap, so the opener is passed in rather
  // than inferred from document.activeElement.
  const focusReturn = useRef<HTMLElement | null>(returnFocus ?? null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const navigationRef = useRef({ onPrevious, onNext, previousDisabled, nextDisabled });
  navigationRef.current = { onPrevious, onNext, previousDisabled, nextDisabled };

  const canGoPrevious = Boolean(onPrevious) && !previousDisabled;
  const canGoNext = Boolean(onNext) && !nextDisabled;
  const hasNavigation = Boolean(positionLabel || onPrevious || onNext);

  // The native modal supplies the dialog semantics, focus containment, inert
  // background, top-layer rendering, and Esc handling. We only add the app's
  // explicit close so the React state and the top layer stay in step.
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!focusReturn.current && document.activeElement instanceof HTMLElement) focusReturn.current = document.activeElement;
    if (!node.open) node.showModal();
    closeButton.current?.focus();
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };
    node.addEventListener("cancel", handleCancel);
    return () => {
      node.removeEventListener("cancel", handleCancel);
      if (node.open) node.close();
      focusReturn.current?.focus();
    };
  }, []);

  // A new image always starts at 100% with no pan offset, including when the
  // capture page swaps frames or moves to the next capture while staying open.
  useLayoutEffect(() => {
    zoomRef.current = 1;
    offsetRef.current = { x: 0, y: 0 };
    pointers.current.clear();
    pinch.current = null;
    pointerStart.current = null;
    pinchGesture.current = false;
    dragged.current = false;
    lastTap.current = 0;
    swipeStart.current = null;
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [src]);

  useEffect(() => () => {
    if (suppressClickTimer.current !== null) window.clearTimeout(suppressClickTimer.current);
  }, []);

  const clamp = useCallback((next: { x: number; y: number }, scale: number) => {
    const maxX = Math.max(0, (((image.current?.offsetWidth ?? 0) * scale - (area.current?.offsetWidth ?? 0)) / 2) + 30);
    const maxY = Math.max(0, (((image.current?.offsetHeight ?? 0) * scale - (area.current?.offsetHeight ?? 0)) / 2) + 30);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  }, []);
  const changeOffset = useCallback((next: { x: number; y: number }) => {
    offsetRef.current = next;
    setOffset(next);
  }, []);
  const changeZoom = useCallback((next: number) => {
    const value = Math.min(4, Math.max(1, next));
    zoomRef.current = value;
    setZoom(value);
    changeOffset(value === 1 ? { x: 0, y: 0 } : clamp(offsetRef.current, value));
  }, [changeOffset, clamp]);
  const endPointer = (pointerId: number) => {
    pointers.current.delete(pointerId);
    pinch.current = null;
    const remaining = [...pointers.current.values()][0];
    pointerStart.current = remaining && zoomRef.current > 1 ? { ...remaining, offset: offsetRef.current } : null;
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "+" || event.key === "=") changeZoom(zoomRef.current + 0.5);
      if (event.key === "-") changeZoom(zoomRef.current - 0.5);
      if (event.key === "0") changeZoom(1);
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && zoomRef.current <= 1) {
        const navigation = navigationRef.current;
        if (!navigation.onPrevious && !navigation.onNext) return;
        event.preventDefault();
        if (event.key === "ArrowLeft" && navigation.onPrevious && !navigation.previousDisabled) navigation.onPrevious();
        if (event.key === "ArrowRight" && navigation.onNext && !navigation.nextDisabled) navigation.onNext();
        return;
      }
      if (event.key.startsWith("Arrow") && zoomRef.current > 1) {
        event.preventDefault();
        const step = 40;
        const delta = event.key === "ArrowLeft" ? { x: step, y: 0 } : event.key === "ArrowRight" ? { x: -step, y: 0 } : event.key === "ArrowUp" ? { x: 0, y: step } : { x: 0, y: -step };
        changeOffset(clamp({ x: offsetRef.current.x + delta.x, y: offsetRef.current.y + delta.y }, zoomRef.current));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [changeOffset, changeZoom, clamp]);

  const goPrevious = () => {
    const navigation = navigationRef.current;
    if (!navigation.onPrevious || navigation.previousDisabled) return false;
    navigation.onPrevious();
    return true;
  };
  const goNext = () => {
    const navigation = navigationRef.current;
    if (!navigation.onNext || navigation.nextDisabled) return false;
    navigation.onNext();
    return true;
  };
  const suppressFollowingClick = () => {
    suppressClickRef.current = true;
    if (suppressClickTimer.current !== null) window.clearTimeout(suppressClickTimer.current);
    suppressClickTimer.current = window.setTimeout(() => {
      suppressClickTimer.current = null;
      suppressClickRef.current = false;
    }, 400);
  };

  // The media-viewer marker keeps skin dialog surfaces off this full-bleed
  // stage, so the black backdrop and its white controls survive every skin.
  const viewer = <dialog
    ref={dialog}
    data-media-viewer=""
    aria-label="Image detail viewer"
    aria-busy={loadingNext || undefined}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
  >
    <div className="flex items-center justify-between gap-2" onClick={event => event.stopPropagation()}>
      {hasNavigation && positionLabel && <span
        data-viewer-position=""
        aria-live="polite"
        aria-atomic="true"
        className="truncate rounded-full border border-white/15 bg-white/10 px-2.5 py-1 font-mono text-[0.6875rem] tracking-[0.08em] text-white/85"
      >
        {positionLabel}
      </span>}
      <div className="ml-auto flex items-center gap-2">
        <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" className="text-white hover:bg-white/15" onClick={() => changeZoom(zoom - 0.5)}>−</Button>
        <span aria-live="polite" className="min-w-12 text-center font-mono text-xs text-white">{Math.round(zoom * 100)}%</span>
        <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" className="text-white hover:bg-white/15" onClick={() => changeZoom(zoom + 0.5)}>+</Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" className="text-white hover:bg-white/15" onClick={() => changeZoom(1)}>1:1</Button>
        <button ref={closeButton} type="button" aria-label="Close image viewer" className="inline-flex size-11 items-center justify-center text-white hover:bg-white/15" onClick={onClose}><X strokeWidth={2.25} /></button>
      </div>
    </div>
    <div
      ref={area}
      tabIndex={0}
      role="group"
      aria-label="Image zoom area. Use arrow keys to pan, plus and minus to zoom, and 0 to reset."
      className="relative grid min-h-0 flex-1 touch-none place-items-center overflow-hidden"
      onTouchStart={event => {
        if (event.touches.length !== 1 || zoomRef.current > 1) { swipeStart.current = null; return; }
        const touch = event.touches[0]!;
        swipeStart.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={event => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!start || zoomRef.current > 1 || event.changedTouches.length !== 1) return;
        const touch = event.changedTouches[0]!;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < VIEWER_SWIPE_THRESHOLD || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
        const navigated = dx < 0 ? goNext() : goPrevious();
        if (navigated) suppressFollowingClick();
      }}
      onTouchCancel={() => { swipeStart.current = null; }}
      onClick={event => {
        event.stopPropagation();
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          if (suppressClickTimer.current !== null) {
            window.clearTimeout(suppressClickTimer.current);
            suppressClickTimer.current = null;
          }
          return;
        }
        const startedOnBackdrop = pointerDownTarget.current === null || pointerDownTarget.current === event.currentTarget;
        pointerDownTarget.current = null;
        if (pinchGesture.current) { pinchGesture.current = false; lastTap.current = 0; return; }
        if (dragged.current) { dragged.current = false; lastTap.current = 0; return; }
        if (event.target === event.currentTarget && startedOnBackdrop) { onClose(); return; }
        const now = Date.now();
        if (now - lastTap.current < 300) {
          lastTap.current = 0;
          changeZoom(zoomRef.current > 1 ? 1 : 2);
        } else {
          lastTap.current = now;
        }
      }}
      onPointerDown={event => {
        dragged.current = false;
        pointerDownTarget.current = event.target;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size === 1) pinchGesture.current = false;
        if (pointers.current.size === 2) { pinchGesture.current = true; const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: zoomRef.current }; }
        else if (zoomRef.current > 1) pointerStart.current = { x: event.clientX, y: event.clientY, offset: offsetRef.current };
      }}
      onPointerMove={event => {
        if (!pointers.current.has(event.pointerId)) return;
        const origin = pointers.current.get(event.pointerId)!;
        if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 8) dragged.current = true;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size === 2 && pinch.current) { const [a, b] = [...pointers.current.values()]; changeZoom(pinch.current.zoom * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.distance)); }
        else if (zoomRef.current > 1 && pointerStart.current) changeOffset(clamp({ x: pointerStart.current.offset.x + event.clientX - pointerStart.current.x, y: pointerStart.current.offset.y + event.clientY - pointerStart.current.y }, zoomRef.current));
      }}
      onPointerUp={event => endPointer(event.pointerId)}
      onPointerCancel={event => endPointer(event.pointerId)}
    >
      {hasNavigation && <>
        <button
          type="button"
          aria-label="Previous image"
          disabled={!canGoPrevious}
          className="absolute left-2 top-1/2 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:pointer-events-none disabled:opacity-25 sm:left-3 [&_svg]:size-6"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); goPrevious(); }}
        ><ChevronLeft aria-hidden /></button>
        <button
          type="button"
          aria-label="Next image"
          disabled={!canGoNext}
          className="absolute right-2 top-1/2 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:pointer-events-none disabled:opacity-25 sm:right-3 [&_svg]:size-6"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); goNext(); }}
        ><ChevronRight aria-hidden /></button>
      </>}
      <img ref={image} src={src} alt={alt} draggable={false} className="max-h-full max-w-full select-none object-contain transition-transform duration-150" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }} />
      <p className="pointer-events-none absolute bottom-2 left-1/2 hidden -translate-x-1/2 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-white/50 sm:block">
        {hasNavigation ? "Double-click to zoom · drag to pan · ←/→ to browse · Esc to close" : "Double-click to zoom · drag to pan · Esc to close"}
      </p>
    </div>
  </dialog>;
  return typeof document === "undefined" ? null : createPortal(viewer, document.body);
}
