import { Split, Save, Images, WandSparkles, Play, Captions, FileText, Copy, Check, ImagePlus, Eraser } from "lucide-react";
import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Link } from "react-router";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError, fieldA11y } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { MarkdownText } from "@/components/ui/markdown-text";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Sticker } from "@/components/ui/sticker";
import { Textarea } from "@/components/ui/textarea";
import { LoopContextButton } from "@/features/speech/loop-context-button";
import { getLoopingSpeech, getLoopingSpeechPlaybackFor, subscribeToLoopingSpeech, subscribeToLoopingSpeechPlayback } from "@/features/speech/looping-speech-session";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { cn, formatSubtitleRange, formatSubtitleTimecode, parseSubtitleTimecode } from "@/lib/utils";
import type { Capture } from "@/types/api";
import type { SubtitleContextCue } from "./capture-api";
import type { CaptureDetailsValues } from "./capture-details-schema";
import { captureContentSupport, captureHasContent, duplicateCaptureIdFromError, MERGED_CONTENT_LOCKED_MESSAGE, TEXT_CONTENT_EMPTY_ERROR } from "./capture-content";
import type { StitchDirection } from "./context-text";
import { SubtitleContextHelp } from "./subtitle-context-help";
import { isYouTubeCapture, resolveYouTubeMoment, youtubeThumbnailUrl } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

type SummaryRow = { label: string; content: ReactNode };

export function hasCaptureDetails(capture: Capture) {
  return Boolean(capture.contextText || capture.translation || capture.personalNote || capture.sourceType || capture.sourceTitle || capture.sourceDetail || capture.sourceUrl || (capture.kind === "image" && (capture.pdfPageText || capture.pdfPageNumber != null)));
}

