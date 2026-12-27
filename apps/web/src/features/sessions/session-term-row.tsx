import { ArrowUpRight, Image, Play, TextAlignStart } from "lucide-react";
import { Link } from "react-router";
import { ExpandableMarkdown } from "@/components/ui/expandable-markdown";
import { Sticker } from "@/components/ui/sticker";
import { MomentPlayButton } from "@/features/captures/moment-play-dialog";
import { MomentTimestampBadge, YouTubeMomentThumbnail } from "@/features/captures/moment-thumbnail";
import { formatMomentTimestamp, resolveYouTubeMoment } from "@/features/captures/youtube-moment";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { formatDate } from "@/lib/utils";
import type { SessionTermEntry } from "@/types/api";
import type { SessionTermSort } from "./session-api";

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

function capturePreview(entry: SessionTermEntry) {
  const label = previewText(entry);
  if (entry.capture.kind === "text") {
    return <div className="grid min-h-36 place-items-center bg-sticker-ivory p-4 text-sticker-ink">
      <div className="min-w-0">
        <Sticker tone="cyan"><TextAlignStart strokeWidth={2.25} /> Text</Sticker>
        <p className="mt-3 line-clamp-4 break-words text-sm font-bold leading-snug">{label || "Empty text capture"}</p>
      </div>
    </div>;
  }
  if (entry.capture.kind === "moment") {
    const moment = resolveYouTubeMoment(entry.capture);
    const timestamp = entry.capture.subtitleStartMs !== null && entry.capture.subtitleStartMs !== undefined
      ? formatMomentTimestamp(entry.capture.subtitleStartMs)
      : null;
    return <div className="relative flex min-h-36 flex-col justify-between overflow-hidden bg-sticker-ink p-4 text-left text-sticker-ivory">
      {moment && <YouTubeMomentThumbnail moment={moment} className="absolute inset-0 h-full w-full object-cover" />}
      <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-sticker-ink/80 via-sticker-ink/20 to-sticker-ink/25" />
      <div className="relative flex items-center justify-between gap-2">
        <Sticker tone="yellow"><Play fill="currentColor" /> Moment</Sticker>
        {timestamp && <MomentTimestampBadge timestamp={timestamp} />}
      </div>
      <p className="relative mt-4 line-clamp-3 break-words text-sm font-bold leading-snug">{label || "Listen to this timestamped moment"}</p>
    </div>;
  }
  return entry.capture.imageUrl
    ? <img src={entry.capture.imageUrl} alt={label || "Saved screenshot"} loading="lazy" draggable={false} className="aspect-[16/10] w-full object-cover" />
    : <div className="grid aspect-[16/10] place-items-center bg-muted text-muted-foreground"><Image size={32} /></div>;
}

export function SessionTermRow({ entry, sessionId, sort, query }: {
  entry: SessionTermEntry;
  sessionId: string;
  sort: SessionTermSort;
  query: string;
}) {
  const termSearch = new URLSearchParams({ from: "session-terms", sessionId });
  if (query) termSearch.set("q", query);
  if (sort !== "recent") termSearch.set("sort", sort);
  const captureHref = `/captures/${entry.capture.id}?from=session&sessionId=${encodeURIComponent(sessionId)}`;
  const surfaceForm = entry.surfaceForm?.trim() ?? "";
  const note = markdownToPlainText(entry.note ?? "").trim();
  const playableMoment = entry.capture.kind === "moment" ? resolveYouTubeMoment(entry.capture) : null;

  return <article className="grid gap-4 rounded-2xl border-2 border-ink bg-card p-4 shadow-hard sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(13rem,18rem)] md:gap-6">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="min-w-0 break-words text-xl font-black tracking-[-0.025em] sm:text-2xl">
          <Link to={`/terms/${entry.term.id}?${termSearch}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{entry.term.canonicalForm}</Link>
        </h2>
        <PronounceButton text={entry.term.canonicalForm} />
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
      <div className="mt-3 rounded-xl border-2 border-ink bg-sticker-purple/15 p-3">
        <ExpandableMarkdown
          value={entry.meaningInContext}
          label={<Sticker tone="purple">Meaning here</Sticker>}
          className="text-sm leading-relaxed text-foreground"
          collapsedClassName="max-h-28"
          fallback={<p className="text-sm text-muted-foreground">No contextual meaning recorded.</p>}
        />
        {note && <div className="mt-2 border-t-2 border-ink/20 pt-2">
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Encounter note</p>
          <p className="mt-1 line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{note}</p>
        </div>}
      </div>
      {playableMoment && <div className="mt-3"><MomentPlayButton capture={entry.capture} label="Hear it" /></div>}
    </div>

    <Link
      to={captureHref}
      aria-label={`Open capture from ${formatDate(entry.capture.encounteredAt ?? entry.capture.uploadedAt, { dateStyle: "medium" })}`}
      className="group block min-w-0 self-start overflow-hidden rounded-xl border-2 border-ink bg-card shadow-hard-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-hard focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
    >
      {capturePreview(entry)}
      <div className="border-t-2 border-ink p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Sticker tone={captureStatusTone(entry.capture.status)}>{captureStatusLabel[entry.capture.status]}</Sticker>
          <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{formatDate(entry.capture.encounteredAt ?? entry.capture.uploadedAt, { dateStyle: "medium" })}</span>
        </div>
        <p className="mt-2 flex min-w-0 items-center gap-1 text-sm font-bold leading-snug">
          <span className="min-w-0 break-words">{sourceLabel(entry)}</span>
          <ArrowUpRight aria-hidden className="shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </p>
      </div>
    </Link>
  </article>;
}
