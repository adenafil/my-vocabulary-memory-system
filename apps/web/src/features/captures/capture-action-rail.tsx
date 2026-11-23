import * as SelectPrimitive from "@radix-ui/react-select";
import { Eye, EyeSlash, FlagPennant, ImageSquare, PencilSimple, SealCheck, Trash } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem } from "@/components/ui/select";
import { captureStatusLabel, captureStatusTone, TONE_INK, TONE_SOFT } from "@/lib/tones";
import { cn, formatSubtitleRange } from "@/lib/utils";
import type { Capture, CaptureStatus } from "@/types/api";

const RAIL_TILE_CLASS = "flex min-h-[3.75rem] w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 py-1.5 text-center font-mono text-[0.5625rem] font-bold uppercase leading-[1.12] tracking-[0.08em] transition-[transform,box-shadow,background-color,color] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 md:text-[0.625rem] [&_svg]:size-5 [&_svg]:shrink-0";

/** Shared tile used by the rail and by dialogs that need a custom trigger. */
export function CaptureRailButton({ icon, label, active = false, danger = false, className, ref, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode;
  label: ReactNode;
  active?: boolean;
  danger?: boolean;
  ref?: React.Ref<HTMLButtonElement> | undefined;
}) {
  return <button
    ref={ref}
    type="button"
    className={cn(
      RAIL_TILE_CLASS,
      active
        ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm"
        : danger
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
  detailsOpen: boolean;
  onToggleDetails: () => void;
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
 * The capture page's action dock. It borrows the mobile bottom-nav pill
 * language, but stands vertically against the right edge and stays put while
 * the terms column scrolls. Every action here used to live in the page header
 * or below Curation details.
 */
export function CaptureActionRail({
  capture,
  addTermAction,
  onStatusChange,
  statusPending = false,
  onMarkCurated,
  markCuratedPending = false,
  detailsOpen,
  onToggleDetails,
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
  const statusTone = captureStatusTone(capture.status);
  const frameStatus = capture.kind === "moment" ? capture.frameStatus : null;
  const frameBusy = framePending || frameStatus === "queued" || frameStatus === "processing";
  const frameLabel = framePending ? "Queueing" : frameStatus === "queued" ? "Queued" : frameStatus === "processing" ? "Rendering" : frameStatus === "failed" ? "Retry" : "Frame";
  const frameDescription = capture.kind === "moment" && capture.subtitleStartMs !== null && capture.subtitleEndMs !== null
    ? `The video worker re-downloads this section around ${formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}, burns the saved caption into the image, then deletes the video again.`
    : "The video worker re-downloads the video around this timestamp, burns the saved caption into the image, then deletes the video again.";

  return <aside aria-label="Capture actions" data-capture-actions className="fixed right-2 top-1/2 z-20 w-[4.5rem] -translate-y-1/2 md:right-4 md:w-[4.75rem] xl:right-6">
    <div className="grid max-h-[calc(100dvh-9rem)] gap-1 overflow-y-auto overscroll-contain rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
        label={hasDetails ? "Edit details" : "Add details"}
        aria-label={hasDetails ? "Edit details" : "Add details"}
        aria-haspopup="dialog"
        onClick={onEditDetails}
      />

      <CaptureRailButton
        icon={detailsOpen ? <EyeSlash weight="bold" aria-hidden /> : <Eye weight="bold" aria-hidden />}
        label={detailsOpen ? "Hide details" : "Show details"}
        aria-label={detailsOpen ? "Hide details" : "Show details"}
        aria-expanded={detailsOpen}
        aria-controls={detailsOpen ? "capture-details-panel" : undefined}
        active={detailsOpen}
        onClick={onToggleDetails}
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
    </div>

    {errorMessage !== null && <p role="alert" className="mt-1.5 rounded-xl border-2 border-destructive bg-card px-2 py-1.5 text-[0.625rem] font-semibold leading-snug text-destructive shadow-hard-sm">{errorMessage}</p>}
  </aside>;
}