export function CaptureDetailsSummary({ capture, expanded = false, showCurationMeta = false }: { capture: Capture; expanded?: boolean; showCurationMeta?: boolean }) {
  const loopActive = useSyncExternalStore(subscribeToLoopingSpeech, getLoopingSpeech, () => null);
  const loopPlayback = useSyncExternalStore(subscribeToLoopingSpeechPlayback, () => getLoopingSpeechPlaybackFor(capture.id), () => null);
  const looping = loopActive?.id === capture.id;
  const loopRange = looping ? loopPlayback?.range ?? null : null;
  const contextPlainText = capture.contextText ? markdownToPlainText(capture.contextText) : "";
  const source = [capture.sourceType, capture.sourceTitle, capture.sourceDetail].filter(Boolean).join(" · ");
  const rows: Array<SummaryRow | null> = [
    showCurationMeta ? { label: "Status", content: <Sticker tone={captureStatusTone(capture.status)}>{captureStatusLabel[capture.status]}</Sticker> } : null,
    showCurationMeta ? {
      label: "Session",
      content: capture.captureSessionId
        ? <Link to={`/sessions/${capture.captureSessionId}`} className="font-semibold underline decoration-2 underline-offset-2 hover:text-foreground">{capture.sessionName || "View Session"}</Link>
        : "No Session",
    } : null,
    capture.contextText ? {
      label: "Context",
      content: <div className="flex min-w-0 items-start gap-2">
        <MarkdownText
          value={capture.contextText}
          className={cn("min-w-0 flex-1", !expanded && !looping && "line-clamp-3")}
          highlight={loopRange && contextPlainText ? { text: contextPlainText, range: loopRange } : undefined}
        />
        {/* YouTube captures already have a player; the looping reader skips them. */}
        {!isYouTubeCapture(capture) && <LoopContextButton captureId={capture.id} text={capture.contextText} label="context" className="shrink-0" />}
      </div>,
    } : null,
    capture.translation ? { label: "Translation", content: <MarkdownText value={capture.translation} className={cn(!expanded && "line-clamp-2")} /> } : null,
    source ? { label: "Source", content: source } : null,
    capture.kind === "image" && capture.pdfPageNumber != null ? {
      label: "PDF",
      content: `${capture.pdfDocumentName || "PDF document"} · Page ${capture.pdfPageNumber}${capture.pdfPageCount != null ? ` of ${capture.pdfPageCount}` : ""}`,
    } : null,
    capture.sourceUrl ? { label: "Link", content: <a href={capture.sourceUrl} target="_blank" rel="noreferrer" className="break-all font-semibold underline decoration-2 underline-offset-2 hover:text-foreground">{capture.sourceUrl}</a> } : null,
    capture.personalNote ? { label: "Note", content: <MarkdownText value={capture.personalNote} className={cn(!expanded && "line-clamp-2")} /> } : null,
  ];
  const visibleRows = rows.filter((row): row is SummaryRow => row !== null);
  const hasContent = hasCaptureDetails(capture);

  if (!hasContent && !showCurationMeta) return <p className="text-sm leading-relaxed text-muted-foreground">No context, translation, or source yet. Add details when you are ready.</p>;

  return <div>
    <dl className="grid gap-x-5 gap-y-3 border-l-2 border-ink/15 pl-4 text-sm sm:grid-cols-[5.5rem_minmax(0,1fr)]">
      {visibleRows.map(row => (
        <div key={row.label} className="contents">
          <dt className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground sm:pt-1">{row.label}</dt>
          <dd className="min-w-0 break-words text-muted-foreground">{row.content}</dd>
        </div>
      ))}
    </dl>
    {!hasContent && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">No context, translation, or source yet. Add details when you are ready.</p>}
  </div>;
}

/** A read-only view of a capture's saved details. Editing stays in CaptureDetailsSheet. */
export function CaptureDetailsViewSheet({ capture, open, onOpenChange, returnFocus }: {
  capture: Capture;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: React.RefObject<HTMLElement | null>;
}) {
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent closeLabel="Close details" onCloseAutoFocus={event => {
      const target = returnFocus?.current;
      if (!target?.isConnected) return;
      event.preventDefault();
      target.focus();
    }}>
      <SheetHeader>
        <SheetTitle>Capture details</SheetTitle>
        <SheetDescription>Saved status, Session, context, source, and notes for this capture, in read-only form.</SheetDescription>
      </SheetHeader>
      <SheetBody className="max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
        <CaptureDetailsSummary capture={capture} expanded showCurationMeta />
      </SheetBody>
      <SheetFooter>
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">Read-only</p>
          <SheetClose asChild><Button type="button" variant="secondary">Close</Button></SheetClose>
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}

export function CaptureDetailsSheet(props: {
  capture: Capture;
  form: UseFormReturn<CaptureDetailsValues>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contextDraft: string;
  pending: boolean;
  errorMessage: string | null;
  onSave: (event: React.FormEvent<HTMLFormElement>) => void;
  onExtractFromScreenshot: () => void;
  onAddSubtitleCue: (direction: StitchDirection, cue: SubtitleContextCue) => void;
  /** Session changes apply immediately, so this control sits outside the form fields. */
  sessionControl?: ReactNode;
  activeFrameId?: string | null;
  onSelectFrame?: (frameId: string) => void;
  onSplitFrames?: () => void;
  splitPending?: boolean;
  /** Replaces the image content of this capture in place. */
  onReplaceImage?: (file: File) => void;
  /** Clears the capture's content while keeping the capture and its details. */
  onClearContent?: () => void;
  contentPending?: boolean;
  contentError?: Error | null;
  returnFocus?: React.RefObject<HTMLElement | null>;
}) {
  const { capture, form, open, onOpenChange, contextDraft, pending, errorMessage, onSave, onExtractFromScreenshot, onAddSubtitleCue, sessionControl, activeFrameId, onSelectFrame, onSplitFrames, splitPending = false, onReplaceImage, onClearContent, contentPending = false, contentError = null, returnFocus } = props;
  const frames = capture.kind === "text" ? [] : capture.frames ?? [];
  // Source moments stay image-less even after one still is generated for the
  // merged capture, so a single null URL is enough to switch the wording.
  const framesAreMoments = frames.some((frame) => frame.imageUrl === null);
  const frameNoun = framesAreMoments ? "moments" : "frames";
  const frameTitle = framesAreMoments ? "Moments in this capture" : "Frames in this moment";
  const [pdfTextCopied, setPdfTextCopied] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const contentSupport = captureContentSupport(capture);
  const contentMerged = contentSupport === "merged";
  const hasContent = captureHasContent(capture);
  const contentBusy = contentPending || pending;
  const duplicateCaptureId = duplicateCaptureIdFromError(contentError);
  const copyPdfPageText = () => {
    if (capture.kind !== "image" || !capture.pdfPageText || !navigator.clipboard) return;
    void navigator.clipboard.writeText(capture.pdfPageText).then(() => setPdfTextCopied(true)).catch(() => {});
  };
  const submitDetails = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (capture.kind === "text" && captureHasContent(capture) && !form.getValues("textContent").trim()) {
      form.setError("textContent", { type: "manual", message: TEXT_CONTENT_EMPTY_ERROR });
      return;
    }
    onSave(event);
  };
  const contentErrorAlert = contentError && <Alert role="alert">
    <span>{contentError.message}</span>
    {duplicateCaptureId && <Link to={`/captures/${duplicateCaptureId}`} className="ml-2 font-bold underline decoration-2 underline-offset-2">Open existing capture</Link>}
  </Alert>;
  const clearContentDialog = <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="secondary" size="sm" disabled={contentBusy}>
        <Eraser strokeWidth={2.25} /> Clear content
      </Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Clear this content?</AlertDialogTitle>
        <AlertDialogDescription>
          This removes the saved {capture.kind === "text" ? "text" : "image"} and any Thread paragraphs. The capture itself, its details, Session, dates, and linked encounters stay.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={contentBusy}>Cancel</AlertDialogCancel>
        <AlertDialogAction disabled={contentBusy} onClick={() => onClearContent?.()}>Clear content</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent data-capture-shortcut-layer="edit-details" closeLabel="Close details" onCloseAutoFocus={event => {
      const target = returnFocus?.current;
      if (!target?.isConnected) return;
      event.preventDefault();
      target.focus();
    }}>
      <SheetHeader>
        <SheetTitle>Curation details</SheetTitle>
        <SheetDescription>Optional context, source, and notes for this capture. Only this capture is changed.</SheetDescription>
      </SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submitDetails}>
        <SheetBody className="grid content-start gap-6 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
          {sessionControl}
          {contentErrorAlert}

          {capture.kind === "text" && <section className="space-y-2" aria-labelledby="text-content-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <HelpLabel htmlFor="textContent" label="text" help={contentMerged ? MERGED_CONTENT_LOCKED_MESSAGE : hasContent ? "The saved passage itself. To remove it, use Clear content." : "This capture has no saved text. Enter a passage to refill it."}><span id="text-content-title">Text</span></HelpLabel>
              {contentMerged
                ? <Button type="button" variant="secondary" size="sm" disabled><Eraser strokeWidth={2.25} /> Clear content</Button>
                : hasContent && clearContentDialog}
            </div>
            {contentMerged && <p className="rounded-lg border border-ink/20 bg-card px-3 py-2 text-sm text-muted-foreground">{MERGED_CONTENT_LOCKED_MESSAGE}</p>}
            {!contentMerged && !hasContent && <p className="rounded-lg border border-dashed border-ink/30 bg-muted/30 px-3 py-2 text-sm text-muted-foreground">Content cleared. Enter replacement text below to refill this capture.</p>}
            <Textarea id="textContent" rows={6} placeholder={hasContent ? "The passage you saved" : "Add the passage for this capture"} {...form.register("textContent", { onChange: () => { if (form.formState.errors.textContent?.type === "manual") form.clearErrors("textContent"); } })} {...fieldA11y("textContent", form.formState.errors.textContent)} />
            <FieldError id="textContent" error={form.formState.errors.textContent} />
          </section>}

          {capture.kind === "image" && <section className="space-y-3 rounded-xl border-2 border-ink/15 bg-muted/20 p-3" aria-labelledby="capture-content-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p id="capture-content-title" className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground"><Images strokeWidth={2.25} /> Content</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {contentMerged
                    ? MERGED_CONTENT_LOCKED_MESSAGE
                    : hasContent
                      ? "Replace this image with a new one, or clear it to add another later. Replacing or clearing removes the old image and any Thread paragraphs."
                      : "Content cleared. Add a new image to refill this capture."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!contentMerged && <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={contentBusy}
                  data-testid="replace-capture-image-input"
                  onChange={event => {
                    const file = event.target.files?.[0] ?? null;
                    event.target.value = "";
                    if (file) onReplaceImage?.(file);
                  }}
                />}
                <Button type="button" variant="secondary" size="sm" disabled={contentMerged || contentBusy} onClick={() => imageInputRef.current?.click()}>
                  <ImagePlus strokeWidth={2.25} /> {hasContent || contentMerged ? "Replace image" : "Add image"}
                </Button>
                {contentMerged
                  ? <Button type="button" variant="secondary" size="sm" disabled><Eraser strokeWidth={2.25} /> Clear content</Button>
                  : hasContent && clearContentDialog}
              </div>
            </div>
          </section>}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <HelpLabel htmlFor="contextText" label="context" help="The sentence or dialogue around the term in this capture. Write what you saw or heard, in the original language, or extract it from the screenshot.">Context</HelpLabel>
                {capture.contextSource === "ocr" && (
                  <Badge variant="secondary" className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]" title="This Context was read from the screenshot by OCR. Edit it to make it yours.">
                    Auto-extracted
                  </Badge>
                )}
                {capture.contextSource === "subtitle" && (
                  <Badge variant="secondary" className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]" title="This Context is the subtitle cue burned into the frame.">
                    From subtitle
                  </Badge>
                )}
                {capture.contextSource === "subtitle_auto" && (
                  <Badge variant="destructive" className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]" title="This Context comes from YouTube's auto-generated captions. Check the wording against the linked timestamp; it can be wrong.">
                    Auto caption
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Reads the saved Context, not the unsaved draft in the editor. */}
                {!isYouTubeCapture(capture) && <LoopContextButton captureId={capture.id} text={capture.contextText ?? ""} label="saved context" />}
                {capture.kind === "image" && capture.imageUrl && capture.contextSource !== "subtitle" && capture.contextSource !== "subtitle_auto" && (
                  <Button type="button" variant="secondary" size="sm" onClick={onExtractFromScreenshot}>
                    <WandSparkles strokeWidth={2.25} /> Extract from screenshot
                  </Button>
                )}
              </div>
            </div>
            {capture.contextSource === "subtitle_auto" && (
              <p className="rounded-lg border-2 border-sticker-yellow bg-sticker-yellow/30 px-3 py-2 text-xs font-semibold text-sticker-ink">
                Auto-generated caption. Play the linked YouTube moment before trusting unusual words or punctuation.
              </p>
            )}
            <MarkdownTextarea id="contextText" placeholder="The sentence or surrounding dialogue" previewValue={contextDraft} {...form.register("contextText")} />
            {capture.kind === "image" && capture.ocrStatus === "suggested" && capture.ocrText && !contextDraft?.trim() && (
              <div className="rounded-xl border-2 border-dashed border-ink/40 bg-muted/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">
                    OCR suggestion{capture.ocrConfidence !== null ? ` · ${capture.ocrConfidence}% confidence` : ""}
                  </p>
                  <Button type="button" variant="secondary" size="sm" onClick={() => form.setValue("contextText", capture.ocrText ?? "", { shouldDirty: true, shouldValidate: true })}>
                    Use suggestion
                  </Button>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm italic text-muted-foreground">{capture.ocrText}</p>
              </div>
            )}
            {capture.kind !== "text" && capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && (
              <SubtitleContextHelp
                capture={capture}
                contextDraft={contextDraft}
                autoCaption={capture.contextSource === "subtitle_auto"}
                mergeDisabled={form.formState.isDirty}
                mergeDisabledReason="Save your unsaved context changes before merging."
                onAddCue={onAddSubtitleCue}
              />
            )}
          </div>

          {capture.kind === "image" && capture.pdfPageNumber != null && <section className="space-y-3 rounded-xl border-2 border-ink bg-sticker-cyan/10 p-3" aria-labelledby="pdf-page-text-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p id="pdf-page-text-title" className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground"><FileText strokeWidth={2.25} /> Page text</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {capture.pdfDocumentName || "PDF document"} · Page {capture.pdfPageNumber}{capture.pdfPageCount != null ? ` of ${capture.pdfPageCount}` : ""}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">This is the PDF’s own text layer. Select words directly on the page image, or copy a passage into Context above.</p>
              </div>
              {capture.pdfPageText && <Button type="button" variant="secondary" size="sm" onClick={() => { copyPdfPageText(); }}>
                {pdfTextCopied ? <><Check strokeWidth={2.25} /> Copied</> : <><Copy strokeWidth={2.25} /> Copy page text</>}
              </Button>}
            </div>
            {capture.pdfPageText?.trim()
              ? <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-ink/20 bg-card p-3 text-sm leading-relaxed">{capture.pdfPageText}</div>
              : <p className="rounded-lg border border-ink/20 bg-card p-3 text-sm text-muted-foreground">No embedded text on this page. Use “Extract from screenshot” above to read it with OCR.</p>}
          </section>}

          {frames.length > 1 && <section className="space-y-3 rounded-xl border-2 border-ink bg-sticker-cyan/10 p-3" aria-labelledby="merged-frames-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p id="merged-frames-title" className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground"><Images strokeWidth={2.25} /> {frameTitle}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {framesAreMoments
                    ? "Review each folded cue. Split restores every source moment as its own capture, and a still generated after the merge is discarded."
                    : "Choose a slide to inspect it. Split restores every source frame as its own capture."}
                </p>
                {capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && (
                  <p className="mt-2 inline-flex items-center rounded-lg border border-ink/20 bg-muted/40 px-2 py-1 font-mono text-[0.6875rem] tracking-[0.08em] text-muted-foreground">
                    {formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)}
                  </p>
                )}
              </div>
              {onSplitFrames && <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="secondary" size="sm" disabled={splitPending}><Split strokeWidth={2.25} /> Split {frameNoun}</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Split these {frameNoun} back into separate captures?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {framesAreMoments
                        ? `This capture returns to its pre-merge moment, Context, timestamps, notes, and status. All ${frames.length} moments become individual captures again with their pre-merge status, and linked terms return to the moment they came from. A still generated after the merge is discarded. Edits made after the merge to this capture's timing, Context, translation, and note will be lost.`
                        : `This capture returns to its pre-merge Context, timestamps, notes, and status. All ${frames.length} frames become individual captures again with their pre-merge status, and linked terms return to the frame they came from. Edits made after the merge to this capture's timing, Context, translation, and note will be lost.`}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction disabled={splitPending} onClick={onSplitFrames}>{splitPending ? "Splitting…" : `Split ${frameNoun}`}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
            </div>
            <div className="grid gap-2">
              {frames.map((frame, index) => {
                const selected = activeFrameId ? activeFrameId === frame.id : frame.isPrimary;
                const rowClassName = cn("flex w-full min-w-0 items-center gap-3 rounded-xl border-2 p-2 text-left", selected ? "border-ink bg-card" : "border-ink/15 bg-muted/25", frame.imageUrl && "transition-colors hover:border-ink/50");
                const row = <>
                  <span className="h-12 w-20 shrink-0 overflow-hidden rounded-lg border border-ink/30 bg-muted">
                    {frame.imageUrl
                      ? <img src={frame.imageUrl} alt="" width={frame.width ?? 1600} height={frame.height ?? 1000} loading="lazy" className="h-full w-full object-cover" />
                      : <span className="grid h-full place-items-center text-muted-foreground"><Images size={18} /></span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em]">{framesAreMoments ? "Moment" : "Frame"} {index + 1}</span>
                      {frame.isPrimary && <Badge variant="secondary" className="font-mono text-[0.6875rem] uppercase tracking-[0.08em]">Main</Badge>}
                    </span>
                    {frame.subtitleStartMs !== null && frame.subtitleEndMs !== null && <span className="mt-1 block font-mono text-[0.6875rem] tracking-[0.08em] text-muted-foreground">{formatSubtitleRange(frame.subtitleStartMs, frame.subtitleEndMs)}</span>}
                    {frame.contextText && <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">{frame.contextText}</span>}
                  </span>
                </>;
                // Moment rows have no still to inspect, so they stay readable
                // but do not pretend to be a selectable slide.
                return frame.imageUrl
                  ? <button key={frame.id} type="button" onClick={() => onSelectFrame?.(frame.id)} aria-pressed={selected} className={rowClassName}>{row}</button>
                  : <div key={frame.id} className={rowClassName}>{row}</div>;
              })}
            </div>
          </section>}

          <div className="space-y-2"><HelpLabel htmlFor="translation" label="translation" help="Your own translation of the context above. Keep it in your own words; nothing is filled in automatically.">Translation</HelpLabel><MarkdownTextarea id="translation" placeholder="Your translation, in your own words" previewValue={form.watch("translation")} {...form.register("translation")} /></div>

          {capture.captureSessionId && <p className="min-w-0 break-words rounded-xl border-2 border-ink bg-sticker-cyan/20 p-3 text-sm text-muted-foreground">These fields are capture-specific overrides. Blank fields inherit from <strong className="break-words">{capture.sessionName || "the Session"}</strong>.</p>}

          <div className="space-y-5 border-t-2 border-ink/10 pt-5">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Source &amp; moment</p>
            {capture.kind !== "text" && isYouTubeCapture(capture) && capture.subtitleStartMs !== null && capture.subtitleEndMs !== null && (
              <MomentTimingEditor
                capture={capture}
                form={form}
                merged={frames.length > 1 || (capture.frameCount ?? 0) > 1}
              />
            )}
            <div className="space-y-2"><HelpLabel htmlFor="sourceType" label="source type" help="What kind of source this is — film, series, article, book, conversation, and so on. Blank inherits the Session value.">Source type</HelpLabel><Input id="sourceType" placeholder={capture.sourceType || "Film, article, conversation…"} {...form.register("sourceType")} /></div>
            <div className="space-y-2"><HelpLabel htmlFor="sourceTitle" label="source title" help="The title of the source, for example the series or book name. Blank inherits the Session value.">Source title</HelpLabel><Input id="sourceTitle" placeholder={capture.sourceTitle ?? undefined} {...form.register("sourceTitle")} /></div>
            <div className="space-y-2"><HelpLabel htmlFor="sourceDetail" label="source detail" help="Episode, chapter, timestamp, or any detail locating the moment. Blank inherits the Session value.">Source detail</HelpLabel><Input id="sourceDetail" placeholder="Episode, timestamp, chapter…" {...form.register("sourceDetail")} /></div>
            <div className="space-y-2"><HelpLabel htmlFor="encounteredAt" label="encountered at" help="When you encountered this moment, if you know it. Blank inherits the Session value.">Encountered at</HelpLabel><Input id="encounteredAt" type="datetime-local" {...form.register("encounteredAt")} /></div>
            <div className="space-y-2"><HelpLabel htmlFor="sourceUrl" label="source URL" help="Optional link to the source. Blank inherits the Session value.">Source URL</HelpLabel><Input id="sourceUrl" type="url" placeholder="https://…" {...form.register("sourceUrl")} {...fieldA11y("sourceUrl", form.formState.errors.sourceUrl)} /><FieldError id="sourceUrl" error={form.formState.errors.sourceUrl} /></div>
          </div>

          <div className="space-y-2"><HelpLabel htmlFor="personalNote" label="personal note" help="Anything you want to remember about this whole screenshot, as opposed to one specific term.">Personal note</HelpLabel><MarkdownTextarea id="personalNote" previewValue={form.watch("personalNote")} {...form.register("personalNote")} /></div>
        </SheetBody>

        <SheetFooter>
          {errorMessage !== null && <Alert className="mb-3">{errorMessage}</Alert>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p aria-live="polite" className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">{pending || contentPending ? "Saving…" : form.formState.isDirty ? "Unsaved changes" : "No unsaved changes"}</p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <SheetClose asChild><Button type="button" variant="secondary">Close</Button></SheetClose>
              <Button type="submit" disabled={pending || contentPending}><Save strokeWidth={2.25} /> Save changes</Button>
            </div>
          </div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}

const TIMING_NUDGE_MS = 500;

function MomentTimingEditor({ capture, form, merged }: {
  capture: Capture;
  form: UseFormReturn<CaptureDetailsValues>;
  merged: boolean;
}) {
  const startValue = form.watch("subtitleStart");
  const endValue = form.watch("subtitleEnd");
  const startMs = parseSubtitleTimecode(startValue);
  const endMs = parseSubtitleTimecode(endValue);
  const cueLength = startMs !== null && endMs !== null && endMs > startMs ? (endMs - startMs) / 1_000 : null;
  const savedStart = formatSubtitleTimecode(capture.subtitleStartMs ?? 0);
  const savedEnd = formatSubtitleTimecode(capture.subtitleEndMs ?? 0);
  const [previewNonce, setPreviewNonce] = useState<number | null>(null);

  const draftMoment = useMemo(() => {
    if (startMs === null || endMs === null || endMs <= startMs) return null;
    return resolveYouTubeMoment({
      sourceUrl: capture.sourceUrl,
      subtitleStartMs: startMs,
      subtitleEndMs: endMs,
      playableInEmbed: capture.playableInEmbed,
    });
  }, [capture.playableInEmbed, capture.sourceUrl, endMs, startMs]);

  const setTiming = (field: "subtitleStart" | "subtitleEnd", milliseconds: number) => {
    form.setValue(field, formatSubtitleTimecode(milliseconds), { shouldDirty: true, shouldValidate: true });
  };
  const nudge = (field: "subtitleStart" | "subtitleEnd", deltaMs: number) => {
    const current = parseSubtitleTimecode(form.getValues(field));
    if (current === null) return;
    setTiming(field, Math.max(0, current + deltaMs));
  };
  const resetTiming = () => {
    setTiming("subtitleStart", capture.subtitleStartMs ?? 0);
    setTiming("subtitleEnd", capture.subtitleEndMs ?? 0);
  };
  const startPreview = () => setPreviewNonce(current => (current ?? 0) + 1);

  return <section className="space-y-3 rounded-xl border-2 border-dashed border-ink/35 bg-muted/30 p-3" aria-labelledby="moment-timing-title">
    <div>
      <p id="moment-timing-title" className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground"><Captions strokeWidth={2.25} /> Moment timing</p>
      <p className="mt-1 text-sm text-muted-foreground">{merged ? "Trim the whole merged card. Only this capture changes." : "Trim the cue this card plays. Only this capture changes."}</p>
      {merged && <p className="mt-2 rounded-lg border border-ink/20 bg-card px-3 py-2 text-sm text-muted-foreground">This card plays as one continuous window from its first cue to its last. Split it if you need to adjust individual cues.</p>}
    </div>

    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2">
        <HelpLabel htmlFor="subtitleStart" label={merged ? "window start" : "cue start"} help={merged ? "Where the whole merged card starts playing. Use HH:MM:SS or HH:MM:SS.mmm; the millisecond part is optional." : "The moment this card starts playing. Use HH:MM:SS or HH:MM:SS.mmm; the millisecond part is optional."}>Start</HelpLabel>
        <Input id="subtitleStart" autoComplete="off" inputMode="decimal" placeholder="00:02:45.120" className="font-mono tabular-nums" {...form.register("subtitleStart")} {...fieldA11y("subtitleStart", form.formState.errors.subtitleStart)} />
        <FieldError id="subtitleStart" error={form.formState.errors.subtitleStart} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="secondary" size="sm" aria-label="Move start 0.5 seconds earlier" onClick={() => nudge("subtitleStart", -TIMING_NUDGE_MS)} disabled={startMs === null || startMs <= 0}>−0.5s</Button>
          <Button type="button" variant="secondary" size="sm" aria-label="Move start 0.5 seconds later" onClick={() => nudge("subtitleStart", TIMING_NUDGE_MS)} disabled={startMs === null || endMs === null || startMs + TIMING_NUDGE_MS >= endMs}>+0.5s</Button>
        </div>
      </div>

      <div className="space-y-2">
        <HelpLabel htmlFor="subtitleEnd" label={merged ? "window end" : "cue end"} help={merged ? "Where the whole merged card stops. It must be after the start. The player adds a short tail so the last syllable is not cut off." : "The moment this card stops. It must be after the start. The player adds a short tail so the last syllable is not cut off."}>End</HelpLabel>
        <Input id="subtitleEnd" autoComplete="off" inputMode="decimal" placeholder="00:02:46.120" className="font-mono tabular-nums" {...form.register("subtitleEnd")} {...fieldA11y("subtitleEnd", form.formState.errors.subtitleEnd)} />
        <FieldError id="subtitleEnd" error={form.formState.errors.subtitleEnd} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="secondary" size="sm" aria-label="Move end 0.5 seconds earlier" onClick={() => nudge("subtitleEnd", -TIMING_NUDGE_MS)} disabled={startMs === null || endMs === null || endMs - TIMING_NUDGE_MS <= startMs}>−0.5s</Button>
          <Button type="button" variant="secondary" size="sm" aria-label="Move end 0.5 seconds later" onClick={() => nudge("subtitleEnd", TIMING_NUDGE_MS)} disabled={endMs === null}>+0.5s</Button>
        </div>
      </div>
    </div>

    {cueLength !== null && draftMoment && <div className="space-y-1">
      <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-muted-foreground">{cueLength.toFixed(1)}s {merged ? "window" : "cue"} · plays {formatSubtitleTimecode(draftMoment.startMs)}–{formatSubtitleTimecode(draftMoment.endMs)}</p>
      <p className="text-xs text-muted-foreground">Playback adds 0.2s before the cue and 0.5s after it, with a 1.5s minimum window.</p>
    </div>}

    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" size="sm" onClick={startPreview} disabled={!draftMoment}><Play strokeWidth={2.25} /> {previewNonce === null ? "Preview timing" : "Replay preview"}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={resetTiming} disabled={startValue === savedStart && endValue === savedEnd}>Reset</Button>
    </div>

    {previewNonce !== null && draftMoment && <div className="space-y-2">
      <YouTubeMomentPlayer
        key={previewNonce}
        moment={draftMoment}
        variant="stage"
        autoActivate
        posterUrl={youtubeThumbnailUrl(draftMoment, "maxresdefault")}
        posterFallbackUrl={youtubeThumbnailUrl(draftMoment, "mqdefault")}
        posterFit="cover"
        title={capture.sourceTitle}
      />
      <p className="text-xs text-muted-foreground">Preview follows the timing above. Save changes to keep it.</p>
    </div>}
  </section>;
}
