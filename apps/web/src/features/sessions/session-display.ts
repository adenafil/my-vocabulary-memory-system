import { parseYouTubeVideoId } from "@/features/captures/youtube-moment";
import type { CaptureSession } from "@/types/api";

/**
 * Source details are usually short labels ("S01E02", "Chapter 4"). A pasted
 * synopsis is prose, so it leaves the mono metadata line and renders as a
 * body-text teaser instead.
 */
export const SESSION_SYNOPSIS_MIN_LENGTH = 90;

type SessionSource = Pick<CaptureSession, "name" | "sourceType" | "sourceTitle" | "sourceDetail">;

function normalize(value: string | null | undefined) {
  return value?.trim().replace(/\s+/g, " ") ?? "";
}

export function sessionSourceParts(session: SessionSource) {
  const heading = normalize(session.name) || normalize(session.sourceTitle);
  const sourceTitle = normalize(session.sourceTitle);
  const detail = normalize(session.sourceDetail);
  const isSynopsis = detail.length >= SESSION_SYNOPSIS_MIN_LENGTH;

  return {
    heading,
    sourceType: normalize(session.sourceType) || null,
    // The heading already carries the source title when the session has no name.
    sourceTitle: sourceTitle && sourceTitle.toLowerCase() !== heading.toLowerCase() ? sourceTitle : null,
    detail: isSynopsis ? null : detail || null,
    synopsis: isSynopsis ? detail : null,
  };
}

/**
 * The YouTube video whose still marks a Session card. Sessions created by the
 * video importer carry the source link; a manually created Session can add one
 * too. Any other source, or a missing link, gets no cover.
 */
export function sessionYouTubeVideoId(session: Pick<CaptureSession, "sourceUrl">): string | null {
  return parseYouTubeVideoId(session.sourceUrl);
}
