import { X } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";

export function ImageZoomViewer({ src, alt, onClose, returnFocus }: { src: string; alt: string; onClose: () => void; returnFocus?: HTMLElement | null }) {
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
  const image = useRef<HTMLImageElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Safari does not focus buttons on tap, so the opener is passed in rather
  // than inferred from document.activeElement.
  const focusReturn = useRef<HTMLElement | null>(returnFocus ?? null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!focusReturn.current && document.activeElement instanceof HTMLElement) focusReturn.current = document.activeElement;
    closeButton.current?.focus();
    return () => focusReturn.current?.focus();
  }, []);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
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
      if (event.key === "Escape") onCloseRef.current();
      if (event.key === "+" || event.key === "=") changeZoom(zoomRef.current + 0.5);
      if (event.key === "-") changeZoom(zoomRef.current - 0.5);
      if (event.key === "0") changeZoom(1);
      if (event.key.startsWith("Arrow") && zoomRef.current > 1) {
        const step = 40;
        const delta = event.key === "ArrowLeft" ? { x: step, y: 0 } : event.key === "ArrowRight" ? { x: -step, y: 0 } : event.key === "ArrowUp" ? { x: 0, y: step } : { x: 0, y: -step };
        changeOffset(clamp({ x: offsetRef.current.x + delta.x, y: offsetRef.current.y + delta.y }, zoomRef.current));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [changeOffset, changeZoom, clamp]);
  // The media-viewer marker keeps skin dialog surfaces off this full-bleed
  // stage, so the black backdrop and its white controls survive every skin.
  const viewer = <div role="dialog" data-media-viewer="" aria-modal="true" aria-label="Image detail viewer" tabIndex={-1} className="fixed inset-0 z-[70] flex flex-col bg-black/95 p-2 sm:p-4" onKeyDown={event => {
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
      <span aria-live="polite" className="min-w-12 text-center font-mono text-xs text-white">{Math.round(zoom * 100)}%</span>
      <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" className="text-white hover:bg-white/15" onClick={() => changeZoom(zoom + 0.5)}>+</Button>
      <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" className="text-white hover:bg-white/15" onClick={() => changeZoom(1)}>1:1</Button>
      <button ref={closeButton} type="button" aria-label="Close image viewer" className="inline-flex size-11 items-center justify-center text-white hover:bg-white/15" onClick={onClose}><X weight="bold" /></button>
    </div>
    <div ref={area} tabIndex={0} role="group" aria-label="Image zoom area. Use arrow keys to pan, plus and minus to zoom, and 0 to reset." className="relative grid min-h-0 flex-1 touch-none place-items-center overflow-hidden" onClick={event => {
      event.stopPropagation();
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
    }} onPointerDown={event => {
      dragged.current = false;
      pointerDownTarget.current = event.target;
      event.currentTarget.setPointerCapture(event.pointerId);
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size === 1) pinchGesture.current = false;
      if (pointers.current.size === 2) { pinchGesture.current = true; const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: zoomRef.current }; }
      else if (zoomRef.current > 1) pointerStart.current = { x: event.clientX, y: event.clientY, offset: offsetRef.current };
    }} onPointerMove={event => {
      if (!pointers.current.has(event.pointerId)) return;
      const origin = pointers.current.get(event.pointerId)!;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 8) dragged.current = true;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size === 2 && pinch.current) { const [a, b] = [...pointers.current.values()]; changeZoom(pinch.current.zoom * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.distance)); }
      else if (zoomRef.current > 1 && pointerStart.current) changeOffset(clamp({ x: pointerStart.current.offset.x + event.clientX - pointerStart.current.x, y: pointerStart.current.offset.y + event.clientY - pointerStart.current.y }, zoomRef.current));
    }} onPointerUp={event => endPointer(event.pointerId)} onPointerCancel={event => endPointer(event.pointerId)}>
      <img ref={image} src={src} alt={alt} draggable={false} className="max-h-full max-w-full select-none object-contain transition-transform duration-150" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }} />
      <p className="pointer-events-none absolute bottom-2 left-1/2 hidden -translate-x-1/2 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-white/50 sm:block">Double-click to zoom · drag to pan · Esc to close</p>
    </div>
  </div>;
  return typeof document === "undefined" ? null : createPortal(viewer, document.body);
}
