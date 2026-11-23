import { Play } from "@phosphor-icons/react";
import { Sticker } from "@/components/ui/sticker";
import { markdownToPlainText } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import type { CaptureFrameStatus } from "@/types/api";
import { MomentPlayButton } from "./moment-play-dialog";
import { MomentTimestampBadge, YouTubeMomentThumbnail } from "./moment-thumbnail";
import { formatMomentTimestamp, resolveYouTubeMoment, type YouTubeMomentSource } from "./youtube-moment";

type MomentPreviewProps = {
  capture: YouTubeMomentSource & {
    sourceTitle?: string | null | undefined;
    sourceDetail?: string | null | undefined;
    contextText?: string | null | undefined;
    frameStatus?: CaptureFrameStatus | null | undefined;
  };
  className?: string;
  /** Render a play trigger inside the tile. Skip it when the surface already has one. */
  showPlay?: boolean;
  /** The first feed slides load their cover immediately instead of waiting to scroll in. */
  thumbnailPriority?: boolean;
};

/**
 * The image-less stand-in for a timestamp-only YouTube moment. Surfaces that
 * can link the tile to the capture page should leave `showPlay` off and keep
 * their own play trigger outside the link.
 */
export function MomentPreview({ capture, className = "", showPlay = false, thumbnailPriority = false }: MomentPreviewProps) {
  const timestamp = momentTimestamp(capture);
  const caption = markdownToPlainText(capture.contextText ?? "").trim();
  const showFooter = showPlay || capture.frameStatus;
  const moment = resolveYouTubeMoment(capture);

  return <div className={cn("relative flex min-h-0 flex-col justify-between gap-4 overflow-hidden bg-sticker-ink p-5 text-sticker-ivory", className)}>
    {moment && <YouTubeMomentThumbnail moment={moment} quality="maxresdefault" loading={thumbnailPriority ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />}
    <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-sticker-ink/90 via-sticker-ink/35 to-sticker-ink/15" />
    <div className="relative flex flex-wrap items-center justify-between gap-2">
      <Sticker tone="yellow"><Play weight="fill" /> Moment</Sticker>
      {timestamp && <MomentTimestampBadge timestamp={timestamp} />}
    </div>
    <div className="relative flex flex-col gap-4">
      <p className="max-w-prose text-base font-bold leading-snug">{caption || "A timestamped moment from YouTube."}</p>
      {showFooter && <div className="flex flex-wrap items-center gap-2">
        {showPlay && <MomentPlayButton capture={capture} label="Play moment" />}
        {capture.frameStatus && <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-sticker-ivory/70">{momentFrameStatusLabel(capture.frameStatus)}</span>}
      </div>}
    </div>
  </div>;
}

export function momentFrameStatusLabel(status: CaptureFrameStatus) {
  if (status === "queued") return "Frame queued";
  if (status === "processing") return "Rendering frame";
  return "Frame failed";
}

function momentTimestamp(capture: YouTubeMomentSource): string | null {
  return capture.subtitleStartMs !== null && capture.subtitleStartMs !== undefined
    ? formatMomentTimestamp(capture.subtitleStartMs)
    : null;
}
