#!/usr/bin/env node
/**
 * WordKeep video importer for Termux.
 *
 * The film stays on the phone. This script extracts one frame per subtitle
 * cue, converts it to WebP, and uploads only those frames. The server burns
 * the subtitle overlay, so the result matches an inbox import exactly.
 *
 * Requirements: Node 20+, ffmpeg, ffprobe.
 *
 *   export WORDKEEP_API_BASE=https://api.example.com
 *   export WORDKEEP_API_KEY=wk_...
 *   node termux-video-import.mjs import "/storage/emulated/0/Movies/film.mkv"
 *
 * Commands:
 *   tracks <video>   List subtitle tracks with cue counts
 *   srt <video>      Extract every text subtitle track to its own .srt file
 *   import <video>   Create an import (or continue the saved one)
 *   resume [video]   Continue a saved import, retrying failed cues
 *   status [video]   Show progress
 *   cancel [video]   Cancel the import
 *
 * Use --import <id> with resume/status/cancel when the state file is gone.
 * `tracks` and `srt` run entirely on the phone and need no API credentials.
 */

import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const COMMANDS = new Set(["tracks", "srt", "import", "resume", "status", "cancel"]);
const MAX_SOURCE_BYTES = 64 * 1024 * 1024 * 1024;
const MAX_SUBTITLE_BYTES = 10 * 1024 * 1024;
const MAX_FRAME_BYTES = 8 * 1024 * 1024;
const MAX_SOURCE_WIDTH = 1_920;
const MAX_SOURCE_HEIGHT = 1_080;
const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);
const FORCED_TITLE_PATTERN = /\b(forced|signs?|songs?)\b/i;
const SRT_TIMESTAMP_LINE = /^\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[,.]\d{1,3})(?:\s+.*)?$/;
const TEXT_SUBTITLE_CODECS = new Set([
  "subrip",
  "srt",
  "ass",
  "ssa",
  "mov_text",
  "webvtt",
  "text",
]);

let CURRENT = {};

const HELP = `WordKeep Termux video importer

Usage:
  node termux-video-import.mjs tracks <video> [--json]
  node termux-video-import.mjs srt <video> [--out-dir <dir>] [--json]
  node termux-video-import.mjs import <video> [options]
  node termux-video-import.mjs resume [video] [options]
  node termux-video-import.mjs status [video] [options]
  node termux-video-import.mjs cancel [video] [options]

Options:
  --import <id>        Import id for resume/status/cancel when no state exists
  --api-base <url>     API origin (env WORDKEEP_API_BASE)
  --api-key <token>    API key (env WORDKEEP_API_KEY)
  --device-name <name> Label stored on the server (default: hostname)
  --session <uuid>     Put frames in a Session (default: Inbox)
  --title <text>       Source title shown on the frames
  --srt <file>         Use an external SRT instead of an embedded track
  --track <index>      Subtitle stream index to extract
  --offset-ms <n>      Shift subtitle timings by n milliseconds
  --hardsub            Video already has burned-in subtitles (same as --no-burn)
  --no-burn            Do not burn subtitles onto the frames
  --pace-ms <n>        Pause between frames (default: 250)
  --state-dir <dir>    Where resume state is stored
  --fresh              Start a new import even if one is saved
  --no-retry           With resume: leave failed cues alone
  --remove-frames      With cancel: also delete the frames already uploaded
  --out-dir <dir>      With srt: write .srt files here (default: next to the video)
  --json               With tracks/srt: print machine-readable JSON
  -h, --help           Show this help

tracks and srt need no API credentials. tracks probes the film and reports the
cue count, first cue, and last cue for every text subtitle track, then
recommends the best full track. srt extracts every text subtitle track into its
own .srt file, skips image-based tracks, and reports which SRT has the most
cues so you can import the video with the SRT file option.

Create-time options (--session, --srt, --track, --offset-ms, --hardsub,
--no-burn, and --title) apply only when a new import is created. resume uses
the settings already stored on the server.

Environment:
  WORDKEEP_API_BASE, WORDKEEP_API_KEY, WORDKEEP_DEVICE_NAME, WORDKEEP_STATE_DIR
`;

