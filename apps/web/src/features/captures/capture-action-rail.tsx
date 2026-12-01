import * as SelectPrimitive from "@radix-ui/react-select";
import { Eye, FlagPennant, ImageSquare, PencilSimple, SealCheck, SlidersHorizontal, Trash } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem } from "@/components/ui/select";
import { useMediaQuery } from "@/lib/use-media-query";
import { captureStatusLabel, captureStatusTone, TONE_INK, TONE_SOFT } from "@/lib/tones";
import { cn, formatSubtitleRange } from "@/lib/utils";
import type { Capture, CaptureStatus } from "@/types/api";

const RAIL_TILE_CLASS = "flex min-h-[3.75rem] w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 py-1.5 text-center font-mono text-[0.5625rem] font-bold uppercase leading-[1.12] tracking-[0.08em] transition-[transform,box-shadow,background-color,color] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 md:text-[0.625rem] [&_svg]:size-5 [&_svg]:shrink-0";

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

type CaptureActionRailProps = {
  capture: Capture;
  /** The TermDialog element, which owns its sheet trigger. */
  addTermAction: ReactNode;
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
  onDelete: () => void;
  deletePending?: boolean;
};

/**
 * The capture page's action dock. It floats over the right edge of the page
 * and never takes a column or gutter of its own: the detail column stays the
 * full width it would have if this rail did not exist. Below `lg` it starts as
 * one compact Actions tab and unfolds in place, so phones get the same rail
 * instead of a sheet.
 */
export function CaptureActionRail({
  capture,
  addTermAction,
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
  onDelete,
  deletePending = false,
}: CaptureActionRailProps) {
  const isCompact = useMediaQuery("(max-width: 1023.98px)");
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  // Moving to another capture must not leave the rail unfolded over it.
  useEffect(() => { setActionsOpen(false); }, [capture.id]);
  // The unfolded rail behaves like a popover: Escape folds it and returns
  // focus to its tab, but an open select or dialog above it keeps the key.
  useEffect(() => {
    if (!isCompact || !actionsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open], [role="listbox"], [role="menu"]') !== null) return;
      setActionsOpen(false);
      actionsTriggerRef.current?.focus();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCompact, actionsOpen]);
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
        <FlagPennant weight={capture.status === "curated" ? "fill" : "bold"} aria-hidden />
        <span className="max-w-full break-words">{captureStatusLabel[capture.status]}</span>
      </SelectPrimitive.Trigger>
      <SelectContent side="left" align="center" className="w-44">
        <SelectItem value="inbox">Inbox</SelectItem>
        <SelectItem value="in_progress">In progress</SelectItem>
        <SelectItem value="curated">Curated</SelectItem>
        <SelectItem value="archived">Archived</SelectItem>
      </SelectContent>
    </Select>

    {capture.status !== "curated" && <CaptureRailButton
      icon={<SealCheck weight="bold" aria-hidden />}
      label="Curate"
      aria-label="Mark curated"
      title="Mark curated"
      disabled={markCuratedPending}
      onClick={onMarkCurated}
    />}

    <CaptureRailButton
      ref={editDetailsRef}
      icon={<PencilSimple weight="bold" aria-hidden />}
      label="Edit"
      aria-label={hasDetails ? "Edit details" : "Add details"}
      title={hasDetails ? "Edit details" : "Add details"}
      aria-haspopup="dialog"
      onClick={onEditDetails}
    />

    <CaptureRailButton
      ref={showDetailsRef}
      icon={<Eye weight="bold" aria-hidden />}
      label="Details"
      aria-label="Show details"
      title="Show details"
      aria-haspopup="dialog"
      onClick={onShowDetails}
    />

    {addTermAction}

    {capture.kind === "moment" && (frameBusy
      ? <CaptureRailButton
        icon={<ImageSquare weight="bold" aria-hidden />}
        label={frameLabel}
        aria-label={frameStatus === "queued" ? "Still frame queued" : frameStatus === "processing" ? "Still frame rendering" : "Queueing still frame"}
        disabled
      />
      : <AlertDialog>
        <AlertDialogTrigger asChild>
          <CaptureRailButton
            icon={<ImageSquare weight="bold" aria-hidden />}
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

    <AlertDialog>
      <AlertDialogTrigger asChild>
        <CaptureRailButton
          icon={<Trash weight="bold" aria-hidden />}
          label="Delete"
          aria-label="Delete capture"
          title="Delete capture"
          danger
          disabled={deletePending}
        />
      </AlertDialogTrigger>
      <AlertDialogContent>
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
    </AlertDialog>
  </>;

  const errorAlert = errorMessage !== null && <p role="alert" className="mt-1.5 rounded-xl border-2 border-destructive bg-card px-2 py-1.5 text-[0.625rem] font-semibold leading-snug text-destructive shadow-hard-sm">{errorMessage}</p>;

  if (isCompact) {
    return <>
      {actionsOpen && <div
        aria-hidden
        data-capture-actions-backdrop
        className="fixed inset-0 z-[35]"
        onClick={() => setActionsOpen(false)}
      />}
      <aside aria-label="Capture actions" data-capture-actions className="fixed right-2 top-1/2 z-[36] w-[5rem] -translate-y-1/2">
      <div className="overflow-hidden rounded-[22px] border-2 border-ink bg-card shadow-hard-lg">
        <button
          ref={actionsTriggerRef}
          type="button"
          aria-label="Capture actions"
          aria-expanded={actionsOpen}
          aria-controls={actionsOpen ? "capture-action-tiles" : undefined}
          title={errorMessage ?? (actionsOpen ? "Hide capture actions" : "Show capture actions")}
          onClick={() => setActionsOpen(open => !open)}
          className={cn(
            "relative flex min-h-[3.75rem] w-full flex-col items-center justify-center gap-1 px-1 py-2 font-mono text-[0.5625rem] font-bold uppercase leading-[1.12] tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 md:text-[0.625rem] [&_svg]:size-5",
            actionsOpen
              ? "border-b-2 border-ink/10 bg-primary text-sticker-ink"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          <SlidersHorizontal weight="bold" aria-hidden />
          <span>Actions</span>
          {errorMessage !== null && <span aria-hidden className="absolute right-1.5 top-1.5 size-2 rounded-full bg-destructive" />}
        </button>
        {actionsOpen && <div id="capture-action-tiles" data-capture-actions className="grid max-h-[calc(100dvh-13rem)] gap-1 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tiles}</div>}
      </div>
      {actionsOpen && errorAlert}
    </aside>
    </>;
  }

  return <aside aria-label="Capture actions" data-capture-actions className="fixed right-2 top-1/2 z-20 w-[5.25rem] -translate-y-1/2 md:right-4 xl:right-6">
    <div className="grid max-h-[calc(100dvh-9rem)] gap-1 overflow-y-auto overscroll-contain rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tiles}</div>
    {errorAlert}
  </aside>;
}
