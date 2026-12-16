import { ArrowRight, Pin, Layers } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { YouTubeMomentThumbnail } from "@/features/captures/moment-thumbnail";
import { SEMANTIC_TONES, sessionToneForIndex, TONE_BG } from "@/lib/tones";
import { estimateReadingMinutes } from "@/lib/reading-time";
import { formatBylineDate, formatDate } from "@/lib/utils";
import type { CaptureSession } from "@/types/api";
import { SessionEditDialog } from "./session-edit-dialog";
import { sessionSourceParts, sessionYouTubeVideoId } from "./session-display";

export function SessionCard({ session, index, onTogglePin, pinPending = false, lead: leadProp }: {
  session: CaptureSession;
  index: number;
  onTogglePin: (session: CaptureSession) => void;
  pinPending?: boolean;
  /** Override the default first-card treatment, e.g. off in search results. */
  lead?: boolean;
}) {
  const tone = sessionToneForIndex(index);
  const stickerTone = SEMANTIC_TONES[(index + 1) % SEMANTIC_TONES.length]!;
  const source = sessionSourceParts(session);
  const heading = source.heading || `Untitled · ${formatDate(session.createdAt, { dateStyle: "medium" })}`;
  const meta = [source.sourceType, source.detail].filter(Boolean).join(" · ") || (source.synopsis ? "" : "No source details");
  const pinned = Boolean(session.pinnedAt);
  const videoId = sessionYouTubeVideoId(session);
  const lead = leadProp ?? index === 0;
  const bylineDate = session.encounteredAt || session.createdAt;
  const bylineDateLabel = formatBylineDate(bylineDate);
  const readingMinutes = estimateReadingMinutes([source.synopsis, meta].filter(Boolean).join(". "));
  const byline = `By The Sessions Desk · ${bylineDateLabel}${readingMinutes > 0 ? ` · ${readingMinutes} min read` : ""}`;
  const caption = source.sourceTitle || source.detail || "YouTube still";
  return <article data-tone={tone} data-cover={videoId ? "youtube" : undefined} data-lead={lead ? "true" : undefined} className={`session-card group relative isolate flex min-h-64 min-w-0 flex-col justify-between rounded-2xl border-2 border-ink p-6 text-sticker-ink shadow-hard transition-transform hover:-translate-y-1 ${TONE_BG[tone]}`}>
    {videoId && <div aria-hidden data-session-cover className="session-cover pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]">
      <YouTubeMomentThumbnail moment={{ videoId }} className="session-cover-image h-full w-full object-cover" />
    </div>}
    {videoId && lead && <figure className="broadsheet-lead-figure">
      <Link to={`/sessions/${session.id}`} tabIndex={-1} aria-hidden="true">
        <YouTubeMomentThumbnail moment={{ videoId }} quality="maxresdefault" loading="eager" fetchPriority="high" className="broadsheet-lead-image" />
      </Link>
      <figcaption>
        <span className="line-clamp-2">{caption}</span>
        <span className="broadsheet-credit">Credit: YouTube</span>
      </figcaption>
    </figure>}
    <Sticker tone={stickerTone} className="session-capture-sticker absolute -top-3.5 right-5 z-20">{session.captureCount ?? 0} captures</Sticker>
    <div data-session-body className="relative z-10 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="session-index">{String(index + 1).padStart(2, "0")}</span>
          <span className="broadsheet-kicker broadsheet-lead-kicker" lang="id" title="Lead story">Laporan Utama</span>
          <span className="broadsheet-kicker session-kicker-default">{lead ? "Latest session" : source.sourceType || "Session"}</span>
          <IconSticker tone="ivory" size="sm" className="session-icon">{pinned ? <Pin size={20} fill="currentColor" /> : <Layers size={20} strokeWidth={2.25} />}</IconSticker>
        </div>
        <div className="session-card-tools flex items-center gap-2">
          <span className="session-capture-count">{session.captureCount ?? 0} captures</span>
          <Button
            type="button"
            variant="ivory"
            size="iconSm"
            className="shrink-0"
            aria-label={pinned ? `Unpin ${heading}` : `Pin ${heading}`}
            aria-pressed={pinned}
            aria-busy={pinPending || undefined}
            disabled={pinPending}
            onClick={() => onTogglePin(session)}
          >
            <Pin fill={pinned ? "currentColor" : "none"} />
          </Button>
          <SessionEditDialog session={session} />
        </div>
      </div>
      {videoId && !lead && <Link to={`/sessions/${session.id}`} tabIndex={-1} aria-hidden="true" className="broadsheet-thumb">
        <YouTubeMomentThumbnail moment={{ videoId }} loading="lazy" className="broadsheet-thumb-image" />
      </Link>}
      <Link to={`/sessions/${session.id}`} className={lead ? "mt-5 block" : "mt-10 block"}>
        <h2 title={heading} className="line-clamp-2 break-words text-3xl font-black leading-none tracking-[-0.04em] [overflow-wrap:anywhere]">{heading}</h2>
        <p className="mt-3 break-words font-mono text-xs uppercase tracking-wider opacity-80 [overflow-wrap:anywhere]">
          {meta && <span className="line-clamp-2">{meta}</span>}
          {source.synopsis && <span data-session-dek className="mt-1.5 line-clamp-2 font-sans text-sm normal-case leading-snug tracking-normal">{source.synopsis}</span>}
        </p>
      </Link>
      <p className="broadsheet-byline">{byline}</p>
    </div>
    <div className="relative z-10 mt-8 flex items-end justify-between gap-3 border-t-2 border-current pt-4">
      <span className="session-stats min-w-0 text-sm font-bold leading-relaxed">
        <span className="session-stat">{session.inboxCount ?? 0} inbox</span>{" "}
        <span className="session-stat">{session.inProgressCount ?? 0} in progress</span>{" "}
        <span className="session-stat">{session.curatedCount ?? 0} curated</span>{" "}
        <span className="session-stat">{session.archivedCount ?? 0} archived</span>
      </span>
      <Link to={`/sessions/${session.id}`} aria-label={`Open ${heading}`} className="broadsheet-continue">
        {lead ? "Continue reading" : "Continued on A2"} <ArrowRight size={14} strokeWidth={2.25} className="shrink-0" />
      </Link>
      <Link to={`/sessions/${session.id}`} aria-label={`Open ${heading}`} className="broadsheet-arrow"><ArrowRight size={24} strokeWidth={2.25} className="shrink-0 transition-transform group-hover:translate-x-1" /></Link>
    </div>
  </article>;
}
