const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

export type YouTubeUrlErrorCode =
  | "YOUTUBE_URL_INVALID"
  | "YOUTUBE_PLAYLIST_UNSUPPORTED"
  | "YOUTUBE_LIVE_URL_UNSUPPORTED";

export class YouTubeUrlError extends Error {
  constructor(readonly code: YouTubeUrlErrorCode, message: string) {
    super(message);
    this.name = "YouTubeUrlError";
  }
}

export type ParsedYouTubeUrl = {
  videoId: string;
  /** The only URL that is ever handed to yt-dlp. */
  canonicalUrl: string;
};

/** A lenient host check for display metadata that already points at YouTube. */
export function isYouTubeUrl(input: string | null | undefined): boolean {
  if (!input) return false;
  try {
    const host = new URL(input).hostname.toLocaleLowerCase("en-US").replace(/\.$/, "");
    return YOUTUBE_HOSTS.has(host);
  } catch {
    return false;
  }
}

/**
 * Accepts the URL shapes that copy/share produce and always returns the same
 * canonical watch URL. Raw user input is never passed to yt-dlp: the worker
 * only ever sees the canonical URL built from the validated 11-character id.
 */
export function parseYouTubeUrl(input: string): ParsedYouTubeUrl {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 2_000) {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "Paste a YouTube video URL.");
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "That is not a valid YouTube URL.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "YouTube URLs must use http or https.");
  }
  if (url.username || url.password || url.port) {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "That is not a valid YouTube URL.");
  }

  const host = url.hostname.toLocaleLowerCase("en-US").replace(/\.$/, "");
  if (!YOUTUBE_HOSTS.has(host)) {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "Only youtube.com and youtu.be links are accepted.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/playlist" || url.pathname.startsWith("/playlist")) {
    throw new YouTubeUrlError(
      "YOUTUBE_PLAYLIST_UNSUPPORTED",
      "Playlists are not supported. Paste a single video URL.",
    );
  }
  if (url.searchParams.has("list")) {
    throw new YouTubeUrlError(
      "YOUTUBE_PLAYLIST_UNSUPPORTED",
      "Playlists are not supported. Remove the list parameter and paste the video URL.",
    );
  }

  let videoId: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    const match = /^\/([^/]+)$/.exec(path);
    videoId = match?.[1] ?? null;
  } else if (path === "/watch") {
    videoId = url.searchParams.get("v");
  } else {
    const match = /^\/(shorts|embed|v)\/([^/]+)$/.exec(path);
    if (match) videoId = match[2] ?? null;
    else if (/^\/live(?:\/|$)/.test(path)) {
      throw new YouTubeUrlError(
        "YOUTUBE_LIVE_URL_UNSUPPORTED",
        "Live videos are not supported. Wait until the stream has ended and use the normal video URL.",
      );
    }
  }

  if (!videoId || !YOUTUBE_ID_PATTERN.test(videoId)) {
    throw new YouTubeUrlError("YOUTUBE_URL_INVALID", "That URL does not contain a YouTube video id.");
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function isYouTubeVideoId(value: string): boolean {
  return YOUTUBE_ID_PATTERN.test(value);
}
