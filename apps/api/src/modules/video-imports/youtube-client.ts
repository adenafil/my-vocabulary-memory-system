import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NewVideoCue, VideoImportRecord } from "./video-import.repository";
import {
  cleanYouTubeCaptions,
  collectEnglishCaptionTracks,
  orderEnglishCaptionTracks,
  type RawYouTubeCaptionMap,
  type YouTubeCaptionOrigin,
  type YouTubeCaptionTrack,
} from "./youtube-captions";
import { isYouTubeVideoId, parseYouTubeUrl } from "./youtube-url";

const VIDEO_EXTENSIONS = new Set([".mkv", ".mp4", ".m4v", ".mov", ".avi", ".webm"]);

export type YouTubeErrorCode =
  | "YOUTUBE_NOT_CONFIGURED"
  | "YOUTUBE_URL_INVALID"
  | "YOUTUBE_PLAYLIST_UNSUPPORTED"
  | "YOUTUBE_LIVE_URL_UNSUPPORTED"
  | "YOUTUBE_LIVE_UNSUPPORTED"
  | "YOUTUBE_UNAVAILABLE"
  | "YOUTUBE_AUTH_REQUIRED"
  | "YOUTUBE_TOO_LONG"
  | "YOUTUBE_DURATION_UNKNOWN"
  | "YOUTUBE_SUBTITLES_UNAVAILABLE"
  | "YOUTUBE_RATE_LIMITED"
  | "YOUTUBE_CAPTION_TRACK_NOT_FOUND"
  | "YOUTUBE_JS_CHALLENGE_FAILED"
  | "YOUTUBE_FORMAT_UNAVAILABLE"
  | "YOUTUBE_DOWNLOAD_TOO_LARGE"
  | "YOUTUBE_DOWNLOAD_FAILED"
  | "YOUTUBE_PROBE_FAILED"
  | "YOUTUBE_TIMEOUT"
  | "YOUTUBE_CANCELED";

export class YouTubeError extends Error {
  constructor(readonly code: YouTubeErrorCode, message: string) {
    super(message);
    this.name = "YouTubeError";
  }
}

export type YouTubeVideoMetadata = {
  videoId: string;
  url: string;
  title: string;
  channel: string | null;
  durationMs: number;
  publishedAt: string | null;
  isLive: boolean;
  /** False when the channel owner disallows embedding this video. */
  playableInEmbed: boolean;
};

export type YouTubeLookup = {
  video: YouTubeVideoMetadata;
  tracks: YouTubeCaptionTrack[];
  /** Highest quality this server will download, in yt-dlp `res` (short side) pixels. */
  maxHeight: number;
};

export type YouTubePreviewCue = {
  position: number;
  startMs: number;
  endMs: number;
  text: string;
};

export type YouTubeInspection = YouTubeLookup & {
  selectedTrack: YouTubeCaptionTrack;
  cueCount: number;
  sampleCues: YouTubePreviewCue[];
  soundCueCount: number;
  duplicateCueCount: number;
};

export type YouTubePreparedSource = {
  path: string;
  filename: string;
  sizeBytes: number;
  cues: NewVideoCue[];
  subtitleLanguage: string;
  subtitleOrigin: YouTubeCaptionOrigin;
  subtitleTranslated: boolean;
};

export type YouTubeFrameDownload = {
  path: string;
  filename: string;
  sizeBytes: number;
  /** Source-video time that corresponds to 00:00 in the downloaded file. */
  offsetMs: number;
  /** Removes the temporary work folder that owns `path`. */
  cleanup: () => Promise<void>;
};

export type YouTubeFrameDownloadInput = {
  videoId: string;
  /** Download only a section around this range. Omit for the full video. */
  startMs?: number | undefined;
  endMs?: number | undefined;
  /** yt-dlp `res` cap for this download; null/omitted uses the server cap. */
  maxHeight?: number | null | undefined;
  signal?: AbortSignal | undefined;
};