main().catch((error) => {
  console.error(`\nError: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "api-base": { type: "string" },
      "api-key": { type: "string" },
      "device-name": { type: "string" },
      session: { type: "string" },
      title: { type: "string" },
      srt: { type: "string" },
      track: { type: "string" },
      "offset-ms": { type: "string" },
      "no-burn": { type: "boolean" },
      hardsub: { type: "boolean" },
      "pace-ms": { type: "string" },
      "state-dir": { type: "string" },
      import: { type: "string" },
      fresh: { type: "boolean" },
      "no-retry": { type: "boolean" },
      "remove-frames": { type: "boolean" },
      "out-dir": { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  const [command, videoArgument] = positionals;
  if (!command || !COMMANDS.has(command)) {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }

  if (command === "tracks") {
    if (!videoArgument) {
      throw new Error("Usage: node termux-video-import.mjs tracks <video>");
    }
    await runTracks(resolve(videoArgument), { json: Boolean(values.json) });
    return;
  }

  if (command === "srt") {
    if (!videoArgument) {
      throw new Error("Usage: node termux-video-import.mjs srt <video> [--out-dir <dir>]");
    }
    await runSrtExtraction(resolve(videoArgument), {
      outDir: values["out-dir"] ? resolve(values["out-dir"]) : undefined,
      json: Boolean(values.json),
    });
    return;
  }

  const options = readOptions(values);
  CURRENT = options;
  const stateDir = options.stateDir;

  if (command === "status" || command === "cancel") {
    const videoPath = videoArgument ? resolve(videoArgument) : null;
    const importId = await resolveImportId({ videoPath, explicitId: values.import, stateDir });
    const record = (await api(`/${importId}`)).import;

    if (command === "status") {
      printSummary(record);
      if (record.failedCues > 0) await printFailures(importId);
      return;
    }

    const canceled = (await api(`/${importId}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ removeFrames: Boolean(values["remove-frames"]) }),
    })).import;
    printSummary(canceled);
    return;
  }

  if (!videoArgument) {
    throw new Error(`Usage: node termux-video-import.mjs ${command} <video>`);
  }
  const videoPath = resolve(videoArgument);

  if (command === "import") {
    await runImport(videoPath, options);
    return;
  }

  const explicitId = values.import;
  if (!explicitId) {
    const saved = await loadState(videoPath, stateDir);
    if (!saved) {
      throw new Error(
        "No saved import for this video. Run `import` first, or pass --import <id>.",
      );
    }
  }
  await runResume(videoPath, options, explicitId);
}

function readOptions(values) {
  const apiBase = (values["api-base"] ?? process.env.WORDKEEP_API_BASE ?? "").trim();
  if (!apiBase) throw new Error("WORDKEEP_API_BASE is required (or pass --api-base).");

  const apiKey = (values["api-key"] ?? process.env.WORDKEEP_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("WORDKEEP_API_KEY is required (or pass --api-key).");

  const deviceName = (
    values["device-name"]
    ?? process.env.WORDKEEP_DEVICE_NAME
    ?? hostname()
    ?? "Android"
  ).trim();
  if (!deviceName) throw new Error("The device name cannot be empty.");
  if (deviceName.length > 100) throw new Error("The device name must be 100 characters or fewer.");

  const offsetMs = integerOption(values["offset-ms"], "offset-ms", 0);
  if (offsetMs < -3_600_000 || offsetMs > 3_600_000) {
    throw new Error("--offset-ms must be between -3600000 and 3600000.");
  }

  const paceMs = integerOption(values["pace-ms"], "pace-ms", 250);
  if (paceMs < 0 || paceMs > 60_000) throw new Error("--pace-ms must be between 0 and 60000.");

  const track = values.track === undefined ? undefined : integerOption(values.track, "track");
  if (track !== undefined && track < 0) throw new Error("--track must be zero or greater.");

  const title = values.title?.trim();
  if (title && title.length > 500) throw new Error("--title must be 500 characters or fewer.");

  const session = values.session?.trim();
  if (session && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session)) {
    throw new Error("--session must be a UUID.");
  }

  return {
    apiBase: apiBase.replace(/\/+$/, ""),
    apiKey,
    deviceName,
    offsetMs,
    paceMs,
    track,
    title,
    session,
    srt: values.srt ? resolve(values.srt) : undefined,
    burnSubtitle: !(values["no-burn"] || values.hardsub),
    stateDir: resolve(values["state-dir"] ?? process.env.WORDKEEP_STATE_DIR ?? join(homedir(), ".wordkeep", "video-imports")),
    noRetry: Boolean(values["no-retry"]),
    fresh: Boolean(values.fresh),
  };
}

