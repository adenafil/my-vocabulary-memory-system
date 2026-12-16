import { CircleQuestionMark } from "lucide-react";
import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 160;

/**
 * A small round "?" pinned to a label. It opens on hover with a mouse and on
 * click or tap everywhere, so the same hint works on phones and desktops.
 */
export function InfoHint({
  title,
  label,
  showTitle = true,
  side = "top",
  className,
  children,
}: {
  title: string;
  /** Accessible name for the trigger. Defaults to a question about the title. */
  label?: string;
  showTitle?: boolean;
  side?: "top" | "right" | "bottom" | "left";
  className?: string | undefined;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = () => {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  const handlePointerEnter = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    clearTimers();
    openTimer.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS);
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    clearTimers();
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };

  // Leaving the trigger starts the close timer, so entering the content has to
  // cancel it; otherwise the hint vanishes just as the pointer reaches it.
  const handleContentPointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    clearTimers();
  };

  return <Popover open={open} onOpenChange={(next) => { clearTimers(); setOpen(next); }}>
    <PopoverTrigger asChild>
      <button
        type="button"
        aria-label={label ?? `What is ${title}?`}
        aria-describedby={open ? contentId : undefined}
        className={cn("relative grid size-5 shrink-0 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-sm outline-none transition-transform before:absolute before:-inset-0.5 before:content-[''] hover:-translate-y-0.5 focus-visible:ring-4 focus-visible:ring-ring/50 active:translate-y-0 active:shadow-none", className)}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <CircleQuestionMark strokeWidth={2.25} aria-hidden className="size-3" />
      </button>
    </PopoverTrigger>
    <PopoverContent
      id={contentId}
      side={side}
      align="center"
      sideOffset={8}
      className="w-[min(18rem,calc(100vw-2rem))] p-3.5"
      onOpenAutoFocus={(event) => event.preventDefault()}
      onPointerEnter={handleContentPointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      {showTitle && <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">{title}</p>}
      <div className={cn("text-xs leading-relaxed text-foreground", showTitle && "mt-1")}>{children}</div>
    </PopoverContent>
  </Popover>;
}
