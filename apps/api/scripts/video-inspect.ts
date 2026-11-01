import { basename, resolve } from "node:path";
import { parseSrtDocument } from "../src/modules/subtitle-imports/subtitle-parser";
import {
  extractSubtitleTrack,
  pickSubtitleTrack,
  probeVideo,
} from "../src/modules/video-imports/video-frame-extractor";
import { formatTimecode } from "../src/modules/video-imports/video-subtitle";

function usage(): never {
  console.log(`Usage: bun run video:inspect --file <video> [--track <stream-index>] [--json]

Prints the video metadata and subtitle tracks. With --track, also extracts the
track and reports its cue count and first/last cue.`);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const index = Bun.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Bun.argv[index + 1];
  if (!value || value.startsWith("--")) usage();
  return value;
}

const fileArgument = flagValue("--file");
if (!fileArgument) usage();
const filePath = resolve(fileArgument);
const trackRaw = flagValue("--track");
const requestedTrack = trackRaw === undefined ? undefined : Number(trackRaw);
if (requestedTrack !== undefined && (!Number.isInteger(requestedTrack) || requestedTrack < 0)) {
  console.error("--track must be a non-negative integer stream index.");
  usage();
}
const asJson = Bun.argv.includes("--json");

const probe = await probeVideo(filePath);
let extracted: { track: number; cueCount: number; first: string; last: string } | null = null;

if (requestedTrack !== undefined) {
  const track = pickSubtitleTrack(probe, requestedTrack);
  if (!track) throw new Error(`Subtitle track ${requestedTrack} was not found.`);
  if (!track.textBased) throw new Error(`Subtitle track ${track.index} is ${track.codec}, not a text track.`);
  const srt = await extractSubtitleTrack(filePath, track.index);
  const parsed = parseSrtDocument(srt);
  const first = parsed.cues[0];
  const last = parsed.cues.at(-1);
  extracted = {
    track: track.index,
    cueCount: parsed.cues.length,
    first: first ? formatTimecode(first.startMs) : "—",
    last: last ? formatTimecode(last.startMs) : "—",
  };
}

const report = {
  file: basename(filePath),
  durationMs: probe.durationMs,
  duration: formatTimecode(probe.durationMs),
  video: {
    codec: probe.videoCodec,
    width: probe.width,
    height: probe.height,
    pixFmt: probe.pixFmt,
    colorTransfer: probe.colorTransfer,
    colorPrimaries: probe.colorPrimaries,
    isHdr: probe.isHdr,
  },
  hasAudio: probe.hasAudio,
  subtitleTracks: probe.subtitleTracks,
  extracted,
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`File:      ${report.file}`);
  console.log(`Duration:  ${report.duration} (${probe.durationMs} ms)`);
  console.log(`Video:     ${probe.videoCodec} ${probe.width}x${probe.height} ${probe.pixFmt ?? ""} · HDR ${probe.isHdr ? "yes" : "no"}`);
  console.log(`Color:     transfer=${probe.colorTransfer ?? "—"} primaries=${probe.colorPrimaries ?? "—"}`);
  console.log(`Audio:     ${probe.hasAudio ? "yes" : "no"}`);
  console.log("Subtitles:");
  if (probe.subtitleTracks.length === 0) {
    console.log("  none");
  } else {
    for (const track of probe.subtitleTracks) {
      const flags = [
        track.textBased ? "text" : "image",
        track.default ? "default" : null,
        track.forced ? "forced" : null,
      ].filter(Boolean).join(" · ");
      console.log(`  [${track.index}] ${track.codec}${track.language ? ` · ${track.language}` : ""}${track.title ? ` · ${track.title}` : ""} · ${flags}`);
    }
  }
  if (extracted) {
    console.log(`Track ${extracted.track}: ${extracted.cueCount} cues · first ${extracted.first} · last ${extracted.last}`);
  }
}