function integerOption(value, name, fallback) {
  if (value === undefined) {
    if (fallback !== undefined) return fallback;
    throw new Error(`--${name} is required.`);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new Error(`--${name} must be an integer.`);
  return parsed;
}

async function runImport(videoPath, options) {
  const info = await stat(videoPath).catch(() => null);
  if (!info?.isFile()) throw new Error(`Video not found: ${videoPath}`);
  if (info.size > MAX_SOURCE_BYTES) throw new Error("The video is larger than 64 GB.");
  if (info.size === 0) throw new Error("The video file is empty.");

  if (!options.fresh) {
    const saved = await loadState(videoPath, options.stateDir);
    if (saved) {
      const existing = await fetchImportOrNull(saved.importId);
      if (existing) {
        const resumed = await prepareExisting(existing, options);
        if (resumed) {
          await processImport(resumed, videoPath, options);
          return;
        }
        return;
      }
      // The server no longer knows this import; fall through and create one.
    }
  }

  const probe = await probeVideo(videoPath);
  ensureSupportedVideo(probe);

  const subtitles = await readSubtitles(videoPath, probe, options);
  const clientRequestId = clientRequestIdFor(videoPath, info, options);

  console.log(`Probed ${probe.width}x${probe.height} ${probe.videoCodec}, ${formatDuration(probe.durationMs)}.`);
  printSubtitlePreview(subtitles, probe, options);
  console.log(`Uploading subtitles and creating the import...`);

  const form = new FormData();
  form.set("clientRequestId", clientRequestId);
  form.set("filename", basename(videoPath));
  form.set("sourceSizeBytes", String(info.size));
  form.set("deviceName", options.deviceName);
  form.set("offsetMs", String(options.offsetMs));
  if (!options.burnSubtitle) form.set("burnSubtitle", "false");
  if (options.session) form.set("captureSessionId", options.session);
  if (options.title) form.set("sourceTitle", options.title);
  if (subtitles.track) {
    form.set("subtitleTrackIndex", String(subtitles.track.index));
    if (subtitles.track.language) form.set("subtitleLanguage", subtitles.track.language);
  }
  form.append("srt", new Blob([subtitles.bytes], { type: "application/x-subrip" }), subtitles.filename);

  const created = (await withRetry(
    () => api("", { method: "POST", body: form, timeoutMs: 120_000 }),
    3,
  )).import;

  await saveState(videoPath, {
    importId: created.id,
    clientRequestId,
    videoPath,
    videoSize: info.size,
    deviceName: options.deviceName,
    subtitleTrackIndex: subtitles.track?.index ?? null,
    subtitleLanguage: subtitles.track?.language ?? null,
    burnSubtitle: options.burnSubtitle,
    createdAt: new Date().toISOString(),
  }, options.stateDir);

  await processImport(created, videoPath, options);
}

async function runTracks(videoPath, { json }) {
  const info = await stat(videoPath).catch(() => null);
  if (!info?.isFile()) throw new Error(`Video not found: ${videoPath}`);

  const probe = await probeVideo(videoPath);
  const tracks = [];
  for (const track of probe.subtitleTracks) {
    const entry = {
      ...track,
      forcedLike: isForcedLike(track),
      cueCount: null,
      firstStartMs: null,
      lastStartMs: null,
      error: null,
    };
    if (track.textBased) {
      try {
        const text = await extractSubtitleText(videoPath, track.index);
        const summary = summarizeSubtitleText(text);
        entry.cueCount = summary.cueCount;
        entry.firstStartMs = summary.firstStartMs;
        entry.lastStartMs = summary.lastStartMs;
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error);
      }
    }
    tracks.push(entry);
  }

  const recommended = pickSubtitleTrack(probe);
  const fullest = tracks
    .filter((track) => track.textBased && !track.forcedLike && (track.cueCount ?? 0) > 0)
    .sort((left, right) => (right.cueCount ?? 0) - (left.cueCount ?? 0) || left.index - right.index)[0] ?? null;

  if (json) {
    console.log(JSON.stringify({
      file: basename(videoPath),
      durationMs: probe.durationMs,
      width: probe.width,
      height: probe.height,
      videoCodec: probe.videoCodec,
      isHdr: probe.isHdr,
      recommendedTrackIndex: recommended?.index ?? null,
      fullestTrackIndex: fullest?.index ?? null,
      tracks,
    }, null, 2));
    return;
  }

  console.log(`Film:     ${basename(videoPath)}`);
  console.log(
    `Duration: ${formatTime(probe.durationMs)} · ${probe.width}x${probe.height} ${probe.videoCodec}`
    + (probe.isHdr ? " · HDR" : ""),
  );
  console.log("");

  if (probe.subtitleTracks.length === 0) {
    console.log("No subtitle tracks were found. Pass --srt <file> with a full subtitle file.");
    return;
  }

  console.log("Subtitle tracks:");
  for (const track of tracks) {
    const flags = [
      track.textBased ? "text" : "image",
      track.default ? "default" : null,
      track.forced ? "forced" : null,
      track.forcedLike && !track.forced ? "forced title" : null,
    ].filter(Boolean).join(", ");
    console.log(
      `  [${track.index}] ${track.language ?? "unknown"} · ${track.codec}`
      + (track.title ? ` · "${track.title}"` : "")
      + ` · ${flags}`,
    );

    if (!track.textBased) {
      console.log("      image-based; use --srt <file>");
    } else if (track.error) {
      console.log(`      could not read: ${track.error}`);
    } else if ((track.cueCount ?? 0) === 0) {
      console.log("      no usable cues");
    } else {
      const warning = track.forcedLike || isSparseSubtitle(track, probe.durationMs)
        ? "  ⚠ sparse/partial"
        : "";
      console.log(
        `      ${formatCueCount(track.cueCount)} cues · ${formatTime(track.firstStartMs)} → ${formatTime(track.lastStartMs)}${warning}`,
      );
    }
  }

  console.log("");
  if (recommended) {
    const recommendedSummary = tracks.find((track) => track.index === recommended.index);
    console.log(
      `Recommended: track ${recommended.index}`
      + (recommended.language ? ` · ${recommended.language}` : "")
      + (recommended.title ? ` · "${recommended.title}"` : "")
      + (recommendedSummary?.cueCount ? ` · ${formatCueCount(recommendedSummary.cueCount)} cues` : ""),
    );
    if (fullest && fullest.index !== recommended.index && (fullest.cueCount ?? 0) > (recommendedSummary?.cueCount ?? 0)) {
      console.log(
        `Fuller track: track ${fullest.index} · ${formatCueCount(fullest.cueCount)} cues. `
        + `Use --track ${fullest.index} if track ${recommended.index} is incomplete.`,
      );
    }
    console.log(`  node termux-video-import.mjs import "${basename(videoPath)}" --track ${recommended.index}`);
  } else {
    console.log("No full text track was found; only forced or partial tracks are available.");
    console.log("Use --srt <file> with a full subtitle file, or pass --track <index> to use a forced track anyway.");
  }
}

