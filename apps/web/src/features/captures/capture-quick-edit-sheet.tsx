import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { HelpLabel } from "@/components/ui/field-help";
import { focusFirstError } from "@/components/ui/form-field";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { emptyToNull, formatSubtitleTimecode, fromDateTimeLocalValue, parseSubtitleTimecode, toDateTimeLocalValue } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { clearCaptureContent, getCapture, replaceCaptureImage, setCaptureSession, splitCaptureFrames, updateCapture, type SubtitleContextCue } from "./capture-api";
import { CAPTURE_DETAIL_STALE_TIME, captureDetailQueryKey } from "./capture-prefetch";
import { textContentPatch } from "./capture-content";
import { captureDetailsSchema, type CaptureDetailsValues } from "./capture-details-schema";
import { CaptureDetailsSheet, CaptureDetailsViewSheet } from "./capture-details-sheet";
import { stitchCueContext, type StitchDirection } from "./context-text";
import { OcrCropDialog, type OcrApplyMode } from "./ocr-crop-dialog";
import { canEditMomentTiming } from "./youtube-moment";

function detailsDefaults(capture: Capture): CaptureDetailsValues {
  const timingEditable = canEditMomentTiming(capture);
  return {
    textContent: capture.kind === "text" ? capture.textContent ?? "" : "",
    contextText: capture.contextText ?? "",
    translation: capture.translation ?? "",
    personalNote: capture.personalNote ?? "",
    sourceType: capture.sourceOverrides.sourceType ?? "",
    sourceTitle: capture.sourceOverrides.sourceTitle ?? "",
    sourceDetail: capture.sourceOverrides.sourceDetail ?? "",
    sourceUrl: capture.sourceOverrides.sourceUrl ?? "",
    encounteredAt: capture.sourceOverrides.encounteredAt ? toDateTimeLocalValue(capture.sourceOverrides.encounteredAt) : "",
    subtitleStart: timingEditable ? formatSubtitleTimecode(capture.subtitleStartMs ?? 0) : "",
    subtitleEnd: timingEditable ? formatSubtitleTimecode(capture.subtitleEndMs ?? 0) : "",
  };
}

function useCaptureDetail(capture: Capture, enabled: boolean) {
  const query = useQuery({
    queryKey: captureDetailQueryKey(capture.id),
    queryFn: () => getCapture(capture.id),
    enabled,
    placeholderData: { capture },
    staleTime: CAPTURE_DETAIL_STALE_TIME,
  });
  return query.data?.capture ?? capture;
}