export interface YouTubeSource {
  inspect(url: string, preferred?: { language?: string | null; origin?: YouTubeCaptionOrigin | null }): Promise<YouTubeInspection>;
  lookup(url: string): Promise<YouTubeLookup>;
  prepare(
    record: VideoImportRecord,
    options?: { signal?: AbortSignal; includeVideo?: boolean },
  ): Promise<YouTubePreparedSource>;
  resolveVideo(record: VideoImportRecord): Promise<{ path: string; filename: string; sizeBytes: number }>;
  /** Re-downloads a video (or a section of it) to generate frames on demand. */
  downloadVideo(input: YouTubeFrameDownloadInput): Promise<YouTubeFrameDownload>;
  delete(importId: string): Promise<void>;
}

export type YouTubeCommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  aborted?: boolean;
};

export type YouTubeCommandInput = {
  command: string;
  args: string[];
  env: Record<string, string | undefined>;
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type YouTubeCommandRunner = (input: YouTubeCommandInput) => Promise<YouTubeCommandResult>;

export type YouTubeFailureLog = {
  code: YouTubeErrorCode;
  action: string;
  detail: string;
};

export type YouTubeClientOptions = {
  ytdlpPath: string;
  cookiesPath?: string | null;
  workDir: string;
  tempDir?: string | null;
  denoDir?: string | null;
  cacheDir?: string | null;
  maxHeight: number;
  maxDurationMs: number;
  maxBytes: number;
  jsRuntime?: string | null;
  run?: YouTubeCommandRunner;
  /** Receives a sanitized yt-dlp failure summary for server logs. */
  log?: (entry: YouTubeFailureLog) => void;
};

type RawMetadata = {
  id?: string;
  title?: string;
  channel?: string;
  uploader?: string;
  upload_date?: string;
  duration?: number;
  is_live?: boolean;
  live_status?: string;
  playable_in_embed?: boolean;
  subtitles?: RawYouTubeCaptionMap;
  automatic_captions?: RawYouTubeCaptionMap;
};

type CommandContext = {
  root: string;
  home: string;
  cookiePath: string | null;
  cacheDir: string;
  keepRoot: boolean;
};

export class YouTubeClient implements YouTubeSource {
  private readonly run: YouTubeCommandRunner;
  private readonly logFailure: (entry: YouTubeFailureLog) => void;

  constructor(private readonly options: YouTubeClientOptions) {
    this.run = options.run ?? runProcess;
    this.logFailure = options.log ?? ((entry) => {
      console.warn(JSON.stringify({ level: "warn", source: "yt-dlp", ...entry }));
    });
  }

  async lookup(url: string): Promise<YouTubeLookup> {
    const parsed = parseYouTubeUrl(url);
    const context = await this.createContext();
    try {
      const result = await this.execute(
        this.metadataArgs(parsed.canonicalUrl, context),
        context,
        90_000,
      );
      if (result.exitCode !== 0) throw this.failure(result, "read the video");
      const metadata = parseMetadata(result.stdout, parsed.videoId);
      const video = this.toMetadata(parsed.videoId, parsed.canonicalUrl, metadata);
      return {
        video,
        tracks: collectEnglishCaptionTracks(metadata.subtitles, metadata.automatic_captions),
        maxHeight: this.options.maxHeight,
      };
    } finally {
      await this.dispose(context);
    }
  }

  async inspect(
    url: string,
    preferred?: { language?: string | null; origin?: YouTubeCaptionOrigin | null },
  ): Promise<YouTubeInspection> {
    const lookup = await this.lookup(url);
    const candidates = orderEnglishCaptionTracks(lookup.tracks, preferred);
    if (candidates.length === 0) {
      const requested = preferred?.origin === "auto"
        ? "original English auto-generated captions"
        : "English captions";
      throw new YouTubeError(
        "YOUTUBE_SUBTITLES_UNAVAILABLE",
        `This video has no ${requested}.`,
      );
    }

    const failed = new Set<YouTubeCaptionTrack>();
    let firstError: unknown = null;
    for (const track of candidates) {
      const context = await this.createContext();
      try {
        const srt = await this.downloadSubtitle(context, lookup.video.videoId, track);
        const cleaned = cleanYouTubeCaptions(srt, track.origin);
        if (cleaned.cues.length === 0) {
          throw new YouTubeError(
            "YOUTUBE_SUBTITLES_UNAVAILABLE",
            "The English caption track has no usable cues after cleanup.",
          );
        }
        return {
          ...lookup,
          // Tracks that already failed in this run are hidden so the UI cannot
          // offer a track that would fail again.
          tracks: lookup.tracks.filter((candidate) => !failed.has(candidate)),
          selectedTrack: track,
          cueCount: cleaned.cues.length,
          sampleCues: cleaned.cues.slice(0, 5).map((cue) => ({
            position: cue.position,
            startMs: cue.startMs,
            endMs: cue.endMs,
            text: cue.text,
          })),
          soundCueCount: cleaned.soundCueCount,
          duplicateCueCount: cleaned.duplicateCueCount,
        };
      } catch (error) {
        if (!isRetryableCaptionError(error)) throw error;
        failed.add(track);
        firstError ??= error;
      } finally {
        await this.dispose(context);
      }
    }
    throw firstError ?? new YouTubeError(
      "YOUTUBE_SUBTITLES_UNAVAILABLE",
      "The English captions could not be downloaded.",
    );
  }

  /**
   * Subtitles are fetched before the video, so a video without usable English
   * captions fails without spending bandwidth on a download.
   */
  async prepare(
    record: VideoImportRecord,
    options?: { signal?: AbortSignal; includeVideo?: boolean },
  ): Promise<YouTubePreparedSource> {
    if (!record.sourceVideoId || !isYouTubeVideoId(record.sourceVideoId)) {
      throw new YouTubeError("YOUTUBE_URL_INVALID", "The import does not have a valid YouTube video id.");
    }
    const signal = options?.signal;
    throwIfCanceled(signal);
    const origin = record.subtitleOrigin ?? "manual";
    const language = record.subtitleLanguage ?? "en";
    const context = await this.createContext(this.importDirectory(record.id), true);
    try {
      const captionPath = join(context.root, "caption.srt");
      const preferredTrack: YouTubeCaptionTrack = { language, name: null, origin, formats: [] };
      const existing = await this.readExisting(captionPath);
      const downloaded = existing
        ? { srt: existing, track: preferredTrack }
        : await this.downloadSubtitleWithFallback(
            context,
            record.sourceVideoId,
            preferredTrack,
            captionPath,
            signal,
          );
      throwIfCanceled(signal);
      const cleaned = cleanYouTubeCaptions(downloaded.srt, downloaded.track.origin);
      if (cleaned.cues.length === 0) {
        throw new YouTubeError(
          "YOUTUBE_SUBTITLES_UNAVAILABLE",
          "The selected caption track has no usable cues after cleanup.",
        );
      }

      const cues = cleaned.cues.map((cue) => ({
        id: crypto.randomUUID(),
        position: cue.position,
        startMs: cue.startMs,
        endMs: cue.endMs,
        text: cue.text,
      }));

      // Timestamp-only imports stop here: no video download, no ffmpeg, no
      // storage. The caller turns each cue into a `moment` capture instead.
      if (options?.includeVideo === false) {
        return {
          path: "",
          filename: "",
          sizeBytes: 0,
          cues,
          subtitleLanguage: downloaded.track.language,
          subtitleOrigin: downloaded.track.origin,
          subtitleTranslated: false,
        };
      }

      const video = await this.ensureVideo(context, record.sourceVideoId, signal, undefined, record.videoHeight);
      return {
        ...video,
        cues,
        subtitleLanguage: downloaded.track.language,
        subtitleOrigin: downloaded.track.origin,
        subtitleTranslated: false,
      };
    } finally {
      await this.dispose(context);
    }
  }

  async resolveVideo(record: VideoImportRecord): Promise<{ path: string; filename: string; sizeBytes: number }> {
    if (!record.sourceVideoId || !isYouTubeVideoId(record.sourceVideoId)) {
      throw new YouTubeError("YOUTUBE_URL_INVALID", "The import does not have a valid YouTube video id.");
    }
    const context = await this.createContext(this.importDirectory(record.id), true);
    try {
      return await this.ensureVideo(context, record.sourceVideoId, undefined, undefined, record.videoHeight);
    } finally {
      await this.dispose(context);
    }
  }

  async delete(importId: string): Promise<void> {
    await rm(this.importDirectory(importId), { recursive: true, force: true });
  }

  async downloadVideo(input: YouTubeFrameDownloadInput): Promise<YouTubeFrameDownload> {
    if (!isYouTubeVideoId(input.videoId)) {
      throw new YouTubeError("YOUTUBE_URL_INVALID", "The capture does not have a valid YouTube video id.");
    }
    const hasRange = input.startMs !== undefined
      && input.endMs !== undefined
      && input.endMs > input.startMs;
    const rangeStartMs = hasRange ? Math.max(0, input.startMs!) : 0;
    const context = await this.createContext();
    try {
      const video = await this.ensureVideo(
        context,
        input.videoId,
        input.signal,
        hasRange ? { startMs: rangeStartMs, endMs: input.endMs! } : undefined,
        input.maxHeight,
      );
      return {
        ...video,
        offsetMs: rangeStartMs,
        cleanup: () => this.dispose(context),
      };
    } catch (error) {
      await this.dispose(context).catch(() => {});
      throw error;
    }
  }

  private async ensureVideo(
    context: CommandContext,
    videoId: string,
    signal?: AbortSignal,
    range?: { startMs: number; endMs: number },
    maxHeight?: number | null,
  ): Promise<{ path: string; filename: string; sizeBytes: number }> {
    throwIfCanceled(signal);
    const existing = range ? null : await findVideo(context.root);
    if (existing) return existing;

    for (const entry of await readdir(context.root).catch(() => [] as string[])) {
      if (entry.endsWith(".part") || entry.endsWith(".ytdl")) {
        await rm(join(context.root, entry), { force: true });
      }
    }

    const result = await this.execute(
      this.videoArgs(videoId, context, range, maxHeight),
      context,
      range ? 15 * 60_000 : fullDownloadTimeoutMs(this.options.maxBytes),
      signal,
    );
    throwIfCanceled(signal);
    if (result.exitCode !== 0) throw this.failure(result, "download the video");

    const downloaded = await findVideo(context.root);
    if (!downloaded) {
      throw new YouTubeError("YOUTUBE_DOWNLOAD_FAILED", "The video download finished without a video file.");
    }
    if (downloaded.sizeBytes > this.options.maxBytes) {
      await rm(downloaded.path, { force: true });
      throw new YouTubeError(
        "YOUTUBE_DOWNLOAD_TOO_LARGE",
        `The downloaded video is larger than the ${Math.round(this.options.maxBytes / 1024 ** 3)} GiB limit.`,
      );
    }
    return downloaded;
  }

  private async downloadSubtitle(
    context: CommandContext,
    videoId: string,
    track: YouTubeCaptionTrack,
  ): Promise<string> {
    const path = join(context.root, "caption.srt");
    return this.downloadSubtitleInto(context, videoId, track, path);
  }

  private async downloadSubtitleInto(
    context: CommandContext,
    videoId: string,
    track: YouTubeCaptionTrack,
    targetPath: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const result = await this.execute(
      this.subtitleArgs(videoId, track, context),
      context,
      120_000,
      signal,
    );
    throwIfCanceled(signal);
    if (result.exitCode !== 0) {
      throw this.failure(result, "download the English captions", "YOUTUBE_SUBTITLES_UNAVAILABLE");
    }

    const entries = await readdir(context.root);
    const candidates = entries.filter((entry) => entry.toLocaleLowerCase("en-US").endsWith(".srt"));
    const exact = candidates.find((entry) =>
      entry.toLocaleLowerCase("en-US") === `${videoId}.${track.language}`.toLocaleLowerCase("en-US") + ".srt"
    );
    const suffix = candidates.find((entry) =>
      entry.toLocaleLowerCase("en-US").endsWith(`.${track.language.toLocaleLowerCase("en-US")}.srt`)
    );
    const chosen = exact ?? suffix ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!chosen) {
      throw new YouTubeError(
        "YOUTUBE_SUBTITLES_UNAVAILABLE",
        "yt-dlp did not produce an SRT file for the selected English track.",
      );
    }

    const downloadedPath = join(context.root, chosen);
    const content = await readFile(downloadedPath, "utf8");
    if (downloadedPath !== targetPath) {
      await rename(downloadedPath, targetPath);
      for (const entry of candidates) {
        if (entry !== chosen) await rm(join(context.root, entry), { force: true });
      }
    }
    if (!content.trim()) {
      throw new YouTubeError("YOUTUBE_SUBTITLES_UNAVAILABLE", "The selected caption track is empty.");
    }
    return content;
  }

  /**
   * The stored track can become unavailable (YouTube rate-limits translated
   * auto captions with HTTP 429). Try the remaining tracks of the same origin so
   * an import queued with `en` can still finish from the original `en-orig`
   * track. The origin is kept stable because it decides the capture context.
   */
  private async downloadSubtitleWithFallback(
    context: CommandContext,
    videoId: string,
    preferred: YouTubeCaptionTrack,
    targetPath: string,
    signal?: AbortSignal,
  ): Promise<{ srt: string; track: YouTubeCaptionTrack }> {
    try {
      return {
        srt: await this.downloadSubtitleInto(context, videoId, preferred, targetPath, signal),
        track: preferred,
      };
    } catch (error) {
      if (!isRetryableCaptionError(error)) throw error;
      throwIfCanceled(signal);
      const lookup = await this.lookup(`https://www.youtube.com/watch?v=${videoId}`);
      const candidates = orderEnglishCaptionTracks(lookup.tracks, { origin: preferred.origin })
        .filter((track) => track.origin === preferred.origin)
        .filter((track) =>
          track.language.toLocaleLowerCase("en-US")
          !== preferred.language.toLocaleLowerCase("en-US")
        );
      let lastError: unknown = error;
      for (const track of candidates) {
        throwIfCanceled(signal);
        await this.clearSubtitleArtifacts(context.root, videoId);
        try {
          return {
            srt: await this.downloadSubtitleInto(context, videoId, track, targetPath, signal),
            track,
          };
        } catch (nextError) {
          if (!isRetryableCaptionError(nextError)) throw nextError;
          lastError = nextError;
        }
      }
      throw lastError;
    }
  }

  private async clearSubtitleArtifacts(root: string, videoId: string): Promise<void> {
    const prefix = `${videoId}.`.toLocaleLowerCase("en-US");
    for (const entry of await readdir(root).catch(() => [] as string[])) {
      const lower = entry.toLocaleLowerCase("en-US");
      if (lower !== "caption.srt" && !lower.startsWith(prefix)) continue;
      if (
        lower.endsWith(".srt")
        || lower.endsWith(".vtt")
        || lower.endsWith(".ass")
        || lower.endsWith(".json3")
        || lower.endsWith(".part")
      ) {
        await rm(join(root, entry), { force: true });
      }
    }
  }

  private async readExisting(path: string): Promise<string | null> {
    try {
      const content = await readFile(path, "utf8");
      return content.trim() ? content : null;
    } catch {
      return null;
    }
  }

  private metadataArgs(url: string, context: CommandContext): string[] {
    return [
      ...this.commonArgs(context),
      "--dump-single-json",
      "--skip-download",
      url,
    ];
  }

  private subtitleArgs(
    videoId: string,
    track: YouTubeCaptionTrack,
    context: CommandContext,
  ): string[] {
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    return [
      ...this.commonArgs(context),
      "--skip-download",
      track.origin === "auto" ? "--write-auto-subs" : "--write-subs",
      "--sub-langs",
      `^${escapeRegExp(track.language)}$`,
      "--sub-format",
      "srt/vtt/best",
      "--convert-subs",
      "srt",
      "-P",
      `subtitle:${context.root}`,
      "-o",
      "%(id)s.%(ext)s",
      url,
    ];
  }

  private videoArgs(
    videoId: string,
    context: CommandContext,
    range?: { startMs: number; endMs: number },
    maxHeight?: number | null,
  ): string[] {
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    // `res` is the short side, so 720p means 1280x720 landscape and 720x1280
    // portrait. A hard height filter would under-download Shorts.
    const height = Math.max(
      144,
      Math.min(Math.floor(maxHeight ?? this.options.maxHeight), this.options.maxHeight),
    );
    const sectionArgs = range
      ? [
          "--download-sections",
          `*${seconds(range.startMs)}-${seconds(range.endMs)}`,
          "--force-keyframes-at-cuts",
        ]
      : [];
    return [
      ...this.commonArgs(context),
      ...sectionArgs,
      "-f",
      "bv*",
      "-S",
      `res:${height},codec:h264`,
      "--max-filesize",
      String(this.options.maxBytes),
      "-P",
      context.root,
      "-o",
      "%(id)s.%(ext)s",
      url,
    ];
  }

  private commonArgs(context: CommandContext): string[] {
    const args = [
      "--ignore-config",
      "--no-playlist",
      "--no-progress",
      "--no-color",
      "--socket-timeout",
      "20",
      "--retries",
      "3",
      "--fragment-retries",
      "3",
      "--cache-dir",
      context.cacheDir,
    ];
    if (this.options.jsRuntime) {
      args.push("--js-runtimes", this.options.jsRuntime);
    }
    if (context.cookiePath) {
      args.push("--cookies", context.cookiePath);
    }
    return args;
  }

  private async execute(
    args: string[],
    context: CommandContext,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<YouTubeCommandResult> {
    const result = await this.run({
      command: this.options.ytdlpPath,
      args,
      env: this.environment(context),
      cwd: context.root,
      timeoutMs,
      ...(signal ? { signal } : {}),
    });
    if (result.aborted) {
      throw new YouTubeError("YOUTUBE_CANCELED", "The YouTube import was canceled.");
    }
    return result;
  }

  private environment(context: CommandContext): Record<string, string | undefined> {
    return {
      ...Bun.env,
      HOME: context.home,
      DENO_DIR: this.options.denoDir ?? join(context.home, ".deno"),
      XDG_CACHE_HOME: join(context.home, ".cache"),
      PATH: Bun.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    };
  }

  private async createContext(root?: string, keepRoot = false): Promise<CommandContext> {
    const target = root ?? await mkdtemp(join(await this.ensureDirectory(this.options.tempDir ?? join(tmpdir(), "wordkeep-youtube")), "inspect-"));
    await mkdir(target, { recursive: true });
    const home = join(target, "home");
    await mkdir(home, { recursive: true });
    const cookiePath = await this.copyCookies(target);
    const cacheDir = this.options.cacheDir ?? join(target, "cache");
    await mkdir(cacheDir, { recursive: true });
    return {
      root: target,
      home,
      cookiePath,
      cacheDir,
      keepRoot,
    };
  }

  private async dispose(context: CommandContext): Promise<void> {
    if (context.keepRoot) return;
    await rm(context.root, { recursive: true, force: true });
  }

  private async copyCookies(root: string): Promise<string | null> {
    const source = this.options.cookiesPath?.trim();
    if (!source) return null;
    const target = join(root, "cookies.txt");
    try {
      await copyFile(source, target);
      await chmod(target, 0o600);
      return target;
    } catch {
      throw new YouTubeError(
        "YOUTUBE_NOT_CONFIGURED",
        "The YouTube cookie file could not be read. Check YOUTUBE_COOKIES_PATH.",
      );
    }
  }

  private async ensureDirectory(path: string): Promise<string> {
    await mkdir(path, { recursive: true });
    return path;
  }

  private importDirectory(importId: string): string {
    return join(this.options.workDir, importId);
  }

  private toMetadata(videoId: string, url: string, metadata: RawMetadata): YouTubeVideoMetadata {
    if (metadata.is_live || metadata.live_status === "is_live" || metadata.live_status === "is_upcoming") {
      throw new YouTubeError(
        "YOUTUBE_LIVE_UNSUPPORTED",
        "Live videos are not supported. Wait until the stream has ended and try again.",
      );
    }

    const durationSeconds = Number(metadata.duration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new YouTubeError("YOUTUBE_DURATION_UNKNOWN", "The video duration could not be read.");
    }
    const durationMs = Math.round(durationSeconds * 1_000);
    if (durationMs > this.options.maxDurationMs) {
      throw new YouTubeError(
        "YOUTUBE_TOO_LONG",
        `The video is ${formatDuration(durationMs)}; the limit is ${formatDuration(this.options.maxDurationMs)}.`,
      );
    }

    return {
      videoId,
      url,
      title: metadata.title?.trim() || `YouTube video ${videoId}`,
      channel: metadata.channel?.trim() || metadata.uploader?.trim() || null,
      durationMs,
      publishedAt: parseUploadDate(metadata.upload_date),
      isLive: false,
      // yt-dlp omits the flag when YouTube does not report it. Only an
      // explicit false blocks playback, so unknown stays permissive.
      playableInEmbed: metadata.playable_in_embed !== false,
    };
  }

  private failure(
    result: YouTubeCommandResult,
    action: string,
    fallbackCode: YouTubeErrorCode = "YOUTUBE_DOWNLOAD_FAILED",
  ): YouTubeError {
    const error = this.classifyFailure(result, action, fallbackCode);
    const detail = summarizeFailureOutput(result);
    if (detail) this.logFailure({ code: error.code, action, detail });
    return error;
  }

  private classifyFailure(
    result: YouTubeCommandResult,
    action: string,
    fallbackCode: YouTubeErrorCode,
  ): YouTubeError {
    if (result.timedOut) {
      return new YouTubeError("YOUTUBE_TIMEOUT", `yt-dlp timed out while trying to ${action}.`);
    }
    const stderr = `${result.stderr}\n${result.stdout}`.toLocaleLowerCase("en-US");
    if (stderr.includes("private video") || stderr.includes("video is private")) {
      return new YouTubeError("YOUTUBE_UNAVAILABLE", "This video is private and cannot be imported.");
    }
    if (stderr.includes("sign in to confirm") || stderr.includes("confirm you’re not a bot") || stderr.includes("confirm you're not a bot")) {
      return new YouTubeError(
        "YOUTUBE_AUTH_REQUIRED",
        "YouTube asked for a sign-in check. Refresh the cookie file and try again.",
      );
    }
    if (stderr.includes("429") || stderr.includes("too many requests")) {
      return new YouTubeError(
        "YOUTUBE_RATE_LIMITED",
        "YouTube is rate-limiting requests from this server. Wait a few minutes and try again.",
      );
    }
    if (stderr.includes("live event") || stderr.includes("is live")) {
      return new YouTubeError("YOUTUBE_LIVE_UNSUPPORTED", "Live videos are not supported.");
    }
    // YouTube forces SABR-only streams when its signature or n challenge
    // cannot be solved. yt-dlp then reports "Requested format is not
    // available" as well, so this check has to come before the format error.
    if (isJavascriptChallengeFailure(stderr)) {
      return new YouTubeError(
        "YOUTUBE_JS_CHALLENGE_FAILED",
        "The server could not solve YouTube's JavaScript challenge. Update yt-dlp and Deno on the server, then try again.",
      );
    }
    if (stderr.includes("requested format is not available") || stderr.includes("no video formats found")) {
      return new YouTubeError(
        "YOUTUBE_FORMAT_UNAVAILABLE",
        "YouTube did not expose a downloadable video stream for this video. Update yt-dlp on the server and try again.",
      );
    }
    if (stderr.includes("no subtitles") || stderr.includes("there are no subtitles")) {
      return new YouTubeError("YOUTUBE_SUBTITLES_UNAVAILABLE", "This video has no English captions.");
    }
    if (stderr.includes("video unavailable") || stderr.includes("this video is unavailable") || stderr.includes("not available")) {
      return new YouTubeError("YOUTUBE_UNAVAILABLE", "This video is unavailable.");
    }
    return new YouTubeError(fallbackCode, `yt-dlp could not ${action}.`);
  }
}

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const FAILURE_HINT_PATTERN = /(?:error:|signature solving failed|n challenge solving failed|only images are available|forcing sabr|sabr-only|no supported javascript runtime|challenge solver|yt-dlp-ejs)/i;

function isJavascriptChallengeFailure(stderr: string): boolean {
  return stderr.includes("only images are available")
    || stderr.includes("forcing sabr")
    || stderr.includes("sabr-only")
    || stderr.includes("n challenge solving failed")
    || stderr.includes("signature solving failed")
    || stderr.includes("no supported javascript runtime")
    || stderr.includes("challenge solver")
    || stderr.includes("yt-dlp-ejs");
}

/**
 * Keeps only the lines that explain why yt-dlp failed; the full command output
 * is intentionally not logged.
 */
function summarizeFailureOutput(result: YouTubeCommandResult): string | null {
  const lines = `${result.stderr}\n${result.stdout}`
    .replace(ANSI_PATTERN, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const hints = lines.filter((line) => FAILURE_HINT_PATTERN.test(line));
  const selected = hints.length > 0 ? hints.slice(-4) : [lines.at(-1)!];
  return selected.join(" | ").slice(0, 1_000);
}

function isRetryableCaptionError(error: unknown): boolean {
  if (error instanceof YouTubeError) {
    return error.code === "YOUTUBE_SUBTITLES_UNAVAILABLE"
      || error.code === "YOUTUBE_RATE_LIMITED";
  }
  return error instanceof Error && error.message.startsWith("YOUTUBE_TOO_MANY_CUES");
}

function parseMetadata(stdout: string, expectedId: string): RawMetadata {
  let parsed: RawMetadata;
  try {
    parsed = JSON.parse(stdout) as RawMetadata;
  } catch {
    throw new YouTubeError("YOUTUBE_UNAVAILABLE", "YouTube returned an unreadable metadata response.");
  }
  if (!parsed.id || parsed.id !== expectedId) {
    throw new YouTubeError("YOUTUBE_UNAVAILABLE", "YouTube returned metadata for a different video.");
  }
  return parsed;
}

function parseUploadDate(value: string | undefined): string | null {
  if (!value || !/^\d{8}$/.test(value)) return null;
  const date = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00.000Z`;
  return Number.isNaN(Date.parse(date)) ? null : date;
}

async function findVideo(directory: string): Promise<{ path: string; filename: string; sizeBytes: number } | null> {
  let entries;
  try {
    entries = await readdir(directory);
  } catch {
    return null;
  }
  const candidates = entries.filter((entry) => {
    const lower = entry.toLocaleLowerCase("en-US");
    if (lower.endsWith(".part") || entry.startsWith(".")) return false;
    const dot = lower.lastIndexOf(".");
    return dot > 0 && VIDEO_EXTENSIONS.has(lower.slice(dot));
  });
  for (const entry of candidates) {
    const path = join(directory, entry);
    const details = await stat(path).catch(() => null);
    if (details?.isFile() && details.size > 0) {
      return { path, filename: entry, sizeBytes: details.size };
    }
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatDuration(milliseconds: number): string {
  const totalMinutes = Math.round(milliseconds / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

const MIN_FULL_DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const DOWNLOAD_THROUGHPUT_FLOOR_BYTES_PER_SECOND = 1024 * 1024;

/**
 * Give a full-video download more time as the byte cap grows. The floor is one
 * MiB per second, so the shipped 8 GiB cap gets roughly 2 hours 16 minutes
 * while a tiny test cap still fails fast at the 30-minute minimum.
 */
export function fullDownloadTimeoutMs(maxBytes: number): number {
  const scaled = Math.ceil(maxBytes / DOWNLOAD_THROUGHPUT_FLOOR_BYTES_PER_SECOND) * 1_000;
  return Math.max(MIN_FULL_DOWNLOAD_TIMEOUT_MS, scaled);
}

function seconds(milliseconds: number): string {
  return (Math.max(0, milliseconds) / 1_000).toFixed(3);
}

async function runProcess(input: YouTubeCommandInput): Promise<YouTubeCommandResult> {
  if (input.signal?.aborted) {
    return { stdout: "", stderr: "", exitCode: 0, timedOut: false, aborted: true };
  }

  const proc = Bun.spawn([input.command, ...input.args], {
    cwd: input.cwd,
    env: input.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  let aborted = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, input.timeoutMs);
  const onAbort = () => {
    aborted = true;
    proc.kill();
  };
  input.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout as ReadableStream<Uint8Array>).text(),
      new Response(proc.stderr as ReadableStream<Uint8Array>).text(),
    ]);
    const exitCode = await proc.exited;
    return { stdout, stderr, exitCode, timedOut, aborted };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onAbort);
  }
}

function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new YouTubeError("YOUTUBE_CANCELED", "The YouTube import was canceled.");
  }
}