async function runSrtExtraction(videoPath, { outDir, json }) {
  const info = await stat(videoPath).catch(() => null);
  if (!info?.isFile()) throw new Error(`Video not found: ${videoPath}`);

  const probe = await probeVideo(videoPath);
  const directory = outDir ?? dirname(videoPath);
  await mkdir(directory, { recursive: true });
  const base = safeFilePart(basename(videoPath).replace(/\.[^.]+$/, ""), "film");
  const tracks = [];
  let extracted = 0;

  for (const track of probe.subtitleTracks) {
    const entry = {
      ...track,
      forcedLike: isForcedLike(track),
      status: "skipped",
      filename: null,
      path: null,
      cueCount: null,
      firstStartMs: null,
      lastStartMs: null,
      message: null,
    };
    if (!track.textBased) {
      entry.message = "Image-based subtitle track; skipped.";
      tracks.push(entry);
      continue;
    }
    try {
      const text = await extractSubtitleText(videoPath, track.index);
      const summary = summarizeSubtitleText(text);
      if (summary.cueCount === 0) throw new Error("No usable cues were found.");
      const language = safeFilePart(track.language ?? "", "und").toLowerCase();
      const filename = `${base}.track${track.index}.${language}.srt`;
      const outputPath = join(directory, filename);
      await writeFile(outputPath, text, "utf8");
      entry.status = "extracted";
      entry.filename = filename;
      entry.path = outputPath;
      entry.cueCount = summary.cueCount;
      entry.firstStartMs = summary.firstStartMs;
      entry.lastStartMs = summary.lastStartMs;
      extracted += 1;
    } catch (error) {
      entry.status = "failed";
      entry.message = error instanceof Error ? error.message : String(error);
    }
    tracks.push(entry);
  }

  const fullest = tracks
    .filter((track) => track.status === "extracted")
    .sort((left, right) => (right.cueCount ?? 0) - (left.cueCount ?? 0) || left.index - right.index)[0] ?? null;

  if (json) {
    console.log(JSON.stringify({
      file: basename(videoPath),
      outDir: directory,
      extracted,
      fullestTrackIndex: fullest?.index ?? null,
      tracks,
    }, null, 2));
    return;
  }

  console.log(`Film: ${basename(videoPath)}`);
  console.log(`Out:  ${directory}`);
  console.log("");

  if (probe.subtitleTracks.length === 0) {
    console.log("No subtitle tracks were found.");
    return;
  }

  console.log("Subtitle tracks:");
  for (const track of tracks) {
    const flags = [
      track.textBased ? "text" : "image",
      track.default ? "default" : null,
      track.forced ? "forced" : null,
      track.forcedLike && !track.forced ? "forced title" : null,
    ].filter(Boolean).join(", ");
    console.log(
      `  [${track.index}] ${track.language ?? "unknown"} · ${track.codec}`
      + (track.title ? ` · "${track.title}"` : "")
      + ` · ${flags}`,
    );

    if (track.status === "extracted") {
      const warning = track.forcedLike || isSparseSubtitle(track, probe.durationMs)
        ? "  ⚠ sparse/partial"
        : "";
      console.log(
        `      ${formatCueLabel(track.cueCount)} · ${formatTime(track.firstStartMs)} → ${formatTime(track.lastStartMs)}${warning}`
        + ` → ${track.filename}`,
      );
    } else if (track.status === "failed") {
      console.log(`      could not extract: ${track.message}`);
    } else {
      console.log(`      skipped: ${track.message ?? "not a text subtitle track"}`);
    }
  }

  console.log("");
  if (extracted === 0) {
    console.log("No SRT files were written.");
    return;
  }
  console.log(`Wrote ${extracted} SRT file${extracted === 1 ? "" : "s"} to ${directory}.`);
  if (fullest) {
    console.log(`Longest: track ${fullest.index} · ${formatCueLabel(fullest.cueCount)} → ${fullest.path}`);
  }
  console.log("Next: choose SRT file in WordKeep and pick the SRT you want.");
}

function safeFilePart(value, fallback) {
  const cleaned = value
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .trim();
  return cleaned || fallback;
}

async function runResume(videoPath, options, explicitId) {
  const saved = await loadState(videoPath, options.stateDir);
  const importId = explicitId ?? saved?.importId;
  if (!importId) throw new Error("No import id to resume.");

  const record = (await api(`/${importId}`)).import;
  const resumed = await prepareExisting(record, options);
  if (!resumed) return;

  const info = await stat(videoPath).catch(() => null);
  if (!info?.isFile()) throw new Error(`Video not found: ${videoPath}`);

  await saveState(videoPath, {
    importId,
    clientRequestId: saved?.clientRequestId ?? record.clientRequestId ?? "",
    videoPath,
    videoSize: info.size,
    deviceName: options.deviceName,
    createdAt: saved?.createdAt ?? new Date().toISOString(),
  }, options.stateDir);

  await processImport(resumed, videoPath, options);
}

