export type VideoSubtitleTrack = {
  index: number;
  codec: string;
  language: string | null;
  title: string | null;
  textBased: boolean;
  forced: boolean;
  default: boolean;
};

export type VideoProbe = {
  durationMs: number;
  width: number;
  height: number;
  videoCodec: string;
  pixFmt: string | null;
  colorTransfer: string | null;
  colorPrimaries: string | null;
  isHdr: boolean;
  hasAudio: boolean;
  subtitleTracks: VideoSubtitleTrack[];
};

const TEXT_SUBTITLE_CODECS = new Set([
  "subrip",
  "srt",
  "ass",
  "ssa",
  "mov_text",
  "webvtt",
  "text",
]);

const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);
const FORCED_TITLE_PATTERN = /\b(forced|signs?|songs?)\b/i;

export function isTextSubtitleCodec(codec: string): boolean {
  return TEXT_SUBTITLE_CODECS.has(codec.toLowerCase());
}

/**
 * A forced track only translates signs, songs, or foreign dialogue. Some
 * releases forget the disposition flag but still say "Forced" in the title,
 * so both signals count.
 */
export function isForcedSubtitleTrack(track: VideoSubtitleTrack): boolean {
  return track.forced || (track.title !== null && FORCED_TITLE_PATTERN.test(track.title));
}

export function isEnglishSubtitleTrack(track: VideoSubtitleTrack): boolean {
  const language = track.language?.trim().toLowerCase();
  if (!language) return false;
  return language === "en"
    || language === "eng"
    || language === "english"
    || language.startsWith("en-")
    || language.startsWith("en_");
}

type FfprobeStream = {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  color_transfer?: string;
  color_primaries?: string;
  tags?: { language?: string; title?: string };
  disposition?: { default?: number; forced?: number };
};

type FfprobeOutput = {
  format?: { duration?: string };
  streams?: FfprobeStream[];
};

export class FfmpegError extends Error {
  constructor(message: string, readonly stderr: string) {
    super(message);
    this.name = "FfmpegError";
  }
}

export async function probeVideo(filePath: string, timeoutMs = 15_000): Promise<VideoProbe> {
  const output = await runProcess(
    ffprobePath(),
    [
      "-v", "error",
      "-show_entries",
      "format=duration:stream=index,codec_type,codec_name,width,height,pix_fmt,color_transfer,color_primaries:stream_tags=language,title:stream_disposition=default,forced",
      "-of", "json",
      filePath,
    ],
    timeoutMs,
  );
  const parsed = JSON.parse(output.stdout.toString("utf8")) as FfprobeOutput;
  const streams = parsed.streams ?? [];
  const videoStream = streams.find((stream) => stream.codec_type === "video" && stream.codec_name !== "mjpeg")
    ?? streams.find((stream) => stream.codec_type === "video");
  if (!videoStream) throw new Error("The file has no video stream.");

  const subtitleTracks = streams
    .filter((stream) => stream.codec_type === "subtitle" && typeof stream.index === "number")
    .map((stream) => {
      const codec = stream.codec_name ?? "unknown";
      return {
        index: stream.index!,
        codec,
        language: stream.tags?.language?.trim() || null,
        title: stream.tags?.title?.trim() || null,
        textBased: isTextSubtitleCodec(codec),
        forced: stream.disposition?.forced === 1,
        default: stream.disposition?.default === 1,
      };
    });

  const durationSeconds = Number(parsed.format?.duration ?? 0);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("The file duration could not be read.");
  }

  const colorTransfer = videoStream.color_transfer?.trim() || null;
  const colorPrimaries = videoStream.color_primaries?.trim() || null;

  return {
    durationMs: Math.round(durationSeconds * 1_000),
    width: videoStream.width ?? 0,
    height: videoStream.height ?? 0,
    videoCodec: videoStream.codec_name ?? "unknown",
    pixFmt: videoStream.pix_fmt?.trim() || null,
    colorTransfer,
    colorPrimaries,
    isHdr: (colorTransfer !== null && HDR_TRANSFERS.has(colorTransfer)) || colorPrimaries === "bt2020",
    hasAudio: streams.some((stream) => stream.codec_type === "audio"),
    subtitleTracks,
  };
}

