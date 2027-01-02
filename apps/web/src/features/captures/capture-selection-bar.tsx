import { Trash, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export type CaptureSelectionBarAction = {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pending?: boolean;
  pendingLabel?: string;
  /** Keeps the action available before the first capture is selected. */
  showWhenEmpty?: boolean;
};

type CaptureSelectionBarProps = {
  count: number;
  pending?: boolean;
  onDelete: () => void;
  onCancel: () => void;
  /** Actions in a stable order: Merge, In progress, Generate stills, Detach, Select all. */
  actions?: CaptureSelectionBarAction[];
  /** Explains why Merge is unavailable for the current selection. */
  hint?: string | null;
  /** Singular and plural item names used by the delete label. */
  itemNoun?: { singular: string; plural: string };
  /** Toolbar label and empty prompt for lists whose items are not captures. */
  selectionLabel?: string;
  emptyLabel?: string;
};

/**
 * The mobile action bar takes the exact slot of the workspace pill while a
 * selection is active. On desktop the pill does not exist, so the same bar
 * floats at the bottom centre of the page.
 *
 * Mobile stacks the count row above a row of full-width action tiles so the
 * actions never fight the delete and close controls for one 336px line.
 * Desktop has room for one row.
 */
export function CaptureSelectionBar({ count, pending = false, onDelete, onCancel, actions = [], hint = null, itemNoun = { singular: "capture", plural: "captures" }, selectionLabel = "Capture selection", emptyLabel = "Tap captures to select" }: CaptureSelectionBarProps) {
  const noun = count === 1 ? itemNoun.singular : itemNoun.plural;
  const visibleActions = actions.filter((action) => action !== undefined);
  // Select all lives here before the first item is picked; contextual
  // actions wait until there is a selection to act on.
  const shownActions = count > 0 ? visibleActions : visibleActions.filter((action) => action.showWhenEmpty);
  const showActions = shownActions.length > 0;
  const statusLabel = count > 0
    ? `${count} selected${hint ? `. ${hint}` : ""}`
    : emptyLabel;

  return <div role="toolbar" aria-label={selectionLabel} aria-busy={pending || undefined} className="animate-in fade-in duration-200 fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-40 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1.5 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg md:inset-x-auto md:bottom-5 md:left-1/2 md:flex md:w-max md:max-w-[calc(100vw-2rem)] md:-translate-x-1/2 md:gap-2">
    <span role="status" aria-live="polite" aria-atomic="true" aria-label={statusLabel} className="col-start-1 row-start-1 min-w-0 pl-2">
      {count > 0
        ? <span aria-hidden className="flex min-w-0 items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-sticker-pink font-mono text-sm font-black leading-none text-sticker-ink">{count}</span><span className="truncate font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">selected</span></span>
        : <span aria-hidden className="block truncate font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">{emptyLabel}</span>}
      {hint && <span aria-hidden className="mt-1 line-clamp-2 block text-[0.6875rem] font-medium leading-snug text-muted-foreground" title={hint}>{hint}</span>}
    </span>

    {showActions && <span className="col-span-3 row-start-2 flex items-stretch gap-1.5 md:col-auto md:row-auto md:flex-none">
      {shownActions.map((action) => <Button
        key={action.key}
        type="button"
        variant="secondary"
        size="sm"
        aria-label={action.label}
        disabled={action.disabled}
        onClick={action.onClick}
        className="min-h-14 min-w-0 flex-1 basis-0 flex-col gap-1 whitespace-normal rounded-xl px-1 py-1 text-[0.6875rem] font-bold uppercase leading-[1.05] tracking-wider md:min-h-9 md:flex-none md:flex-row md:gap-2 md:px-3 md:text-sm md:whitespace-nowrap"
      >
        {action.icon}
        <span className="max-w-full text-center">{action.pending ? action.pendingLabel ?? action.label : action.label}</span>
      </Button>)}
    </span>}

    <Button type="button" variant="destructive" size="icon" className="col-start-2 row-start-1 shrink-0 rounded-full" disabled={count === 0 || pending} onClick={onDelete} aria-label={`Delete ${count} selected ${noun}`}><Trash strokeWidth={2.25} /></Button>
    <Button type="button" variant="ghost" size="icon" className="col-start-3 row-start-1 shrink-0" onClick={onCancel} aria-label="Cancel selection"><X strokeWidth={2.25} /></Button>
  </div>;
}
