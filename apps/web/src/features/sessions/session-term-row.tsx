import { ArrowUpRight, Image, Maximize2, Play, TextAlignStart } from "lucide-react";
import { memo, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { DoubleTapLink } from "@/components/ui/double-tap-link";
import { ExpandableMarkdown } from "@/components/ui/expandable-markdown";
import { Sticker } from "@/components/ui/sticker";
import { selectEncounterFrameIndex } from "@/features/captures/encounter-frame";
import { ImageZoomViewer } from "@/features/captures/image-zoom-viewer";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentTimestampBadge, YouTubeMomentThumbnail } from "@/features/captures/moment-thumbnail";
import { formatMomentTimestamp, resolveYouTubeMoment } from "@/features/captures/youtube-moment";
import { ContextSentence } from "@/features/speech/context-sentence";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { cn, formatDate } from "@/lib/utils";
import type { CaptureFrame, SessionTermEntry } from "@/types/api";
import type { SessionTermSort } from "./session-api";
import { useNearViewport } from "./use-near-viewport";

type RowImageFrame = {
  id: string;
  imageUrl: string;
  isPrimary: boolean;
};

function resolveImageFrames(entry: SessionTermEntry, frames: readonly CaptureFrame[] | undefined): RowImageFrame[] {
  const loaded = (frames ?? [])
    .filter((frame): frame is CaptureFrame & { imageUrl: string } => typeof frame.imageUrl === "string" && frame.imageUrl.length > 0)
    .map(frame => ({ id: frame.id, imageUrl: frame.imageUrl, isPrimary: frame.isPrimary }));
  if (loaded.length > 0) return loaded;
  return entry.capture.imageUrl
    ? [{ id: "primary", imageUrl: entry.capture.imageUrl, isPrimary: true }]
    : [];
}

const textExcerpt = (value: string, limit = 220) => {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > limit ? `${singleLine.slice(0, limit).trimEnd()}…` : singleLine;
};

function previewText(entry: SessionTermEntry) {
  const paragraph = markdownToPlainText(entry.threadItem?.text ?? "").trim();
  if (paragraph) return textExcerpt(paragraph);
  const context = markdownToPlainText(entry.capture.contextText ?? "");
  if (entry.capture.kind === "text") return textExcerpt(markdownToPlainText(entry.capture.textContent ?? "") || context);
  return textExcerpt(context);
}

function sourceLabel(entry: SessionTermEntry) {
  const { capture } = entry;
  return capture.sourceTitle?.trim()
    || capture.sourceDetail?.trim()
    || (capture.kind === "moment" ? "YouTube moment" : capture.kind === "text" ? "Text capture" : "Screenshot");
}

function capturePreview(entry: SessionTermEntry, imageUrl: string | null, imageAlt: string, loadMedia: boolean) {
  const label = previewText(entry);
  if (entry.capture.kind === "text") {
    return <div className="grid min-h-36 place-items-center bg-sticker-ivory p-4 text-sticker-ink">
      <div className="min-w-0">
        <Sticker tone="cyan"><TextAlignStart strokeWidth={2.25} /> Text</Sticker>
        <p className="mt-3 line-clamp-4 break-words text-sm font-bold leading-snug">{label || "Content cleared"}</p>
      </div>
    </div>;
  }
  if (entry.capture.kind === "moment") {
    const moment = resolveYouTubeMoment(entry.capture);
    const timestamp = entry.capture.subtitleStartMs !== null && entry.capture.subtitleStartMs !== undefined
      ? formatMomentTimestamp(entry.capture.subtitleStartMs)
      : null;
    return <div className="relative flex min-h-36 flex-col justify-between overflow-hidden bg-sticker-ink p-4 text-left text-sticker-ivory">
      {loadMedia && moment && <YouTubeMomentThumbnail moment={moment} className="absolute inset-0 h-full w-full object-cover" />}
      <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-sticker-ink/80 via-sticker-ink/20 to-sticker-ink/25" />
      <div className="relative flex items-center justify-between gap-2">
        <Sticker tone="yellow"><Play fill="currentColor" /> Moment</Sticker>
        {timestamp && <MomentTimestampBadge timestamp={timestamp} />}
      </div>
      <p className="relative mt-4 line-clamp-3 break-words text-sm font-bold leading-snug">{label || "Listen to this timestamped moment"}</p>
    </div>;
  }
  if (!imageUrl) return <div className="grid aspect-[16/10] place-items-center bg-muted p-4 text-center text-muted-foreground"><div><Image size={32} className="mx-auto" /><p className="mt-2 text-xs font-bold text-foreground">Content cleared</p></div></div>;
  if (!loadMedia) return <div aria-hidden="true" className="aspect-[16/10] w-full bg-muted" />;
  return <img src={imageUrl} alt={imageAlt} loading="lazy" draggable={false} className="aspect-[16/10] w-full object-cover" />;
}

