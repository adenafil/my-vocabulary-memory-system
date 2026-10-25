import { X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function ImageZoomViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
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
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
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
