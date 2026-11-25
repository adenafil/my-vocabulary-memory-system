import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VideoImportRecord } from "../../src/modules/video-imports/video-import.repository";
import {
  fullDownloadTimeoutMs,
  YouTubeClient,
  YouTubeError,
  type YouTubeCommandInput,
  type YouTubeCommandResult,
  type YouTubeFailureLog,
} from "../../src/modules/video-imports/youtube-client";

const VIDEO_ID = "fNvBsfb3TzU";
const IMPORT_ID = "11111111-1111-4111-8111-111111111111";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function makeDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

function metadata(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: VIDEO_ID,
    title: "  A French film  ",
    channel: "  A channel  ",
    upload_date: "20240102",
    duration: 754.5,
    subtitles: {
      en: [{ ext: "srt", name: "English" }],
      "en-GB": [{ ext: "vtt" }],
      fr: [{ ext: "srt" }],
    },
    automatic_captions: {
      en: [{ ext: "vtt", name: "English (auto-generated)" }],
      "en-en-US": [{ ext: "vtt" }],
    },
    ...overrides,
  });
}

const CAPTION_SRT = [
  "1",
  "00:00:01,000 --> 00:00:02,000",
  "[Music]",
  "",
  "2",
  "00:00:02,000 --> 00:00:03,000",
  "Bonjour tout le monde",
  "",
  "3",
  "00:00:03,000 --> 00:00:04,000",
  "tout le monde",
  "",
].join("\n");

type CallKind = "metadata" | "subtitle" | "video";

type Behavior = {
  stdout?: string;
  exitCode?: number;
  stderr?: string;
  timedOut?: boolean;
  writeFile?: boolean;
  videoBytes?: number;
};

type BehaviorMap = {
  metadata?: Behavior | Behavior[];
  subtitle?: Behavior | Behavior[];
  video?: Behavior | Behavior[];
};

function callKind(args: string[]): CallKind {
  if (args.includes("--dump-single-json")) return "metadata";
  if (args.includes("--write-subs") || args.includes("--write-auto-subs")) return "subtitle";
  if (args.includes("-f")) return "video";
  throw new Error(`Unknown yt-dlp call: ${args.join(" ")}`);
}

function createRunner(behavior: BehaviorMap, onCall?: (input: YouTubeCommandInput, kind: CallKind) => Promise<void> | void) {
  const seen: Array<{ kind: CallKind; input: YouTubeCommandInput }> = [];
  const callCounts: Record<CallKind, number> = { metadata: 0, subtitle: 0, video: 0 };
  const runner = async (input: YouTubeCommandInput): Promise<YouTubeCommandResult> => {
    const kind = callKind(input.args);
    seen.push({ kind, input });
    const configured = behavior[kind];
    const options = Array.isArray(configured)
      ? configured[Math.min(callCounts[kind], configured.length - 1)]
      : configured;
    callCounts[kind] += 1;
    if (!options) throw new Error(`Unexpected ${kind} call.`);
    await onCall?.(input, kind);
    if (kind === "subtitle" && options.writeFile !== false) {
      await writeFile(join(input.cwd, `${VIDEO_ID}.en.srt`), CAPTION_SRT);
    }
    if (kind === "video" && options.writeFile !== false) {
      await writeFile(join(input.cwd, `${VIDEO_ID}.mp4`), "x".repeat(options.videoBytes ?? 64));
    }
    return {
      stdout: options.stdout ?? "",
      stderr: options.stderr ?? "",
      exitCode: options.exitCode ?? 0,
      timedOut: options.timedOut ?? false,
    };
  };
  return { runner, seen };
}