/** Read-only details for a capture opened from the sidebar, without leaving the page. */
export function CaptureQuickDetailsSheet({ capture: initialCapture, open, onOpenChange }: {
  capture: Capture;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const capture = useCaptureDetail(initialCapture, open);
  return <CaptureDetailsViewSheet capture={capture} open={open} onOpenChange={onOpenChange} />;
}

/**
 * The Curation details editor for captures opened outside the capture page,
 * such as the Claude sidebar Inbox queue. It reuses the same fields and sheet
 * as capture detail while keeping edits on the current route.
 */
export function CaptureQuickEditSheet({ capture: initialCapture, open, onOpenChange }: {
  capture: Capture;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const capture = useCaptureDetail(initialCapture, open);
  const form = useForm<CaptureDetailsValues>({
    resolver: zodResolver(captureDetailsSchema),
    defaultValues: detailsDefaults(capture),
  });
  const contextDraft = form.watch("contextText");
  const hydratedId = useRef<string | null>(null);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrExistingContext, setOcrExistingContext] = useState("");
  const [contentError, setContentError] = useState<Error | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const sameCapture = hydratedId.current === capture.id;
    hydratedId.current = capture.id;
    form.reset(detailsDefaults(capture), { keepDirtyValues: sameCapture });
  }, [capture, form, open]);

  const mutation = useMutation({
    mutationFn: (values: CaptureDetailsValues) => {
      const startMs = parseSubtitleTimecode(values.subtitleStart);
      const endMs = parseSubtitleTimecode(values.subtitleEnd);
      const timing = canEditMomentTiming(capture) && startMs !== null && endMs !== null
        ? { subtitleStartMs: startMs, subtitleEndMs: endMs }
        : {};
      const text = textContentPatch(capture, values.textContent);
      if (text.error) throw new Error(text.error);
      return updateCapture(capture.id, {
        ...timing,
        ...text.patch,
        contextText: emptyToNull(values.contextText),
        translation: emptyToNull(values.translation),
        personalNote: emptyToNull(values.personalNote),
        sourceType: emptyToNull(values.sourceType),
        sourceTitle: emptyToNull(values.sourceTitle),
        sourceDetail: emptyToNull(values.sourceDetail),
        sourceUrl: emptyToNull(values.sourceUrl),
        encounteredAt: values.encounteredAt ? fromDateTimeLocalValue(values.encounteredAt, capture.sourceOverrides.encounteredAt) : null,
      });
    },
    onSuccess: async data => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success(capture.status === "inbox" && data.capture.status === "in_progress" ? "Saved. Moved to in progress." : "Capture saved.");
      onOpenChange(false);
    },
    onError: error => toast.error(error.message),
  });

  const replaceImageMutation = useMutation({
    mutationFn: (file: File) => replaceCaptureImage(capture.id, file),
    onSuccess: async data => {
      setContentError(null);
      if (data.duplicate) {
        toast.success("This image is already on this capture.");
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Image replaced.");
    },
    onError: error => {
      setContentError(error);
      toast.error(error.message);
    },
  });

  const clearContentMutation = useMutation({
    mutationFn: () => clearCaptureContent(capture.id),
    onSuccess: async data => {
      setContentError(null);
      if (capture.kind === "text") {
        form.resetField("textContent", { defaultValue: "" });
        form.clearErrors("textContent");
      }
      queryClient.setQueryData(captureDetailQueryKey(capture.id), { capture: data.capture });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Content cleared. This capture is ready for new content.");
    },
    onError: error => {
      setContentError(error);
      toast.error(error.message);
    },
  });

  const sessionMutation = useMutation({
    mutationFn: (captureSessionId: string | null) => setCaptureSession([capture.id], captureSessionId, captureSessionId ? "adopt_destination" : "preserve_current"),
    onSuccess: async () => {
      const wasInbox = capture.status === "inbox";
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
      ]);
      toast.success(wasInbox ? "Session membership updated. Moved to in progress." : "Session membership updated.");
    },
    onError: error => toast.error(error.message),
  });

  const frames = capture.kind === "text" ? [] : capture.frames ?? [];
  const activeFrame = frames.find(frame => frame.id === activeFrameId) ?? frames.find(frame => frame.isPrimary) ?? frames[0] ?? null;
  const splitMutation = useMutation({
    mutationFn: () => splitCaptureFrames(capture.id),
    onSuccess: async data => {
      hydratedId.current = null;
      setActiveFrameId(null);
      queryClient.setQueryData(captureDetailQueryKey(capture.id), { capture: data.capture });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-subtitle-context"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      const splitMoments = capture.kind === "moment" || frames.some(frame => frame.imageUrl === null);
      toast.success(`${data.restoredFrameCount} ${splitMoments ? "moments" : "frames"} split. This capture is back to its pre-merge state.`);
    },
    onError: error => toast.error(error.message),
  });

  const handleSave = form.handleSubmit(
    values => mutation.mutate(values),
    errors => focusFirstError(form, errors),
  );

  const applyExtractedText = (text: string, mode: OcrApplyMode) => {
    const current = form.getValues("contextText");
    const next = mode === "append" ? [current.trim(), text].filter(Boolean).join("\n") : text;
    form.setValue("contextText", next, { shouldDirty: true, shouldValidate: true });
    setOcrOpen(false);
    toast.success(mode === "append" ? "Extracted text appended to Context. Review it, then save." : "Extracted text added to Context. Review it, then save.");
  };

  const addSubtitleCue = (direction: StitchDirection, cue: SubtitleContextCue) => {
    const result = stitchCueContext(form.getValues("contextText"), cue.text, direction);
    if (result.action === "unchanged") return;
    form.setValue("contextText", result.value, { shouldDirty: true, shouldValidate: true });
    toast.success(direction === "previous" ? "Previous cue added to Context. Review it, then save." : "Next cue added to Context. Review it, then save.");
  };

  const sessionControl = <div className="min-w-0 space-y-2 rounded-xl border-2 border-ink/20 bg-muted/30 p-3">
    <HelpLabel htmlFor="capture-session-sidebar" label="session" help="Group this capture with one activity or source. Moving adopts that Session's source info; detaching keeps the current values on this capture.">Session</HelpLabel>
    <SessionCombobox id="capture-session-sidebar" label="Session" value={capture.captureSessionId} valueLabel={capture.sessionName} onChange={value => sessionMutation.mutate(value)} disabled={sessionMutation.isPending} />
    <p className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground">Changing Session applies immediately. Moving adopts the destination Session metadata; detaching preserves the current effective source fields.</p>
  </div>;

  return <>
    <CaptureDetailsSheet
      capture={capture}
      form={form}
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) setContentError(null);
        onOpenChange(nextOpen);
      }}
      contextDraft={contextDraft}
      pending={mutation.isPending}
      errorMessage={mutation.isError ? mutation.error.message : null}
      onSave={handleSave}
      onExtractFromScreenshot={() => {
        setOcrExistingContext(form.getValues("contextText"));
        setOcrOpen(true);
      }}
      onAddSubtitleCue={addSubtitleCue}
      sessionControl={sessionControl}
      activeFrameId={activeFrame?.id ?? null}
      onSelectFrame={setActiveFrameId}
      onSplitFrames={() => splitMutation.mutate()}
      splitPending={splitMutation.isPending}
      onReplaceImage={file => {
        setContentError(null);
        replaceImageMutation.mutate(file);
      }}
      onClearContent={() => {
        setContentError(null);
        clearContentMutation.mutate();
      }}
      contentPending={replaceImageMutation.isPending || clearContentMutation.isPending}
      contentError={contentError}
    />
    {capture.kind === "image" && capture.imageUrl && <OcrCropDialog
      open={ocrOpen}
      onOpenChange={setOcrOpen}
      captureId={capture.id}
      imageUrl={capture.imageUrl}
      existingContext={ocrExistingContext}
      mode="context"
      onApply={applyExtractedText}
    />}
  </>;
}
