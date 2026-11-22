import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { formatSubtitleRange } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { getSubtitleContext, SUBTITLE_CONTEXT_MERGE_LIMIT, type SubtitleContextCue } from "./capture-api";
import { contextContainsCue, cueLooksUnfinished, type StitchDirection } from "./context-text";
import { MergeFramesDialog } from "./merge-frames-dialog";

function CueRow(props: {
  label: string;
  actionLabel: string;
  cue: SubtitleContextCue;
  onAdd: (cue: SubtitleContextCue) => void;
}) {
  const { label, actionLabel, cue, onAdd } = props;
  return (
    <div className="min-w-0 border-t-2 border-ink/10 pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">
          {label} · {formatSubtitleRange(cue.startMs, cue.endMs)}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => onAdd(cue)}>
          {actionLabel}
        </Button>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm italic text-muted-foreground">{cue.text}</p>
    </div>
  );
}

export function SubtitleContextHelp(props: {
  capture: Capture;
  contextDraft: string;
  autoCaption: boolean;
  mergeDisabled?: boolean;
  mergeDisabledReason?: string;
  onAddCue: (direction: StitchDirection, cue: SubtitleContextCue) => void;
}) {
  const { capture, contextDraft, autoCaption, mergeDisabled, mergeDisabledReason, onAddCue } = props;
  const captureId = capture.id;
  const query = useQuery({
    queryKey: ["capture-subtitle-context", captureId, SUBTITLE_CONTEXT_MERGE_LIMIT],
    queryFn: () => getSubtitleContext(captureId, SUBTITLE_CONTEXT_MERGE_LIMIT),
    retry: false,
    staleTime: 60_000,
  });

  if (query.isPending) {
    return <p className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">Reading nearby cues…</p>;
  }
  if (query.isError) {
    return <p className="text-xs text-muted-foreground">Nearby subtitle cues are unavailable.</p>;
  }
  if (!query.data) return null;

  const previous = query.data.previous.filter(cue => cue.text.trim() && !contextContainsCue(contextDraft, cue.text));
  const next = query.data.next.filter(cue => cue.text.trim() && !contextContainsCue(contextDraft, cue.text));
  // Merge only pairs the same kind, so a moment never swallows an image frame
  // (or the reverse). Cue stitching above stays available across both.
  const mergePrevious = query.data.previous.filter(cue => cue.text.trim() && cue.kind === capture.kind);
  const mergeNext = query.data.next.filter(cue => cue.text.trim() && cue.kind === capture.kind);
  const previousCue = previous[0] ?? null;
  const nextCue = next[0] ?? null;
  const alreadyMerged = (capture.frameCount ?? 1) > 1 || (capture.frames?.length ?? 1) > 1;
  const canMerge = query.data.source === "video"
    && (capture.kind === "image" || capture.kind === "moment")
    && !alreadyMerged
    && (mergePrevious.length > 0 || mergeNext.length > 0);

  if (!previousCue && !nextCue && !canMerge) return null;

  return <div className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-muted-foreground">Subtitle context</p>
      {canMerge && <MergeFramesDialog
        capture={capture}
        current={query.data.current}
        previous={mergePrevious}
        next={mergeNext}
        contextDraft={contextDraft}
        autoCaption={autoCaption}
        disabled={mergeDisabled}
        disabledReason={mergeDisabledReason}
      />}
    </div>
    {autoCaption && (
      <p className="mt-2 text-xs font-semibold text-sticker-ink">
        Auto-generated captions — check the wording before saving it as Context.
      </p>
    )}
    {nextCue && cueLooksUnfinished(contextDraft) && (
      <p className="mt-2 text-xs text-muted-foreground">
        This cue looks unfinished. Add the next cue to complete the sentence.
      </p>
    )}
    <div className="mt-3 grid gap-3">
      {previousCue && (
        <CueRow
          label="Previous cue"
          actionLabel="Add previous cue"
          cue={previousCue}
          onAdd={cue => onAddCue("previous", cue)}
        />
      )}
      {nextCue && (
        <CueRow
          label="Next cue"
          actionLabel="Add next cue"
          cue={nextCue}
          onAdd={cue => onAddCue("next", cue)}
        />
      )}
    </div>
  </div>;
}
