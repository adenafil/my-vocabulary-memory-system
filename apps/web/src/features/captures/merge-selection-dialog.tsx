import { ImageSquare, Play, StackPlus } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { markdownToPlainText } from "@/lib/markdown";
import { formatSubtitleRange } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { mergeCaptureFrames } from "./capture-api";
import type { CaptureMergePlan } from "./capture-selection-merge";

function captureTitle(capture: Capture): string {
  const context = markdownToPlainText(capture.contextText ?? "").replace(/\s+/g, " ").trim();
  if (context) return context;
  if (capture.kind === "moment") return "Timestamped moment";
  return capture.originalFilename?.trim() || "Video frame";
}

function CapturePreview({ capture, role }: { capture: Capture; role: "target" | "source" }) {
  return <li className="flex min-w-0 items-center gap-3 rounded-xl border-2 border-ink/20 bg-card p-2.5">
    <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-lg border-2 border-ink/25 bg-muted">
      {capture.kind === "image" && capture.imageUrl
        ? <img src={capture.imageUrl} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
        : capture.kind === "image"
          ? <ImageSquare size={20} className="text-muted-foreground" />
          : <Play size={18} weight="fill" className="text-muted-foreground" />}
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-1.5">
        {role === "target"
          ? <Badge>Stays</Badge>
          : <Badge variant="secondary">Folds in</Badge>}
        {capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && <span className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">{formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}</span>}
      </span>
      <span className="mt-1 line-clamp-2 block text-sm font-semibold leading-snug">{captureTitle(capture)}</span>
    </span>
  </li>;
}

/**
 * Confirms a merge planned from a multi-capture selection. The target is always
 * the earliest cue in story order; every later cue is folded into it and can be
 * restored later from the merged capture's Split action.
 */
export function MergeSelectionDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: CaptureMergePlan;
  /** Runs after the merge succeeds; the page uses it to leave selection mode. */
  onMerged: () => void;
}) {
  const { open, onOpenChange, plan, onMerged } = props;
  const queryClient = useQueryClient();
  const total = plan.ordered.length;
  const noun = plan.units === "moments" ? "moment" : "frame";
  const sourceCount = plan.sources.length;
  const movesToProgress = plan.target.status === "inbox";

  const mutation = useMutation({
    mutationFn: () => mergeCaptureFrames(plan.target.id, plan.sources.map((source) => source.id)),
    onSuccess: (data) => {
      queryClient.setQueryData(["capture", plan.target.id], { capture: data.capture });
      for (const source of plan.sources) queryClient.removeQueries({ queryKey: ["capture", source.id] });
      // Close and leave selection mode before cached lists refetch: the source
      // rows disappear from the selection, which would otherwise unmount this
      // dialog mid-success.
      onOpenChange(false);
      onMerged();
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", plan.target.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["session-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      const terms = data.movedEncounterCount > 0
        ? ` ${data.movedEncounterCount} linked ${data.movedEncounterCount === 1 ? "term" : "terms"} moved too.`
        : "";
      const moved = movesToProgress ? " It moved to In progress." : "";
      toast.success(`${total} ${plan.units} merged into the earliest capture.${terms}${moved}`);
    },
  });

  return <Dialog open={open} onOpenChange={(next) => { if (!mutation.isPending) onOpenChange(next); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Merge {total} {plan.units}?</DialogTitle>
        <DialogDescription>
          The earliest capture in story order stays in the list. The {sourceCount} later {sourceCount === 1 ? noun : plan.units} {sourceCount === 1 ? "becomes" : "become"} part of it and {sourceCount === 1 ? "leaves" : "leave"} the list until you split it again.
        </DialogDescription>
      </DialogHeader>

      <DialogBody data-testid="merge-selection-scroll" className="space-y-4">
        <div className="rounded-xl border-2 border-dashed border-ink/35 bg-muted/35 p-3">
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Target</p>
          <ul className="mt-2"><CapturePreview capture={plan.target} role="target" /></ul>
          <p className="mt-4 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Folded in</p>
          <ul className="mt-2 space-y-2">{plan.sources.map((source) => <CapturePreview key={source.id} capture={source} role="source" />)}</ul>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {plan.units === "moments"
            ? "No still is generated automatically. Open the merged capture and choose Generate still frame when you want one."
            : "The target keeps its image and the later frames become slides in its carousel."}
          {" "}Translations and personal notes from the folded captures are added to the target with timestamp labels.
        </p>
      </DialogBody>

      <DialogFooter>
        {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <DialogClose asChild><Button type="button" variant="secondary" disabled={mutation.isPending}>Cancel</Button></DialogClose>
          <Button type="button" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
            <StackPlus weight="bold" /> {mutation.isPending ? "Merging…" : `Merge ${total} ${plan.units}`}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
