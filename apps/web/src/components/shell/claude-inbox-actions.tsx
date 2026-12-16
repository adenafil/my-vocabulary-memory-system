import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, FlagPennant, ImageSquare, PencilSimple, Play, PlusCircle, SealCheck, Trash } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { deleteCapture, requestCaptureFrame, updateCapture } from "@/features/captures/capture-api";
import type { Capture, CaptureStatus } from "@/types/api";
import { captureStatusLabel } from "@/lib/tones";
import { cn, formatSubtitleRange } from "@/lib/utils";
import { CaptureQuickDetailsSheet, CaptureQuickEditSheet } from "@/features/captures/capture-quick-edit-sheet";
import { MomentPlayDialog } from "@/features/captures/moment-play-dialog";
import { resolveYouTubeMoment } from "@/features/captures/youtube-moment";
import { TermDialog } from "@/features/terms/term-dialog";

const CAPTURE_STATUSES: readonly CaptureStatus[] = ["inbox", "in_progress", "curated", "archived"];
const actionClass = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";

export type ClaudeInboxAction =
  | { kind: "status"; status: CaptureStatus }
  | { kind: "curate" | "edit" | "details" | "add-term" | "play" | "frame" | "delete" };

function hasPlayableMoment(capture: Capture) {
  return resolveYouTubeMoment(capture) !== null;
}

function frameState(capture: Capture) {
  const frameStatus = capture.kind === "moment" ? capture.frameStatus : null;
  const busy = frameStatus === "queued" || frameStatus === "processing";
  return {
    frameStatus,
    busy,
    label: busy
      ? frameStatus === "queued" ? "Still frame queued" : "Still frame rendering"
      : frameStatus === "failed" ? "Retry still frame" : "Generate still frame",
    actionLabel: frameStatus === "failed" ? "Try again" : "Generate still frame",
  };
}

function frameDescription(capture: Capture) {
  return capture.kind === "moment" && capture.subtitleStartMs !== null && capture.subtitleEndMs !== null
    ? `The video worker re-downloads this section around ${formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}, burns the saved caption into the image, then deletes the video again.`
    : "The video worker re-downloads the video around this timestamp, burns the saved caption into the image, then deletes the video again.";
}

function deleteDescription(capture: Capture) {
  const kind = capture.kind === "text" ? "text" : capture.kind === "moment" ? "timestamped moment" : "image";
  const encounters = typeof capture.encounters?.length === "number" ? `${capture.encounters.length} linked encounters` : "any linked encounters";
  return `This removes the ${kind}, notes, source overrides, and ${encounters}. Canonical terms remain available.`;
}

function statusToast(status: CaptureStatus) {
  if (status === "curated") return "Capture marked as curated.";
  if (status === "in_progress") return "Capture moved to in progress.";
  if (status === "archived") return "Capture archived.";
  return "Capture moved to inbox.";
}

/** Desktop dropdown entries for an Inbox capture, matching the capture action rail. */
export function ClaudeInboxMenuItems({ capture, onAction, pending = false }: {
  capture: Capture;
  onAction: (action: ClaudeInboxAction) => void;
  pending?: boolean;
}) {
  const playable = hasPlayableMoment(capture);
  const frame = frameState(capture);
  return <>
    <DropdownMenuLabel>Status</DropdownMenuLabel>
    <DropdownMenuRadioGroup
      value={capture.status}
      onValueChange={value => {
        if (value !== capture.status) onAction({ kind: "status", status: value as CaptureStatus });
      }}
    >
      {CAPTURE_STATUSES.map(status => <DropdownMenuRadioItem key={status} value={status} disabled={pending}>
        {captureStatusLabel[status]}
      </DropdownMenuRadioItem>)}
    </DropdownMenuRadioGroup>
    <DropdownMenuSeparator />
    {capture.status !== "curated" && <DropdownMenuItem disabled={pending} onSelect={() => onAction({ kind: "curate" })}>
      <SealCheck aria-hidden /> Curate
    </DropdownMenuItem>}
    <DropdownMenuItem disabled={pending} onSelect={() => onAction({ kind: "edit" })}>
      <PencilSimple aria-hidden /> Edit details
    </DropdownMenuItem>
    <DropdownMenuItem disabled={pending} onSelect={() => onAction({ kind: "details" })}>
      <Eye aria-hidden /> Details
    </DropdownMenuItem>
    <DropdownMenuItem disabled={pending} onSelect={() => onAction({ kind: "add-term" })}>
      <PlusCircle aria-hidden /> Add term
    </DropdownMenuItem>
    {playable && <DropdownMenuItem disabled={pending} onSelect={() => onAction({ kind: "play" })}>
      <Play aria-hidden /> Play moment
    </DropdownMenuItem>}
    {capture.kind === "moment" && <DropdownMenuItem disabled={pending || frame.busy} onSelect={() => onAction({ kind: "frame" })}>
      <ImageSquare aria-hidden /> {frame.label}
    </DropdownMenuItem>}
    <DropdownMenuSeparator />
    <DropdownMenuItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" disabled={pending} onSelect={() => onAction({ kind: "delete" })}>
      <Trash aria-hidden /> Delete capture
    </DropdownMenuItem>
  </>;
}