type SessionTermRowProps = {
  entry: SessionTermEntry;
  /** Frames for a merged image capture, from the Session terms page. */
  frames?: readonly CaptureFrame[] | undefined;
  sessionId: string;
  sort: SessionTermSort;
  query: string;
  highlighted?: boolean;
};

export const SessionTermRow = memo(function SessionTermRow({
  entry,
  frames,
  sessionId,
  sort,
  query,
  highlighted = false,
}: SessionTermRowProps) {
  const { ref: rowRef, near } = useNearViewport<HTMLElement>();
  const [zoomOpen, setZoomOpen] = useState(false);
  const termSearch = new URLSearchParams({ from: "session-terms", sessionId });
  if (query) termSearch.set("q", query);
  if (sort !== "recent") termSearch.set("sort", sort);
  const surfaceForm = entry.surfaceForm?.trim() ?? "";
  const note = markdownToPlainText(entry.note ?? "").trim();
  const playableMoment = entry.capture.kind === "moment" ? resolveYouTubeMoment(entry.capture) : null;
  const label = previewText(entry);
  const imageAlt = label || "Saved screenshot";
  const imageFrames = entry.capture.kind === "image" ? resolveImageFrames(entry, frames) : [];
  const frameIndex = selectEncounterFrameIndex(imageFrames, entry.frameId);
  const captureSearch = new URLSearchParams({ from: "session", sessionId });
  const linkFrameId = entry.frameId && ((frames?.length ?? 0) === 0 || frames?.some(frame => frame.id === entry.frameId))
    ? entry.frameId
    : null;
  if (linkFrameId) captureSearch.set("frame", linkFrameId);
  const captureHref = `/captures/${entry.capture.id}?${captureSearch}`;
  const hasMultipleFrames = imageFrames.length > 1;
  const previewFrame = imageFrames[frameIndex] ?? null;
  const previewAlt = hasMultipleFrames ? `${imageAlt} — frame ${frameIndex + 1} of ${imageFrames.length}` : imageAlt;
  const canZoom = entry.capture.kind === "image" && previewFrame !== null;
  const [viewerFrameIndex, setViewerFrameIndex] = useState(frameIndex);
  const openViewer = () => {
    setViewerFrameIndex(frameIndex);
    setZoomOpen(true);
  };
  const viewerFrame = imageFrames[viewerFrameIndex] ?? imageFrames[0] ?? null;
  const context = entry.threadItem?.text.trim() || entry.capture.contextText?.trim() || "";
  // Text captures already show their passage in the preview card; Context is
  // the missing text layer on image and moment captures.
  const showContext = entry.capture.kind !== "text" && Boolean(context);
  const plainContext = near ? "" : markdownToPlainText(context);
  const translation = entry.capture.translation?.trim() ?? "";
  const captureDate = formatDate(entry.capture.encounteredAt ?? entry.capture.uploadedAt, { dateStyle: "medium" });
  const captureLinkClass = "group block min-w-0 self-start overflow-hidden rounded-xl border-2 border-ink bg-card shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50";
  const captureLinkContent = <>
    {capturePreview(entry, previewFrame?.imageUrl ?? null, previewAlt, near)}
    <div className="border-t-2 border-ink p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Sticker tone={captureStatusTone(entry.capture.status)}>{captureStatusLabel[entry.capture.status]}</Sticker>
        <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{captureDate}</span>
      </div>
      <p className="mt-2 flex min-w-0 items-center gap-1 text-sm font-bold leading-snug">
        <span className="min-w-0 break-words">{sourceLabel(entry)}</span>
        <ArrowUpRight aria-hidden className="shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </p>
    </div>
  </>;

  return <article
    ref={rowRef}
    data-session-term-id={entry.id}
    data-highlighted={highlighted ? "true" : undefined}
    className={cn(
      "grid gap-4 rounded-2xl border-2 border-ink bg-card p-4 shadow-hard sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(13rem,18rem)] md:gap-6",
      highlighted && "bg-sticker-yellow/25 transition-colors motion-reduce:transition-none",
    )}
  >
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="min-w-0 break-words text-xl font-black tracking-[-0.025em] sm:text-2xl">
          <Link to={`/terms/${entry.term.id}?${termSearch}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{entry.term.canonicalForm}</Link>
        </h2>
        {near && <PronounceButton text={entry.term.canonicalForm} />}
        <RecognitionBadge value={entry.recognition} />
      </div>
      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
        {surfaceForm
          ? <>
            <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em]">Form shown</span>
            <span className="break-words font-semibold text-foreground">“{surfaceForm}”</span>
          </>
          : <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em]">Canonical form</span>}
        {entry.term.partOfSpeech && <>
          <span aria-hidden="true">·</span>
          <span>{entry.term.partOfSpeech}</span>
        </>}
      </p>
      {showContext && <div className="mt-3 border-l-2 border-ink pl-3">
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Context</p>
        <div className="mt-1 flex min-w-0 items-start gap-2">
          {near
            ? <ContextSentence text={context} className="min-w-0 flex-1 text-sm italic leading-relaxed text-muted-foreground" />
            : <p className="line-clamp-3 min-w-0 flex-1 break-words text-sm italic leading-relaxed text-muted-foreground">{plainContext}</p>}
        </div>
      </div>}
      <div className="mt-3 rounded-xl border-2 border-ink bg-sticker-purple/15 p-3">
        <ExpandableMarkdown
          value={entry.meaningInContext}
          label={<Sticker tone="purple">Meaning here</Sticker>}
          className="text-sm leading-relaxed text-foreground"
          collapsedClassName="max-h-28"
          fallback={<p className="text-sm text-muted-foreground">No contextual meaning recorded.</p>}
          renderMarkdown={near}
        />
        {translation && <div className="mt-3 border-t-2 border-ink/20 pt-3">
          <ExpandableMarkdown
            value={translation}
            label={<Sticker tone="ivory">Translation</Sticker>}
            className="text-sm leading-relaxed text-foreground"
            collapsedClassName="max-h-28"
            expandLabel="Show full translation"
            collapseLabel="Show less"
            renderMarkdown={near}
          />
        </div>}
        {note && <div className="mt-2 border-t-2 border-ink/20 pt-2">
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Encounter note</p>
          <p className="mt-1 line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{note}</p>
        </div>}
      </div>
      {playableMoment && <div className="mt-3"><MomentPlayButton capture={entry.capture} label="Hear it" /></div>}
    </div>

    {canZoom
      ? <div className="group relative min-w-0 self-start">
        <DoubleTapLink
          to={captureHref}
          aria-label={`Open capture from ${captureDate}`}
          onDoubleTap={openViewer}
          className={captureLinkClass}
        >
          {captureLinkContent}
        </DoubleTapLink>
        {hasMultipleFrames && <span
          aria-label={`Frame ${frameIndex + 1} of ${imageFrames.length}`}
          className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-full border-2 border-ink bg-card px-2 py-0.5 font-mono text-[0.6875rem] font-bold tabular-nums tracking-[0.08em] text-foreground shadow-hard-sm"
        >{frameIndex + 1} / {imageFrames.length}</span>}
        <Button
          type="button"
          variant="secondary"
          size="iconSm"
          aria-label="Enlarge image"
          title="Enlarge image — double-click or double-tap the preview"
          className="absolute right-2 top-2 z-10 shadow-hard-sm"
          onClick={openViewer}
        >
          <Maximize2 strokeWidth={2.25} />
        </Button>
        {zoomOpen && viewerFrame && <ImageZoomViewer
          src={viewerFrame.imageUrl}
          alt={hasMultipleFrames ? `${imageAlt} — frame ${viewerFrameIndex + 1} of ${imageFrames.length}` : imageAlt}
          onClose={() => setZoomOpen(false)}
          {...(hasMultipleFrames
            ? {
              onPrevious: () => setViewerFrameIndex(index => Math.max(0, index - 1)),
              onNext: () => setViewerFrameIndex(index => Math.min(imageFrames.length - 1, index + 1)),
              previousDisabled: viewerFrameIndex === 0,
              nextDisabled: viewerFrameIndex === imageFrames.length - 1,
              positionLabel: `Frame ${viewerFrameIndex + 1} / ${imageFrames.length}`,
            }
            : {})}
        />}
      </div>
      : <Link
        to={captureHref}
        aria-label={`Open capture from ${captureDate}`}
        className={captureLinkClass}
      >
        {captureLinkContent}
      </Link>}
  </article>;
});