function record(overrides: Partial<VideoImportRecord> = {}): VideoImportRecord {
  return {
    id: IMPORT_ID,
    captureSessionId: null,
    uploadBatchId: null,
    userId: null,
    sourceKind: "youtube_url",
    clientRequestId: null,
    deviceName: null,
    sourceFilename: `${VIDEO_ID}.mp4`,
    sourceSizeBytes: 0,
    sourceTitle: "A French film",
    sourceUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    sourceVideoId: VIDEO_ID,
    sourceChannel: "A channel",
    sourceDurationMs: 754_500,
    playableInEmbed: null,
    videoHeight: null,
    downloadedAt: null,
    subtitleSource: "youtube",
    subtitleTrackIndex: null,
    subtitleLanguage: "en",
    subtitleFilename: null,
    subtitleOrigin: "manual",
    subtitleTranslated: false,
    offsetMs: 0,
    burnSubtitle: true,
    status: "queued",
    totalCues: 0,
    processedCues: 0,
    failedCues: 0,
    skippedCues: 0,
    errorMessage: null,
    sourceDeletedAt: null,
    runRequestedAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as VideoImportRecord;
}

async function makeClient(options: {
  behavior: BehaviorMap;
  cookiesPath?: string | null;
  maxBytes?: number;
  maxDurationMs?: number;
  maxHeight?: number;
  ytdlpPath?: string;
  useProcessRunner?: boolean;
  onCall?: (input: YouTubeCommandInput, kind: CallKind) => Promise<void> | void;
  log?: (entry: YouTubeFailureLog) => void;
}) {
  const root = await makeDirectory("wordkeep-youtube-client-");
  const workDir = join(root, "work");
  const tempDir = join(root, "temp");
  const logs: YouTubeFailureLog[] = [];
  const { runner, seen } = createRunner(options.behavior, options.onCall);
  const client = new YouTubeClient({
    ytdlpPath: options.ytdlpPath ?? "/usr/bin/yt-dlp",
    cookiesPath: options.cookiesPath ?? null,
    workDir,
    tempDir,
    denoDir: join(root, "deno"),
    cacheDir: join(root, "cache"),
    maxHeight: options.maxHeight ?? 720,
    maxDurationMs: options.maxDurationMs ?? 2 * 60 * 60_000,
    maxBytes: options.maxBytes ?? 2 * 1024 * 1024 * 1024,
    jsRuntime: "deno",
    log: options.log ?? ((entry) => {
      logs.push(entry);
    }),
    ...(options.useProcessRunner ? {} : { run: runner }),
  });
  return { client, root, workDir, tempDir, seen, logs };
}

async function waitForPid(path: string): Promise<number> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const pid = Number((await readFile(path, "utf8")).trim());
      if (Number.isInteger(pid) && pid > 0) return pid;
    } catch {
      // The script has not written its pid yet.
    }
    await Bun.sleep(20);
  }
  throw new Error("The fake yt-dlp process did not start.");
}