/** Mobile capture menu: a scrollable bottom action sheet above the navigation drawer. */
export function ClaudeInboxActionSheet({ capture, label, open, onOpenChange, onAction, pending = false }: {
  capture: Capture;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (action: ClaudeInboxAction) => void;
  pending?: boolean;
}) {
  const playable = hasPlayableMoment(capture);
  const frame = frameState(capture);
  const run = (action: ClaudeInboxAction) => () => {
    onOpenChange(false);
    onAction(action);
  };

  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-overlay/65 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
      <DialogPrimitive.Content className="fixed inset-x-0 bottom-0 z-[70] flex max-h-[calc(100dvh-1.5rem)] flex-col rounded-t-2xl border-t border-border bg-card shadow-[0_-8px_30px_rgba(0,0,0,0.12)] focus:outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom">
        <div className="shrink-0 px-4 pb-2 pt-2">
          <DialogPrimitive.Title className="truncate text-sm font-semibold text-foreground">{label}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="text-[13px] text-muted-foreground">Capture actions</DialogPrimitive.Description>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <p className="px-3 pb-1 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Status</p>
          <div className="grid gap-0.5">
            {CAPTURE_STATUSES.map(status => {
              const active = capture.status === status;
              return <button
                key={status}
                type="button"
                className={cn(actionClass, active && "bg-secondary")}
                aria-pressed={active}
                disabled={pending || active}
                onClick={run({ kind: "status", status })}
              >
                <FlagPennant size={20} aria-hidden className="shrink-0 text-muted-foreground" />
                <span className="flex-1">{captureStatusLabel[status]}</span>
                {active && <Check size={18} weight="bold" aria-hidden />}
              </button>;
            })}
          </div>
          <div aria-hidden="true" className="mx-2 my-1 border-t border-border" />
          <div className="grid gap-0.5">
            {capture.status !== "curated" && <button type="button" className={actionClass} disabled={pending} onClick={run({ kind: "curate" })}>
              <SealCheck size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Curate
            </button>}
            <button type="button" className={actionClass} disabled={pending} onClick={run({ kind: "edit" })}>
              <PencilSimple size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Edit details
            </button>
            <button type="button" className={actionClass} disabled={pending} onClick={run({ kind: "details" })}>
              <Eye size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Details
            </button>
            <button type="button" className={actionClass} disabled={pending} onClick={run({ kind: "add-term" })}>
              <PlusCircle size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Add term
            </button>
            {playable && <button type="button" className={actionClass} disabled={pending} onClick={run({ kind: "play" })}>
              <Play size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Play moment
            </button>}
            {capture.kind === "moment" && <button type="button" className={actionClass} disabled={pending || frame.busy} onClick={run({ kind: "frame" })}>
              <ImageSquare size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              {frame.label}
            </button>}
            <button type="button" className={cn(actionClass, "text-destructive hover:bg-destructive/10")} disabled={pending} onClick={run({ kind: "delete" })}>
              <Trash size={20} aria-hidden className="shrink-0" />
              Delete capture
            </button>
          </div>
        </div>
        <div aria-hidden="true" className="mx-2 shrink-0 border-t border-border" />
        <div className="shrink-0 px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-1">
          <DialogPrimitive.Close asChild>
            <button type="button" className={cn(actionClass, "justify-center text-muted-foreground")}>Cancel</button>
          </DialogPrimitive.Close>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}

/**
 * Owns the mutations and overlays behind the Claude sidebar Inbox actions so
 * dialogs survive the row disappearing from the Inbox query after curation.
 */