/**
 * Turns an existing import into something runnable. Returns null when there is
 * nothing left to do.
 */
async function prepareExisting(record, options) {
  if (record.status === "canceled") {
    console.log("This import was canceled. Run `import --fresh` to start over.");
    return null;
  }

  if (record.status === "completed" && record.failedCues === 0) {
    printSummary(record);
    console.log("Nothing left to do.");
    return null;
  }

  if (record.status === "failed" && record.failedCues === 0) {
    printSummary(record);
    console.log("This import failed before any cue ran. Run `import --fresh` to start over.");
    return null;
  }

  if (record.status === "failed" || (record.status === "completed" && record.failedCues > 0)) {
    if (options.noRetry) {
      printSummary(record);
      console.log("Failed cues were left alone (--no-retry).");
      return null;
    }
    const failures = record.failedCues;
    const retried = (await api(`/${record.id}/retry`, { method: "POST" })).import;
    console.log(`Retrying ${failures} failed cue(s)...`);
    return retried;
  }

  return record;
}

async function processImport(record, videoPath, options) {
  let current = record;
  if (current.status === "queued" || current.status === "preparing") {
    current = (await api(`/${current.id}/start`, { method: "POST" })).import;
  }
  if (current.status !== "processing" && current.status !== "completed") {
    throw new Error(`This import is ${current.status}; it cannot be processed.`);
  }

  acquireWakeLock();
  try {
    while (true) {
      const page = await api(`/${current.id}/cues?status=pending&limit=50`);
      if (page.cues.length === 0) break;

      for (const cue of page.cues) {
        const outcome = await processCue(current, cue, videoPath);
        if (outcome !== "duplicate") {
          console.log(`  [${cue.position + 1}] ${outcome}`);
        }
        if (options.paceMs > 0) await sleep(options.paceMs);
      }

      const latest = (await api(`/${current.id}`)).import;
      current = latest;
      console.log(
        `Progress: ${latest.processedCues}/${latest.totalCues} frames`
        + (latest.failedCues > 0 ? `, ${latest.failedCues} failed` : ""),
      );
    }

    const completed = (await api(`/${current.id}/complete`, { method: "POST" })).import;
    printSummary(completed);
    if (completed.failedCues > 0) {
      console.log(`\n${completed.failedCues} cue(s) failed. Run \`resume\` to retry them.`);
    }
  } finally {
    releaseWakeLock();
  }
}

async function processCue(record, cue, videoPath) {
  let frame;
  try {
    frame = await extractFrame(videoPath, cue.sampleTimeMs);
  } catch (firstError) {
    // Same second chance the server worker gives a bad seek.
    const retryMs = Math.min(cue.endMs - 50, cue.sampleTimeMs + 150);
    if (retryMs > cue.sampleTimeMs) {
      try {
        frame = await extractFrame(videoPath, retryMs);
      } catch {
        // Report the first error below; it describes the cue start.
      }
    }
    if (!frame) {
      await reportFailure(record.id, cue, firstError);
      return "failed";
    }
  }

  const result = await withRetry(
    () => api(`/${record.id}/cues/${cue.id}/frame`, {
      method: "POST",
      headers: { "content-type": "image/webp" },
      body: new Blob([frame], { type: "image/webp" }),
      timeoutMs: 60_000,
    }),
    3,
  );
  return result.status;
}

async function reportFailure(importId, cue, error) {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2_000)
    || "Frame extraction failed.";
  console.warn(`  [${cue.position + 1}] failed: ${message}`);
  await api(`/${importId}/cues/${cue.id}/fail`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

async function probeVideo(videoPath) {
  const { stdout } = await run(ffprobePath(), [
    "-v", "error",
    "-show_entries",
    "format=duration:stream=index,codec_type,codec_name,width,height,pix_fmt,color_transfer,color_primaries:stream_tags=language,title:stream_disposition=default,forced",
    "-of", "json",
    videoPath,
  ], { timeoutMs: 15_000, maxBytes: 8 * 1024 * 1024 });

  const parsed = JSON.parse(stdout.toString("utf8"));
  const streams = parsed.streams ?? [];
  const videoStream = streams.find((stream) => stream.codec_type === "video" && stream.codec_name !== "mjpeg")
    ?? streams.find((stream) => stream.codec_type === "video");
  if (!videoStream) throw new Error("The file has no video stream.");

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
    isHdr: (colorTransfer !== null && HDR_TRANSFERS.has(colorTransfer)) || colorPrimaries === "bt2020",
    subtitleTracks: streams
      .filter((stream) => stream.codec_type === "subtitle" && typeof stream.index === "number")
      .map((stream) => {
        const codec = (stream.codec_name ?? "unknown").toLowerCase();
        return {
          index: stream.index,
          codec,
          language: stream.tags?.language?.trim() || null,
          title: stream.tags?.title?.trim() || null,
          textBased: TEXT_SUBTITLE_CODECS.has(codec),
          forced: stream.disposition?.forced === 1,
          default: stream.disposition?.default === 1,
        };
      }),
  };
}