describe("YouTubeClient.lookup", () => {
  test("passes only the canonical URL to yt-dlp and returns metadata plus English tracks", async () => {
    const { client, seen, tempDir } = await makeClient({
      behavior: { metadata: { stdout: metadata() } },
    });

    const result = await client.lookup(`https://youtu.be/${VIDEO_ID}?si=tracking`);

    expect(seen).toHaveLength(1);
    const input = seen[0]!.input;
    expect(input.command).toBe("/usr/bin/yt-dlp");
    expect(input.args.at(-1)).toBe(`https://www.youtube.com/watch?v=${VIDEO_ID}`);
    expect(input.args).toContain("--ignore-config");
    expect(input.args).toContain("--no-playlist");
    expect(input.args).toContain("--js-runtimes");
    expect(input.args).toContain("deno");
    expect(input.args).toContain("--cache-dir");
    expect(input.env.HOME).toBe(join(input.cwd, "home"));
    expect(result.video).toEqual({
      videoId: VIDEO_ID,
      url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      title: "A French film",
      channel: "A channel",
      durationMs: 754_500,
      publishedAt: "2024-01-02T00:00:00.000Z",
      isLive: false,
      playableInEmbed: true,
    });
    expect(result.tracks.map((track) => `${track.origin}:${track.language}`)).toEqual([
      "manual:en",
      "manual:en-GB",
      "auto:en",
    ]);
    expect(result.maxHeight).toBe(720);
    // Inspection works in a throwaway directory that is removed afterwards.
    expect(await stat(input.cwd).catch(() => null)).toBeNull();
    expect(await stat(tempDir).then((entry) => entry.isDirectory())).toBeTrue();
  });

  test("records an explicit embedding block from YouTube metadata", async () => {
    const { client } = await makeClient({
      behavior: { metadata: { stdout: metadata({ playable_in_embed: false }) } },
    });

    const result = await client.lookup(`https://youtu.be/${VIDEO_ID}`);

    expect(result.video.playableInEmbed).toBeFalse();
  });

  test("rejects a playlist before spawning yt-dlp", async () => {
    const { client, seen } = await makeClient({ behavior: {} });
    await expect(client.lookup("https://www.youtube.com/playlist?list=PL123")).rejects
      .toMatchObject({ code: "YOUTUBE_PLAYLIST_UNSUPPORTED" });
    expect(seen).toHaveLength(0);
  });

  test("rejects metadata for a different video", async () => {
    const { client } = await makeClient({
      behavior: { metadata: { stdout: metadata({ id: "abcdefghijk" }) } },
    });
    await expect(client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_UNAVAILABLE" });
  });

  test("maps live, long, and auth-checked videos to clear errors", async () => {
    const live = await makeClient({ behavior: { metadata: { stdout: metadata({ is_live: true }) } } });
    await expect(live.client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_LIVE_UNSUPPORTED" });

    const long = await makeClient({
      behavior: { metadata: { stdout: metadata() } },
      maxDurationMs: 60_000,
    });
    await expect(long.client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_TOO_LONG" });

    const auth = await makeClient({
      behavior: {
        metadata: { exitCode: 1, stderr: "ERROR: Sign in to confirm you're not a bot" },
      },
    });
    await expect(auth.client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_AUTH_REQUIRED" });
  });

  test("reports a failed JavaScript challenge instead of a missing height", async () => {
    const { client, logs } = await makeClient({
      behavior: {
        metadata: {
          exitCode: 1,
          stderr: [
            "WARNING: [youtube] [jsc] Error solving n challenge request using \"deno\" provider: TypeError: a.addOnDisposeCallback is not a function",
            "WARNING: [youtube] n challenge solving failed: Some formats may be missing.",
            "WARNING: [youtube] YouTube is forcing SABR streaming for this client.",
            "WARNING: Only images are available for download.",
            "\u001b[0;31mERROR: [youtube] fNvBsfb3TzU: Requested format is not available. Use --list-formats for a list of available formats\u001b[0m",
          ].join("\n"),
        },
      },
    });

    const error = await client.lookup(`https://youtu.be/${VIDEO_ID}`).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(YouTubeError);
    expect(error).toMatchObject({ code: "YOUTUBE_JS_CHALLENGE_FAILED" });
    expect((error as YouTubeError).message).toContain("JavaScript challenge");
    expect((error as YouTubeError).message).not.toContain("configured height");
    expect(logs.at(-1)).toMatchObject({
      code: "YOUTUBE_JS_CHALLENGE_FAILED",
      action: "read the video",
    });
    expect(logs.at(-1)?.detail).toContain("Only images are available");
    expect(logs.at(-1)?.detail).toContain("Requested format is not available");
    expect(logs.at(-1)?.detail).not.toContain("\u001b");
  });

  test("logs the yt-dlp format failure without blaming the requested height", async () => {
    const { client, logs } = await makeClient({
      behavior: {
        metadata: {
          exitCode: 1,
          stderr: "ERROR: [youtube] fNvBsfb3TzU: Requested format is not available. Use --list-formats for a list of available formats",
        },
      },
    });

    const error = await client.lookup(`https://youtu.be/${VIDEO_ID}`).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(YouTubeError);
    expect(error).toMatchObject({ code: "YOUTUBE_FORMAT_UNAVAILABLE" });
    expect((error as YouTubeError).message).not.toContain("configured height");
    expect(logs.at(-1)).toMatchObject({
      code: "YOUTUBE_FORMAT_UNAVAILABLE",
      action: "read the video",
    });
    expect(logs.at(-1)?.detail).toContain("Requested format is not available");
  });

  test("accepts a six-hour video at the six-hour limit", async () => {
    const { client } = await makeClient({
      behavior: { metadata: { stdout: metadata({ duration: 6 * 60 * 60 }) } },
      maxDurationMs: 6 * 60 * 60_000,
    });

    const result = await client.lookup(`https://youtu.be/${VIDEO_ID}`);
    expect(result.video.durationMs).toBe(6 * 60 * 60_000);
  });

  test("rejects a video just over six hours", async () => {
    const { client } = await makeClient({
      behavior: { metadata: { stdout: metadata({ duration: 6 * 60 * 60 + 1 }) } },
      maxDurationMs: 6 * 60 * 60_000,
    });

    await expect(client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_TOO_LONG" });
  });

  test("fails when the master cookie file cannot be copied", async () => {
    const { client } = await makeClient({
      behavior: {},
      cookiesPath: "/missing/wordkeep-cookies.txt",
    });
    await expect(client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toBeInstanceOf(YouTubeError);
    await expect(client.lookup(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_NOT_CONFIGURED" });
  });
});

describe("YouTubeClient.inspect", () => {
  test("downloads the selected manual track and reports the cleaned preview", async () => {
    const { client, seen } = await makeClient({
      behavior: {
        metadata: { stdout: metadata() },
        subtitle: { writeFile: true },
      },
    });

    const result = await client.inspect(`https://www.youtube.com/watch?v=${VIDEO_ID}`);

    expect(seen.map((call) => call.kind)).toEqual(["metadata", "subtitle"]);
    const subtitleArgs = seen[1]!.input.args;
    expect(subtitleArgs).toContain("--write-subs");
    expect(subtitleArgs).not.toContain("--write-auto-subs");
    expect(subtitleArgs).toContain("^en$");
    expect(result.selectedTrack).toMatchObject({ origin: "manual", language: "en" });
    expect(result.cueCount).toBe(2);
    expect(result.soundCueCount).toBe(1);
    expect(result.duplicateCueCount).toBe(0);
    expect(result.sampleCues.map((cue) => cue.text)).toEqual([
      "Bonjour tout le monde",
      "tout le monde",
    ]);
  });

  test("uses the automatic-download flag and de-duplicates auto captions", async () => {
    const { client, seen } = await makeClient({
      behavior: {
        metadata: { stdout: metadata() },
        subtitle: { writeFile: true },
      },
    });

    const result = await client.inspect(`https://youtu.be/${VIDEO_ID}`, { origin: "auto" });

    expect(seen[1]!.input.args).toContain("--write-auto-subs");
    expect(result.selectedTrack).toMatchObject({ origin: "auto", language: "en" });
    expect(result.cueCount).toBe(1);
    expect(result.duplicateCueCount).toBe(1);
  });

  test("fails clearly when the video has no English captions", async () => {
    const { client, seen } = await makeClient({
      behavior: {
        metadata: {
          stdout: metadata({ subtitles: { fr: [{ ext: "srt" }] }, automatic_captions: {} }),
        },
      },
    });

    await expect(client.inspect(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_SUBTITLES_UNAVAILABLE" });
    expect(seen).toHaveLength(1);
  });

  test("maps a failed caption download to subtitles unavailable", async () => {
    const { client } = await makeClient({
      behavior: {
        metadata: { stdout: metadata() },
        subtitle: { exitCode: 1, stderr: "ERROR: no subtitles for the requested languages" },
      },
    });

    await expect(client.inspect(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_SUBTITLES_UNAVAILABLE" });
  });

  test("reports rate limiting separately from missing captions", async () => {
    const { client } = await makeClient({
      behavior: {
        metadata: {
          stdout: metadata({ subtitles: {}, automatic_captions: { en: [{ ext: "vtt" }] } }),
        },
        subtitle: {
          exitCode: 1,
          stderr: "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests",
        },
      },
    });

    await expect(client.inspect(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_RATE_LIMITED" });
  });

  test("retries the original English auto track when a translated track is rate-limited", async () => {
    const { client, seen } = await makeClient({
      behavior: {
        metadata: {
          stdout: metadata({
            subtitles: {},
            automatic_captions: {
              en: [{ ext: "vtt" }],
              "en-orig": [{ ext: "vtt" }],
            },
          }),
        },
        subtitle: [
          {
            exitCode: 1,
            stderr: "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests",
          },
          { writeFile: true },
        ],
      },
    });

    const result = await client.inspect(`https://youtu.be/${VIDEO_ID}`, {
      origin: "auto",
      language: "en",
    });

    expect(seen.map((call) => call.kind)).toEqual(["metadata", "subtitle", "subtitle"]);
    expect(seen[1]!.input.args).toContain("^en$");
    expect(seen[2]!.input.args).toContain("^en-orig$");
    expect(result.selectedTrack).toMatchObject({ origin: "auto", language: "en-orig" });
    // The track that already failed is hidden from the caller's choices.
    expect(result.tracks.map((track) => track.language)).toEqual(["en-orig"]);
    expect(result.cueCount).toBe(1);
  });

  test("fails when yt-dlp exits cleanly but writes no SRT", async () => {
    const { client } = await makeClient({
      behavior: {
        metadata: { stdout: metadata() },
        subtitle: { writeFile: false },
      },
    });

    await expect(client.inspect(`https://youtu.be/${VIDEO_ID}`)).rejects
      .toMatchObject({ code: "YOUTUBE_SUBTITLES_UNAVAILABLE" });
  });
});

describe("YouTubeClient.prepare", () => {
  test("copies the cookie jar, downloads captions before video, and keeps the work folder", async () => {
    const cookieRoot = await makeDirectory("wordkeep-youtube-cookies-");
    const masterCookies = join(cookieRoot, "cookies.txt");
    await writeFile(masterCookies, "# Netscape HTTP Cookie File\n");
    await chmod(masterCookies, 0o640);

    let cookieCopyMode = -1;
    let cookieCopyPath = "";
    let cookieCopyBody = "";
    const { client, workDir, seen } = await makeClient({
      cookiesPath: masterCookies,
      behavior: {
        subtitle: { writeFile: true },
        video: { writeFile: true, videoBytes: 128 },
      },
      onCall: async (input) => {
        const index = input.args.indexOf("--cookies");
        if (index < 0) return;
        cookieCopyPath = input.args[index + 1]!;
        cookieCopyMode = (await stat(cookieCopyPath)).mode & 0o777;
        cookieCopyBody = await readFile(cookieCopyPath, "utf8");
      },
    });

    const prepared = await client.prepare(record());

    expect(seen.map((call) => call.kind)).toEqual(["subtitle", "video"]);
    const videoArgs = seen[1]!.input.args;
    expect(videoArgs).toContain("-f");
    expect(videoArgs).toContain("bv*");
    expect(videoArgs).toContain("-S");
    expect(videoArgs).toContain("res:720,codec:h264");
    expect(videoArgs).toContain("--max-filesize");
    expect(cookieCopyPath).toBe(join(workDir, IMPORT_ID, "cookies.txt"));
    expect(cookieCopyPath).not.toBe(masterCookies);
    expect(cookieCopyMode).toBe(0o600);
    expect(cookieCopyBody).toBe(await readFile(masterCookies, "utf8"));
    // yt-dlp can rewrite the working cookie jar; the master file stays untouched.
    expect(await readFile(masterCookies, "utf8")).toBe("# Netscape HTTP Cookie File\n");

    expect(prepared.filename).toBe(`${VIDEO_ID}.mp4`);
    expect(prepared.sizeBytes).toBe(128);
    expect(prepared.subtitleLanguage).toBe("en");
    expect(prepared.subtitleOrigin).toBe("manual");
    expect(prepared.subtitleTranslated).toBeFalse();
    expect(prepared.cues.map((cue) => cue.text)).toEqual(["Bonjour tout le monde", "tout le monde"]);
    expect(prepared.cues[0]!.id).toMatch(/^[0-9a-f-]{36}$/);

    // The work folder survives for frame extraction and contains both files.
    expect(await stat(join(workDir, IMPORT_ID, "caption.srt"))).toBeTruthy();
    expect(await stat(join(workDir, IMPORT_ID, `${VIDEO_ID}.mp4`))).toBeTruthy();
  });

  test("uses the stored quality and clamps it to the server cap", async () => {
    const low = await makeClient({
      behavior: { subtitle: { writeFile: true }, video: { writeFile: true } },
    });
    await low.client.prepare(record({ videoHeight: 480 }));
    expect(low.seen[1]!.input.args).toContain("res:480,codec:h264");

    const capped = await makeClient({
      maxHeight: 480,
      behavior: { subtitle: { writeFile: true }, video: { writeFile: true } },
    });
    await capped.client.prepare(record({ videoHeight: 720 }));
    expect(capped.seen[1]!.input.args).toContain("res:480,codec:h264");
  });

  test("falls back to the original auto track when the stored track is rate-limited", async () => {
    const { client, seen } = await makeClient({
      behavior: {
        metadata: {
          stdout: metadata({
            subtitles: {},
            automatic_captions: {
              en: [{ ext: "vtt" }],
              "en-orig": [{ ext: "vtt" }],
            },
          }),
        },
        subtitle: [
          {
            exitCode: 1,
            stderr: "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests",
          },
          { writeFile: true },
        ],
        video: { writeFile: true },
      },
    });

    const prepared = await client.prepare(record({
      subtitleOrigin: "auto",
      subtitleLanguage: "en",
    }));

    expect(seen.map((call) => call.kind)).toEqual(["subtitle", "metadata", "subtitle", "video"]);
    expect(seen[0]!.input.args).toContain("^en$");
    expect(seen[2]!.input.args).toContain("^en-orig$");
    expect(prepared.subtitleLanguage).toBe("en-orig");
    expect(prepared.subtitleOrigin).toBe("auto");
    expect(prepared.cues.map((cue) => cue.text)).toEqual(["Bonjour tout le monde"]);
  });

  test("reuses a prepared work folder without calling yt-dlp again", async () => {
    const { client, workDir, seen } = await makeClient({
      behavior: {
        subtitle: { writeFile: true },
        video: { writeFile: true },
      },
    });

    await client.prepare(record());
    expect(seen).toHaveLength(2);

    const reused = await client.prepare(record());
    expect(seen).toHaveLength(2);
    expect(reused.sizeBytes).toBe(64);
    expect(await stat(workDir)).toBeTruthy();
  });

  test("reuses an existing video when only captions need to be fetched", async () => {
    const { client, workDir, seen } = await makeClient({
      behavior: { subtitle: { writeFile: true } },
    });
    await mkdir(join(workDir, IMPORT_ID), { recursive: true });
    await writeFile(join(workDir, IMPORT_ID, `${VIDEO_ID}.mp4`), "video");

    const prepared = await client.prepare(record());

    expect(seen.map((call) => call.kind)).toEqual(["subtitle"]);
    expect(prepared.sizeBytes).toBe(5);
  });

  test("removes an oversized download and fails clearly", async () => {
    const { client, workDir } = await makeClient({
      maxBytes: 32,
      behavior: {
        subtitle: { writeFile: true },
        video: { writeFile: true, videoBytes: 64 },
      },
    });

    await expect(client.prepare(record())).rejects
      .toMatchObject({ code: "YOUTUBE_DOWNLOAD_TOO_LARGE" });
    expect(await stat(join(workDir, IMPORT_ID, `${VIDEO_ID}.mp4`)).catch(() => null)).toBeNull();
  });

  test("rejects a record without a validated video id before spawning yt-dlp", async () => {
    const { client, seen } = await makeClient({ behavior: {} });
    await expect(client.prepare(record({ sourceVideoId: "not-an-id" }))).rejects
      .toMatchObject({ code: "YOUTUBE_URL_INVALID" });
    await expect(client.resolveVideo(record({ sourceVideoId: null }))).rejects
      .toMatchObject({ code: "YOUTUBE_URL_INVALID" });
    expect(seen).toHaveLength(0);
  });

  test("stops before downloading the video when canceled after the captions", async () => {
    const controller = new AbortController();
    const { client, seen } = await makeClient({
      behavior: {
        subtitle: { writeFile: true },
        video: { writeFile: true },
      },
      onCall: async (_input, kind) => {
        if (kind === "subtitle") controller.abort();
      },
    });

    await expect(client.prepare(record(), { signal: controller.signal })).rejects
      .toMatchObject({ code: "YOUTUBE_CANCELED" });
    expect(seen.map((call) => call.kind)).toEqual(["subtitle"]);
  });

  test("kills a running yt-dlp when the import is canceled", async () => {
    const root = await makeDirectory("wordkeep-youtube-abort-");
    const script = join(root, "fake-yt-dlp.sh");
    const pidFile = join(root, "yt-dlp.pid");
    await writeFile(script, `#!/bin/sh\necho $$ > "${pidFile}"\nexec sleep 30\n`);
    await chmod(script, 0o755);

    const { client, workDir } = await makeClient({
      behavior: {},
      ytdlpPath: script,
      useProcessRunner: true,
    });
    await mkdir(join(workDir, IMPORT_ID), { recursive: true });
    await writeFile(join(workDir, IMPORT_ID, "caption.srt"), CAPTION_SRT);

    const controller = new AbortController();
    const pending = client.prepare(record(), { signal: controller.signal });
    const pid = await waitForPid(pidFile);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "YOUTUBE_CANCELED" });
    expect(() => process.kill(pid, 0)).toThrow();
  }, 10_000);

  test("resolves an already-downloaded video and deletes the work folder", async () => {
    const { client, workDir } = await makeClient({
      behavior: {
        subtitle: { writeFile: true },
        video: { writeFile: true },
      },
    });
    const prepared = await client.prepare(record());
    expect(await client.resolveVideo(record())).toMatchObject({
      filename: prepared.filename,
      sizeBytes: prepared.sizeBytes,
    });

    await client.delete(IMPORT_ID);
    expect(await stat(join(workDir, IMPORT_ID)).catch(() => null)).toBeNull();
    // Deleting twice is safe for stale cleanup.
    await client.delete(IMPORT_ID);
  });
});

describe("YouTubeClient.downloadVideo", () => {
  test("uses the requested quality for on-demand frames", async () => {
    const { client, seen } = await makeClient({
      behavior: { video: { writeFile: true, videoBytes: 32 } },
    });

    const download = await client.downloadVideo({ videoId: VIDEO_ID, maxHeight: 480 });

    expect(seen).toHaveLength(1);
    expect(seen[0]!.input.args).toContain("res:480,codec:h264");
    expect(download.offsetMs).toBe(0);
    expect(download.sizeBytes).toBe(32);
    expect(await stat(download.path)).toBeTruthy();

    await download.cleanup();
    expect(await stat(download.path).catch(() => null)).toBeNull();
  });

  test("downloads only the requested section and keeps its source offset", async () => {
    const { client, seen } = await makeClient({
      behavior: { video: { writeFile: true } },
    });

    const download = await client.downloadVideo({
      videoId: VIDEO_ID,
      startMs: 2_000,
      endMs: 5_500,
      maxHeight: 720,
    });

    expect(seen[0]!.input.args).toContain("--download-sections");
    expect(seen[0]!.input.args).toContain("*2.000-5.500");
    expect(seen[0]!.input.args).toContain("res:720,codec:h264");
    expect(download.offsetMs).toBe(2_000);
    await download.cleanup();
  });
});

describe("fullDownloadTimeoutMs", () => {
  test("keeps a thirty-minute floor and scales with the byte cap", () => {
    expect(fullDownloadTimeoutMs(1024 * 1024)).toBe(30 * 60_000);
    expect(fullDownloadTimeoutMs(2 * 1024 ** 3)).toBe(2_048_000);
    expect(fullDownloadTimeoutMs(8 * 1024 ** 3)).toBe(8_192_000);
  });
});
