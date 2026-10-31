import { Trash, X } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

type CaptureSelectionBarProps = {
  count: number;
  pending?: boolean;
  onDelete: () => void;
  onCancel: () => void;
  /** Extra session-only action, for example Detach. Hidden at zero selected. */
  secondaryAction?: ReactNode;
};

/**
 * The mobile action bar takes the exact slot of the workspace pill while a
 * selection is active. On desktop the pill does not exist, so the same bar
 * floats at the bottom centre of the page.
 */
export function CaptureSelectionBar({ count, pending = false, onDelete, onCancel, secondaryAction }: CaptureSelectionBarProps) {
  const noun = count === 1 ? "capture" : "captures";
  return <div role="toolbar" aria-label="Capture selection" aria-busy={pending || undefined} className="animate-in fade-in duration-200 fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-40 flex min-h-[4.5rem] items-center gap-2 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg md:inset-x-auto md:bottom-5 md:left-1/2 md:w-auto md:min-w-[22rem] md:-translate-x-1/2">
    <span role="status" aria-live="polite" aria-atomic="true" aria-label={count > 0 ? `${count} selected` : "Tap captures to select"} className="min-w-0 pl-2">
      {count > 0
        ? <span aria-hidden className="flex min-w-0 items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-sticker-pink font-mono text-sm font-black leading-none text-sticker-ink">{count}</span><span className="truncate font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">selected</span></span>
        : <span aria-hidden className="block truncate font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tap captures to select</span>}
    </span>
    <span className="ml-auto flex items-center gap-1.5">
      {count > 0 && secondaryAction}
      <Button type="button" variant="destructive" size="icon" className="shrink-0 rounded-full" disabled={count === 0 || pending} onClick={onDelete} aria-label={`Delete ${count} selected ${noun}`}><Trash weight="bold" /></Button>
      <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={onCancel} aria-label="Cancel selection"><X weight="bold" /></Button>
    </span>
  </div>;
}