function ensureSupportedVideo(probe) {
  if (probe.isHdr) throw new Error("HDR video is not supported yet.");
  if (probe.width > MAX_SOURCE_WIDTH || probe.height > MAX_SOURCE_HEIGHT) {
    throw new Error(`${probe.width}x${probe.height} exceeds the 1080p limit.`);
  }
}

async function readSubtitles(videoPath, probe, options) {
  if (options.srt) {
    const bytes = await readFile(options.srt).catch(() => null);
    if (!bytes) throw new Error(`Subtitle file not found: ${options.srt}`);
    if (bytes.byteLength === 0) throw new Error("The subtitle file is empty.");
    if (bytes.byteLength > MAX_SUBTITLE_BYTES) throw new Error("The subtitle file is larger than 10 MB.");
    const summary = summarizeSubtitleText(bytes.toString("utf8"));
    if (summary.cueCount === 0) throw new Error("The subtitle file has no usable cues.");
    return {
      bytes,
      filename: basename(options.srt),
      track: null,
      summary,
    };
  }

  const track = pickSubtitleTrack(probe, options.track);
  if (!track) {
    const forcedOnly = probe.subtitleTracks.some(
      (candidate) => candidate.textBased && isForcedLike(candidate),
    );
    throw new Error(
      options.track === undefined
        ? forcedOnly
          ? "Only forced or partial subtitle tracks were found. Run `tracks` to compare, pass --track <index> to use one anyway, or pass --srt <file> for full subtitles."
          : "No text subtitle track was found. Pass --srt <file>."
        : `Subtitle track ${options.track} was not found. Run \`tracks\` to list them.`,
    );
  }
  if (!track.textBased) {
    throw new Error(`Track ${track.index} is ${track.codec}; pass --srt <file> instead.`);
  }

  const text = await extractSubtitleText(videoPath, track.index);
  const summary = summarizeSubtitleText(text);
  if (summary.cueCount === 0) {
    throw new Error(`Subtitle track ${track.index} produced no usable cues. Pass --srt <file>.`);
  }

  return {
    bytes: Buffer.from(text, "utf8"),
    filename: `${basename(videoPath).replace(/\.[^.]+$/, "")}.srt`,
    track,
    summary,
  };
}

async function extractSubtitleText(videoPath, trackIndex) {
  const { stdout } = await run(ffmpegPath(), [
    "-v", "error",
    "-i", videoPath,
    "-map", `0:${trackIndex}`,
    "-c:s", "srt",
    "-f", "srt",
    "pipe:1",
  ], { timeoutMs: 120_000, maxBytes: 12 * 1024 * 1024 });

  const text = stdout.toString("utf8").replace(/^\uFEFF/, "");
  if (!text.trim()) throw new Error(`Subtitle track ${trackIndex} produced no text.`);
  return text;
}

function pickSubtitleTrack(probe, requestedIndex) {
  if (requestedIndex !== undefined) {
    return probe.subtitleTracks.find((track) => track.index === requestedIndex) ?? null;
  }

  const candidates = probe.subtitleTracks.filter(
    (track) => track.textBased && !isForcedLike(track),
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => {
    const score = trackPreferenceScore(right) - trackPreferenceScore(left);
    return score !== 0 ? score : left.index - right.index;
  })[0] ?? null;
}

function trackPreferenceScore(track) {
  return (isEnglishTrack(track) ? 4 : 0) + (track.default ? 2 : 0);
}

function isEnglishTrack(track) {
  const language = track.language?.trim().toLowerCase();
  if (!language) return false;
  return language === "en"
    || language === "eng"
    || language === "english"
    || language.startsWith("en-")
    || language.startsWith("en_");
}

function isForcedLike(track) {
  return track.forced || (track.title !== null && FORCED_TITLE_PATTERN.test(track.title));
}

function isSparseSubtitle(summary, durationMs) {
  if (summary.cueCount === 0) return true;
  if (summary.cueCount < 10) return true;
  const durationMinutes = durationMs / 60_000;
  if (durationMinutes < 20) return false;
  if (summary.cueCount < durationMinutes) return true;
  if (summary.firstStartMs !== null && summary.firstStartMs > 5 * 60_000) return true;
  if (summary.lastStartMs !== null && summary.lastStartMs < durationMs - 10 * 60_000) return true;
  return false;
}

