import { Play } from "@phosphor-icons/react";
import { Sticker } from "@/components/ui/sticker";
import { markdownToPlainText } from "@/lib/markdown";
import { formatSubtitleRange, formatSubtitleTime } from "@/lib/utils";
import type { CaptureFrameStatus } from "@/types/api";
import { MomentPlayButton } from "./moment-play-dialog";
import type { YouTubeMomentSource } from "./youtube-moment";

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
};

/**
 * The image-less stand-in for a timestamp-only YouTube moment. Surfaces that
 * can link the tile to the capture page should leave `showPlay` off and keep
 * their own play trigger outside the link.
 */
export function MomentPreview({ capture, className = "", showPlay = false }: MomentPreviewProps) {
  const timestamp = momentTimestamp(capture);
  const caption = markdownToPlainText(capture.contextText ?? "").trim();
  const showFooter = showPlay || capture.frameStatus;

  return <div className={`flex min-h-0 flex-col justify-between gap-4 bg-sticker-ink p-5 text-sticker-ivory ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Sticker tone="yellow"><Play weight="fill" /> Moment</Sticker>
      {timestamp && <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-sticker-ivory/80">{timestamp}</span>}
    </div>
    <p className="max-w-prose text-base font-bold leading-snug">{caption || "A timestamped moment from YouTube."}</p>
    {showFooter && <div className="flex flex-wrap items-center gap-2">
      {showPlay && <MomentPlayButton capture={capture} label="Play moment" />}
      {capture.frameStatus && <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-sticker-ivory/70">{momentFrameStatusLabel(capture.frameStatus)}</span>}
    </div>}
  </div>;
}

export function momentFrameStatusLabel(status: CaptureFrameStatus) {
  if (status === "queued") return "Frame queued";
  if (status === "processing") return "Rendering frame";
  return "Frame failed";
}

function momentTimestamp(capture: YouTubeMomentSource): string | null {
  if (capture.subtitleStartMs !== null && capture.subtitleStartMs !== undefined) {
    return capture.subtitleEndMs !== null && capture.subtitleEndMs !== undefined
      ? formatSubtitleRange(capture.subtitleStartMs, capture.subtitleEndMs)
      : formatSubtitleTime(capture.subtitleStartMs);
  }
  return null;
}
