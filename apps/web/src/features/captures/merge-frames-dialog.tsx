import { Play, LayersPlus } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatSubtitleRange } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { MAX_MERGE_FRAMES, mergeCaptureFrames, type SubtitleContextCue } from "./capture-api";
import { stitchCueContext } from "./context-text";

type Direction = "previous" | "next";

const INITIAL_VISIBLE_CUES = 3;
const VISIBLE_CUE_STEP = 3;

type SelectionState = {
  selectedIds: Set<string>;
  visiblePrevious: number;
  visibleNext: number;
};

function initialSelection(): SelectionState {
  return {
    selectedIds: new Set(),
    visiblePrevious: INITIAL_VISIBLE_CUES,
    visibleNext: INITIAL_VISIBLE_CUES,
  };
}

function CueChoice(props: {
  cue: SubtitleContextCue;
  direction: Direction;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const { cue, direction, checked, disabled, onToggle } = props;
  return <label className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition-colors ${checked ? "border-ink bg-sticker-yellow/30" : "border-ink/20 bg-muted/30"} ${disabled ? "cursor-not-allowed opacity-45" : "hover:border-ink/60"}`}>
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
      className="mt-1 size-4 shrink-0 accent-ink"
    />
    <span className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 border-ink/25 bg-muted">
      {cue.kind === "image"
        ? <img src={`/api/v1/captures/${cue.id}/image`} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
        : <span className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground"><Play size={16} fill="currentColor" /><span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.06em]">No still</span></span>}
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]">{direction === "previous" ? "Previous" : "Next"}</Badge>
        <span className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">{formatSubtitleRange(cue.startMs, cue.endMs)}</span>
      </span>
      <span className="mt-2 block whitespace-pre-wrap break-words text-sm italic text-muted-foreground">{cue.text}</span>
    </span>
  </label>;
}

export function MergeFramesDialog(props: {
  capture: Capture;
  current: SubtitleContextCue;
  previous: SubtitleContextCue[];
  next: SubtitleContextCue[];
  contextDraft: string;
  autoCaption: boolean;
  disabled?: boolean | undefined;
  disabledReason?: string | undefined;
}) {
  const { capture, current, previous, next, contextDraft, autoCaption, disabled = false, disabledReason } = props;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<SelectionState>(initialSelection);
  const selectedIds = selection.selectedIds;
  const moments = capture.kind === "moment";
  const units = moments ? "moments" : "frames";

  const selectablePrevious = useMemo(() => previous.filter((cue) => cue.text.trim()), [previous]);
  const selectableNext = useMemo(() => next.filter((cue) => cue.text.trim()), [next]);
  const visiblePreviousCount = Math.min(selection.visiblePrevious, selectablePrevious.length);
  const visibleNextCount = Math.min(selection.visibleNext, selectableNext.length);
  const visiblePrevious = useMemo(
    () => selectablePrevious.slice(0, visiblePreviousCount),
    [selectablePrevious, visiblePreviousCount],
  );
  const visibleNext = useMemo(
    () => selectableNext.slice(0, visibleNextCount),
    [selectableNext, visibleNextCount],
  );
  // The API returns previous cues nearest-first, which is the order selection
  // must follow. The dialog displays the timeline oldest-first instead.
  const chronologicalPrevious = useMemo(() => visiblePrevious.toReversed(), [visiblePrevious]);

  const selectedCues = useMemo(
    () => [
      ...selectablePrevious.filter((cue) => selection.selectedIds.has(cue.id)),
      ...selectableNext.filter((cue) => selection.selectedIds.has(cue.id)),
    ],
    [selectableNext, selectablePrevious, selection.selectedIds],
  );
  const mergedCount = selectedCues.length + 1;
  const mergedUnits = mergedCount === 1 ? (moments ? "moment" : "frame") : units;
  const atLimit = mergedCount >= MAX_MERGE_FRAMES;
  const resetSelection = () => setSelection(initialSelection());

  const preview = useMemo(() => {
    let value = contextDraft.trim() || current.text;
    for (const cue of selectablePrevious) {
      if (!selectedIds.has(cue.id)) continue;
      value = stitchCueContext(value, cue.text, "previous").value;
    }
    for (const cue of selectableNext) {
      if (!selectedIds.has(cue.id)) continue;
      value = stitchCueContext(value, cue.text, "next").value;
    }
    return value;
  }, [contextDraft, current.text, selectableNext, selectablePrevious, selectedIds]);

  const range = useMemo(() => {
    const starts = [current.startMs, ...selectedCues.map((cue) => cue.startMs)];
    const ends = [current.endMs, ...selectedCues.map((cue) => cue.endMs)];
    return { startMs: Math.min(...starts), endMs: Math.max(...ends) };
  }, [current.endMs, current.startMs, selectedCues]);

  const mutation = useMutation({
    mutationFn: () => mergeCaptureFrames(capture.id, selectedCues.map((cue) => cue.id)),
    onSuccess: async (data) => {
      queryClient.setQueryData(["capture", capture.id], { capture: data.capture });
      for (const cue of selectedCues) queryClient.removeQueries({ queryKey: ["capture", cue.id] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      setOpen(false);
      resetSelection();
      const frameCount = selectedCues.length + 1;
      const terms = data.movedEncounterCount > 0
        ? ` ${data.movedEncounterCount} linked ${data.movedEncounterCount === 1 ? "term" : "terms"} moved too.`
        : "";
      toast.success(`${frameCount} ${units} merged into this capture.${terms}`);
    },
  });

  const toggle = (direction: Direction, index: number) => {
    const list = direction === "previous" ? selectablePrevious : selectableNext;
    const cue = list[index];
    if (!cue) return;
    setSelection((current) => {
      const nextIds = new Set(current.selectedIds);
      const removing = nextIds.has(cue.id);
      if (removing) {
        nextIds.delete(cue.id);
        // Keep the selection contiguous with the target: dropping a near cue
        // also drops every farther cue in that direction.
        for (let farther = index + 1; farther < list.length; farther += 1) {
          nextIds.delete(list[farther]!.id);
        }
      } else {
        if (nextIds.size >= MAX_MERGE_FRAMES - 1) return current;
        nextIds.add(cue.id);
      }

      const currentVisible = direction === "previous" ? current.visiblePrevious : current.visibleNext;
      let visible: number;
      if (removing) {
        let lastSelected = -1;
        for (let item = 0; item < list.length; item += 1) {
          if (nextIds.has(list[item]!.id)) lastSelected = item;
        }
        // Collapse the extra cues so the list ends one candidate past the
        // selection, while the first window always stays visible.
        visible = Math.max(INITIAL_VISIBLE_CUES, lastSelected + 2);
      } else {
        // Selecting the last visible cue reveals another batch on that side.
        visible = index >= Math.min(currentVisible, list.length) - 1
          ? currentVisible + VISIBLE_CUE_STEP
          : currentVisible;
      }
      visible = Math.min(list.length, visible);

      return {
        selectedIds: nextIds,
        visiblePrevious: direction === "previous" ? visible : current.visiblePrevious,
        visibleNext: direction === "next" ? visible : current.visibleNext,
      };
    });
  };

  const isEnabled = (direction: Direction, index: number) => {
    const list = direction === "previous" ? selectablePrevious : selectableNext;
    const cue = list[index];
    if (!cue) return false;
    if (atLimit && !selection.selectedIds.has(cue.id)) return false;
    return list.slice(0, index).every((item) => selection.selectedIds.has(item.id));
  };

  if (selectablePrevious.length === 0 && selectableNext.length === 0) return null;

  return <>
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={disabled}
      title={disabled
        ? disabledReason
        : moments
          ? "Merge adjacent timestamp-only moments into one capture. No still is generated."
          : "Merge adjacent video frames into one capture with an image carousel."}
      onClick={() => {
        mutation.reset();
        resetSelection();
        setOpen(true);
      }}
    >
      <LayersPlus strokeWidth={2.25} /> Merge {units}
    </Button>
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (mutation.isPending) return;
      setOpen(nextOpen);
      if (!nextOpen) resetSelection();
    }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Merge adjacent {units}</DialogTitle>
          <DialogDescription>
            {moments
              ? "Pick the neighbouring timestamp-only moments to fold into this capture. Their cue text joins this Context and linked terms move here. No still is generated automatically."
              : "Pick the neighbouring video frames to fold into this capture. Their images become one slideable carousel, their Context joins this one, and linked terms move here."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody data-testid="merge-frames-scroll" className="space-y-5">
          {selectablePrevious.length > 0 && <div className="space-y-2" role="group" aria-label="Cues before">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Cues before</p>
            {chronologicalPrevious.map((cue) => {
              const index = selectablePrevious.indexOf(cue);
              return <CueChoice
                key={cue.id}
                cue={cue}
                direction="previous"
                checked={selectedIds.has(cue.id)}
                disabled={!isEnabled("previous", index)}
                onToggle={() => toggle("previous", index)}
              />;
            })}
          </div>}

          <div className="rounded-xl border-2 border-ink bg-sticker-cyan/20 p-3">
            <div className="flex min-w-0 gap-3">
              <span className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 border-ink/25 bg-muted">
                {capture.imageUrl
                  ? <img src={capture.imageUrl} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
                  : <span className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground"><Play size={16} fill="currentColor" /><span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.06em]">No still</span></span>}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">This capture</p>
                  <span className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]">{formatSubtitleRange(current.startMs, current.endMs)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm italic">{current.text}</p>
              </div>
            </div>
          </div>

          {selectableNext.length > 0 && <div className="space-y-2" role="group" aria-label="Cues after">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Cues after</p>
            {visibleNext.map((cue, index) => <CueChoice
              key={cue.id}
              cue={cue}
              direction="next"
              checked={selectedIds.has(cue.id)}
              disabled={!isEnabled("next", index)}
              onToggle={() => toggle("next", index)}
            />)}
          </div>}

          <div className="rounded-xl border-2 border-dashed border-ink/35 bg-muted/35 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Merged preview</p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{mergedCount} {mergedUnits}</Badge>
                <span className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]">{formatSubtitleRange(range.startMs, range.endMs)}</span>
              </div>
            </div>
            <p className={`mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed ${preview.trim() ? "" : "italic text-muted-foreground"}`}>
              {preview.trim() || "Context will be built from the selected cues."}
            </p>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {moments
                ? `The source moments disappear from the Inbox. You can restore them later with Split moments. No still is generated automatically; open the merged capture and choose Generate still frame when you want one. Translations and personal notes from other moments are added here with timestamp labels.`
                : `The source frames disappear from the Inbox. You can restore them later with Split frames. Translations and personal notes from other frames are added here with timestamp labels.`}
            </p>
            {atLimit && <p className="mt-2 text-xs font-semibold text-sticker-ink">Maximum {MAX_MERGE_FRAMES} {units} per merge. Unselect one to choose another.</p>}
            {autoCaption && <p className="mt-2 text-xs font-semibold text-sticker-ink">Auto-generated captions are involved. Check the wording before trusting unusual words.</p>}
          </div>

        </DialogBody>

        <DialogFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogClose asChild><Button type="button" variant="secondary" disabled={mutation.isPending}>Cancel</Button></DialogClose>
            <Button type="button" disabled={selectedCues.length === 0 || mutation.isPending} onClick={() => mutation.mutate()}>
              <LayersPlus strokeWidth={2.25} /> {mutation.isPending ? "Merging…" : `Merge ${mergedCount} ${mergedUnits}`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
