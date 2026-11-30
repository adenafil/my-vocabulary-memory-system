import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { youtubeThumbnailUrl, type YouTubeMoment, type YouTubeThumbnailQuality } from "./youtube-moment";

type YouTubeMomentThumbnailProps = {
  moment: Pick<YouTubeMoment, "videoId">;
  /** Large surfaces ask for the HD still; cards keep the 320×180 one. */
  quality?: YouTubeThumbnailQuality | undefined;
  loading?: "eager" | "lazy" | undefined;
  /** The lead story and article heroes should outrank the cards below them. */
  fetchPriority?: "high" | "low" | "auto" | undefined;
  className?: string | undefined;
};

/**
 * The video's own cover, hotlinked from YouTube. It is only a visual stand-in
 * until a still frame is generated, so the app stores no extra media for it.
 * A failed HD thumbnail falls back to the medium one, and then to nothing at
 * all, letting the surrounding ink panel show through.
 */
export function YouTubeMomentThumbnail({ moment, quality = "mqdefault", loading = "lazy", fetchPriority, className }: YouTubeMomentThumbnailProps) {
  const sources = useMemo(() => quality === "maxresdefault"
    ? [youtubeThumbnailUrl(moment, "maxresdefault"), youtubeThumbnailUrl(moment, "mqdefault")]
    : [youtubeThumbnailUrl(moment, "mqdefault")], [moment.videoId, quality]);
  const [failedCount, setFailedCount] = useState(0);

  useEffect(() => {
    setFailedCount(0);
  }, [moment.videoId, quality]);

  const src = sources[failedCount];
  if (!src) return null;

  return <img
    src={src}
    alt=""
    aria-hidden="true"
    loading={loading}
    fetchPriority={fetchPriority}
    draggable={false}
    onError={() => setFailedCount(count => count + 1)}
    className={className}
  />;
}

/**
 * The rounded duration chip YouTube draws over a thumbnail. It names the start
 * of the cue, not the full cue range, so a Moment cover reads like a video card.
 */
export function MomentTimestampBadge({ timestamp, className }: { timestamp: string; className?: string }) {
  return <span className={cn(
    "inline-flex items-center rounded-full border border-sticker-ivory/30 bg-sticker-ink/80 px-2 py-0.5 font-mono text-[0.6875rem] font-bold tabular-nums tracking-[0.08em] text-sticker-ivory shadow-hard-sm",
    className,
  )}>{timestamp}</span>;
}