function summarizeSubtitleText(content) {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  let cueCount = 0;
  let firstStartMs = null;
  let lastStartMs = null;

  for (const block of blocks) {
    if (!block.trim()) continue;
    const lines = block.split("\n");
    const timestampIndex = lines.findIndex((line) => SRT_TIMESTAMP_LINE.test(line));
    if (timestampIndex < 0) continue;
    const match = SRT_TIMESTAMP_LINE.exec(lines[timestampIndex]);
    if (!match) continue;
    const startMs = parseSrtTimestamp(match[1]);
    const endMs = parseSrtTimestamp(match[2]);
    if (startMs === null || endMs === null || endMs < startMs) continue;

    const text = lines.slice(timestampIndex + 1).join("\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-zA-Z][^>]*>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    cueCount += 1;
    if (firstStartMs === null || startMs < firstStartMs) firstStartMs = startMs;
    if (lastStartMs === null || startMs > lastStartMs) lastStartMs = startMs;
  }

  return { cueCount, firstStartMs, lastStartMs };
}

function parseSrtTimestamp(value) {
  const match = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = Number(match[4].padEnd(3, "0"));
  return ((hours * 60 + minutes) * 60 + seconds) * 1_000 + fraction;
}

/**
 * Mirrors extractFramePng in the API: a fast seek two seconds before the cue,
 * then a fine seek into the keyframe. The output is WebP so the phone only
 * uploads a small file.
 */
async function extractFrame(videoPath, timeMs) {
  const sampleMs = Math.max(0, Math.round(timeMs));
  const fastSeekMs = Math.max(0, sampleMs - 2_000);
  const fineSeekMs = sampleMs - fastSeekMs;
  const { stdout } = await run(ffmpegPath(), [
    "-hide_banner",
    "-loglevel", "error",
    "-ss", seconds(fastSeekMs),
    "-i", videoPath,
    "-ss", seconds(fineSeekMs),
    "-map", "0:v:0",
    "-frames:v", "1",
    "-an",
    "-sn",
    "-dn",
    "-threads", "1",
    "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease",
    "-f", "image2pipe",
    "-vcodec", "libwebp",
    "-quality", "90",
    "-compression_level", "4",
    "pipe:1",
  ], { timeoutMs: 30_000, maxBytes: MAX_FRAME_BYTES });

  if (stdout.byteLength === 0) throw new Error("ffmpeg returned an empty frame.");
  return stdout;
}

async function api(path, options = {}) {
  const response = await fetch(`${apiBase()}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "x-api-key": apiKey(),
      ...(options.headers ?? {}),
    },
    body: options.body,
    signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
  }).catch((error) => {
    throw new Error(`Cannot reach ${apiBase()}: ${error.message}`);
  });

  if (!response.ok) {
    let detail = null;
    try {
      detail = await response.json();
    } catch {
      // Non-JSON error bodies are still reported by status.
    }
    const code = detail?.error?.code ?? "";
    const message = detail?.error?.message ?? response.statusText;
    const error = new Error(
      `${options.method ?? "GET"} ${path} failed (${response.status}${code ? ` ${code}` : ""}): ${message}`,
    );
    error.status = response.status;
    error.code = code;
    throw error;
  }

  if (response.status === 204) return null;
  return await response.json();
}

function apiBase() {
  return `${CURRENT.apiBase}/api/v1/remote/video-imports`;
}

function apiKey() {
  return CURRENT.apiKey;
}

async function fetchImportOrNull(importId) {
  try {
    return (await api(`/${importId}`)).import;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

async function resolveImportId({ videoPath, explicitId, stateDir }) {
  if (explicitId) return explicitId;
  if (!videoPath) throw new Error("Pass a video path or --import <id>.");
  const saved = await loadState(videoPath, stateDir);
  if (!saved) {
    throw new Error("No saved import for this video. Pass --import <id>.");
  }
  return saved.importId;
}

async function printFailures(importId) {
  const page = await api(`/${importId}/cues?status=failed&limit=10`);
  for (const cue of page.cues) {
    console.log(`  #${cue.position + 1} ${formatTime(cue.startMs)}  ${cue.errorMessage ?? "unknown error"}`);
  }
  if (page.nextPosition !== null) console.log("  ... more failed cues");
}

function printSubtitlePreview(subtitles, probe, options) {
  const { track, summary } = subtitles;
  if (track) {
    console.log(
      `Subtitle: track ${track.index} · ${track.language ?? "unknown"}`
      + (track.title ? ` · "${track.title}"` : "")
      + ` · ${formatCueCount(summary.cueCount)} cues`
      + ` · ${formatTime(summary.firstStartMs)} → ${formatTime(summary.lastStartMs)}`,
    );
  } else {
    console.log(
      `Subtitle: ${subtitles.filename} · ${formatCueCount(summary.cueCount)} cues`
      + ` · ${formatTime(summary.firstStartMs)} → ${formatTime(summary.lastStartMs)}`,
    );
  }

  if (!options.burnSubtitle) {
    console.log("Hardsub mode: the subtitle supplies cue timings only and is not burned again.");
  }

  if (track && isForcedLike(track)) {
    console.warn("⚠ This track looks forced/partial. It usually covers only signs and foreign dialogue.");
    console.warn("  Run `tracks` to compare cue counts, or pass --track <index> with a fuller track.");
  } else if (isSparseSubtitle(summary, probe.durationMs)) {
    console.warn("⚠ This subtitle looks sparse or starts late. Run `tracks` to compare tracks, or pass --srt <file>.");
  }
}

function printSummary(record) {
  console.log("");
  console.log(`Import ${record.id}`);
  console.log(`  Film:     ${record.sourceFilename}`);
  console.log(`  Status:   ${record.status}`);
  console.log(
    `  Frames:   ${record.processedCues}/${record.totalCues}`
    + (record.failedCues > 0 ? ` (${record.failedCues} failed)` : ""),
  );
  const subtitle = describeSubtitle(record);
  if (subtitle) console.log(`  Subtitle: ${subtitle}`);
  console.log(`  Burn:     ${record.burnSubtitle ? "on" : "off (hardsub)"}`);
  if (record.offsetMs) console.log(`  Offset:   ${record.offsetMs} ms`);
  console.log(`  Session:  ${record.captureSessionId ?? "Inbox"}`);
  console.log(`  Device:   ${record.deviceName ?? "server"}`);
  if (record.errorMessage) console.log(`  Error:    ${record.errorMessage}`);
}

function describeSubtitle(record) {
  if (record.subtitleSource === "embedded") {
    return `track ${record.subtitleTrackIndex ?? "?"}`
      + (record.subtitleLanguage ? ` · ${record.subtitleLanguage}` : "")
      + (record.totalCues > 0 ? ` · ${formatCueCount(record.totalCues)} cues` : "");
  }
  if (record.subtitleFilename) {
    return record.subtitleFilename
      + (record.totalCues > 0 ? ` · ${formatCueCount(record.totalCues)} cues` : "");
  }
  return record.totalCues > 0 ? `${formatCueCount(record.totalCues)} cues` : null;
}

function formatCueCount(value) {
  return Number(value ?? 0).toLocaleString("en-US");
}

function formatCueLabel(value) {
  const count = Number(value ?? 0);
  return `${formatCueCount(count)} ${count === 1 ? "cue" : "cues"}`;
}

function formatTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const secondsPart = totalSeconds % 60;
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${secondsPart.toString().padStart(2, "0")}`;
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.round(milliseconds / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const secondsPart = totalSeconds % 60;
  return `${minutes}m ${secondsPart.toString().padStart(2, "0")}s`;
}

function clientRequestIdFor(videoPath, info, options) {
  const digest = createHash("sha256")
    .update(`${videoPath}\0${info.size}\0${info.mtimeMs}\0${options.deviceName}`)
    .digest("hex")
    .slice(0, 32);
  return options.fresh ? `fresh-${Date.now().toString(36)}-${digest}` : digest;
}

async function loadState(videoPath, stateDir) {
  try {
    const raw = await readFile(statePath(videoPath, stateDir), "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed.importId === "string" ? parsed : null;
  } catch {
    return null;
  }
}

async function saveState(videoPath, state, stateDir) {
  await mkdir(stateDir, { recursive: true });
  const target = statePath(videoPath, stateDir);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(state, null, 2), "utf8");
  await rename(temporary, target);
}

function statePath(videoPath, stateDir) {
  const digest = createHash("sha256").update(videoPath).digest("hex").slice(0, 20);
  return join(stateDir, `${digest}.json`);
}

function acquireWakeLock() {
  try {
    const child = spawn("termux-wake-lock", [], { stdio: "ignore" });
    child.on("error", () => {});
  } catch {
    // Not running in Termux; the screen may sleep, which is fine.
  }
}

function releaseWakeLock() {
  try {
    const child = spawn("termux-wake-unlock", [], { stdio: "ignore" });
    child.on("error", () => {});
  } catch {
    // Ignore.
  }
}

function run(command, args, options = {}) {
  const { timeoutMs = 120_000, maxBytes = 16 * 1024 * 1024 } = options;
  return new Promise((resolvePromise, rejectPromise) => {
    let child;
    try {
      child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      rejectPromise(error);
      return;
    }

    const stdout = [];
    let stdoutBytes = 0;
    let stderr = "";
    let settled = false;

    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) rejectPromise(error);
      else resolvePromise(result);
    };

    const timer = setTimeout(() => {
      finish(new Error(`${command} timed out after ${Math.round(timeoutMs / 1_000)}s.`));
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      if (settled) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxBytes) {
        finish(new Error(`${command} produced more than ${Math.round(maxBytes / 1024 / 1024)} MB.`));
        child.kill("SIGKILL");
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 8_000) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code, signal) => {
      if (settled) return;
      const detail = stderr.trim();
      if (code !== 0) {
        finish(new Error(
          `${command} exited with ${signal ?? `code ${code}`}`
          + (detail ? `: ${detail.slice(0, 2_000)}` : ""),
        ));
        return;
      }
      finish(null, { stdout: Buffer.concat(stdout), stderr: detail });
    });
  });
}

async function withRetry(action, attempts) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      const retryable = !error.status || error.status >= 500;
      if (attempt === attempts || !retryable) throw error;
      await sleep(1_000 * attempt);
    }
  }
  throw lastError;
}

function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

function seconds(milliseconds) {
  return (Math.max(0, milliseconds) / 1_000).toFixed(3);
}

function ffmpegPath() {
  return process.env.FFMPEG_PATH?.trim() || "ffmpeg";
}

function ffprobePath() {
  return process.env.FFPROBE_PATH?.trim() || "ffprobe";
}