export function useClaudeInboxCaptureActions() {
  const client = useQueryClient();
  const [editTarget, setEditTarget] = useState<Capture | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Capture | null>(null);
  const [termTarget, setTermTarget] = useState<Capture | null>(null);
  const [playTarget, setPlayTarget] = useState<Capture | null>(null);
  const [frameTarget, setFrameTarget] = useState<Capture | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Capture | null>(null);

  const statusMutation = useMutation({
    mutationFn: ({ capture, status }: { capture: Capture; status: CaptureStatus }) => updateCapture(capture.id, { status }),
    onSuccess: async (data, variables) => {
      client.setQueryData(["capture", variables.capture.id], current => {
        const cached = current as { capture?: Capture } | undefined;
        return cached?.capture ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters } } : current;
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["capture", variables.capture.id] }),
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
        client.invalidateQueries({ queryKey: ["sessions"] }),
        client.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success(statusToast(variables.status));
    },
    onError: error => toast.error(error.message),
  });

  const frameMutation = useMutation({
    mutationFn: (capture: Capture) => requestCaptureFrame(capture.id),
    onSuccess: async (data, capture) => {
      setFrameTarget(null);
      client.setQueryData(["capture", capture.id], current => {
        const cached = current as { capture?: Capture } | undefined;
        return cached?.capture ? { capture: { ...cached.capture, ...data.capture, encounters: cached.capture.encounters } } : current;
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["capture", capture.id] }),
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
      ]);
      toast.success("Still frame queued. The video worker will download this section and render it.");
    },
    onError: error => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (capture: Capture) => deleteCapture(capture.id),
    onSuccess: async (_data, capture) => {
      setDeleteTarget(null);
      client.removeQueries({ queryKey: ["capture", capture.id] });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
        client.invalidateQueries({ queryKey: ["sessions"] }),
        client.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Capture and linked encounters deleted.");
    },
    onError: error => toast.error(error.message),
  });

  const perform = (capture: Capture, action: ClaudeInboxAction) => {
    switch (action.kind) {
      case "status":
        if (action.status !== capture.status) statusMutation.mutate({ capture, status: action.status });
        break;
      case "curate":
        statusMutation.mutate({ capture, status: "curated" });
        break;
      case "edit":
        setEditTarget(capture);
        break;
      case "details":
        setDetailsTarget(capture);
        break;
      case "add-term":
        setTermTarget(capture);
        break;
      case "play":
        setPlayTarget(capture);
        break;
      case "frame":
        setFrameTarget(capture);
        break;
      case "delete":
        setDeleteTarget(capture);
        break;
    }
  };

  const pending = statusMutation.isPending || frameMutation.isPending || deleteMutation.isPending;
  const frame = frameTarget ? frameState(frameTarget) : null;

  const dialogs: ReactNode = <>
    {editTarget && <CaptureQuickEditSheet key={editTarget.id} capture={editTarget} open onOpenChange={open => !open && setEditTarget(null)} />}
    {detailsTarget && <CaptureQuickDetailsSheet key={detailsTarget.id} capture={detailsTarget} open onOpenChange={open => !open && setDetailsTarget(null)} />}
    {termTarget && <TermDialog captureId={termTarget.id} trigger={null} open onOpenChange={open => !open && setTermTarget(null)} />}
    {playTarget && <MomentPlayDialog capture={playTarget} open onOpenChange={open => !open && setPlayTarget(null)} />}
    {frameTarget && frame && <AlertDialog open onOpenChange={open => !open && !frameMutation.isPending && setFrameTarget(null)}>
      <AlertDialogContent className="z-[60]" overlayClassName="z-[60]">
        <AlertDialogHeader>
          <AlertDialogTitle>{frame.frameStatus === "failed" ? "Generate a still frame again?" : "Generate a still frame?"}</AlertDialogTitle>
          <AlertDialogDescription>{frameDescription(frameTarget)}</AlertDialogDescription>
          {frameTarget.frameError && <p className="break-words text-sm font-semibold text-destructive">Last attempt: {frameTarget.frameError}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={frameMutation.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={frameMutation.isPending} onClick={() => frameMutation.mutate(frameTarget)}>{frame.actionLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
    {deleteTarget && <AlertDialog open onOpenChange={open => !open && !deleteMutation.isPending && setDeleteTarget(null)}>
      <AlertDialogContent className="z-[60]" overlayClassName="z-[60]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this capture permanently?</AlertDialogTitle>
          <AlertDialogDescription>{deleteDescription(deleteTarget)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteTarget)}>Delete permanently</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
  </>;

  return { perform, pending, dialogs };
}