export function pickSubtitleTrack(probe: VideoProbe, requestedIndex?: number): VideoSubtitleTrack | null {
  if (requestedIndex !== undefined) {
    return probe.subtitleTracks.find((track) => track.index === requestedIndex) ?? null;
  }

  const candidates = probe.subtitleTracks.filter(
    (track) => track.textBased && !isForcedSubtitleTrack(track),
  );
  // An explicit index may point at a forced track, but automatic selection
  // refuses to turn a full film into a handful of signs and songs.
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => {
    const score = trackPreferenceScore(right) - trackPreferenceScore(left);
    return score !== 0 ? score : left.index - right.index;
  })[0] ?? null;
}

function trackPreferenceScore(track: VideoSubtitleTrack): number {
  return (isEnglishSubtitleTrack(track) ? 4 : 0) + (track.default ? 2 : 0);
}

export async function extractSubtitleTrack(filePath: string, trackIndex: number, timeoutMs = 120_000): Promise<string> {
  const output = await runProcess(
    ffmpegPath(),
    [
      "-v", "error",
      "-i", filePath,
      "-map", `0:${trackIndex}`,
      "-c:s", "srt",
      "-f", "srt",
      "pipe:1",
    ],
    timeoutMs,
  );
  const text = output.stdout.toString("utf8").replace(/^\uFEFF/, "");
  if (!text.trim()) throw new Error(`Subtitle track ${trackIndex} produced no text.`);
  return text;
}

export async function extractFramePng(filePath: string, timeMs: number, timeoutMs = 30_000): Promise<Uint8Array> {
  const sampleMs = Math.max(0, Math.round(timeMs));
  const fastSeekMs = Math.max(0, sampleMs - 2_000);
  const fineSeekMs = sampleMs - fastSeekMs;
  const output = await runProcess(
    ffmpegPath(),
    [
      "-hide_banner",
      "-loglevel", "error",
      "-ss", seconds(fastSeekMs),
      "-i", filePath,
      "-ss", seconds(fineSeekMs),
      "-map", "0:v:0",
      "-frames:v", "1",
      "-an",
      "-sn",
      "-dn",
      "-threads", "1",
      "-f", "image2pipe",
      "-vcodec", "png",
      "pipe:1",
    ],
    timeoutMs,
  );
  if (output.stdout.byteLength === 0) throw new Error("ffmpeg returned an empty frame.");
  return new Uint8Array(output.stdout);
}

function seconds(milliseconds: number): string {
  return (Math.max(0, milliseconds) / 1_000).toFixed(3);
}

function ffmpegPath(): string {
  return Bun.env.FFMPEG_PATH?.trim() || "ffmpeg";
}

function ffprobePath(): string {
  return Bun.env.FFPROBE_PATH?.trim() || "ffprobe";
}

async function runProcess(
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: Buffer; stderr: string }> {
  const proc = Bun.spawn([command, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);

  try {
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout as ReadableStream<Uint8Array>).arrayBuffer(),
      new Response(proc.stderr as ReadableStream<Uint8Array>).text(),
    ]);
    const exitCode = await proc.exited;
    const errorOutput = stderr.trim();
    if (timedOut) {
      throw new FfmpegError(`${command} timed out after ${timeoutMs} ms.`, errorOutput);
    }
    if (exitCode !== 0) {
      throw new FfmpegError(`${command} exited with code ${exitCode}.`, errorOutput.slice(0, 4_000));
    }
    return { stdout: Buffer.from(stdout), stderr: errorOutput };
  } finally {
    clearTimeout(timer);
  }
}
