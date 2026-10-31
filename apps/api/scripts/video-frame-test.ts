import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSrtDocument } from "../src/modules/subtitle-imports/subtitle-parser";
import {
  extractFramePng,
  extractSubtitleTrack,
  pickSubtitleTrack,
  probeVideo,
} from "../src/modules/video-imports/video-frame-extractor";
import { renderVideoFrame } from "../src/modules/video-imports/video-frame-renderer";
import {
  applyCueOffset,
  formatTimecode,
  normalizeSubtitleText,
  sampleTimeMs,
  type VideoCue,
} from "../src/modules/video-imports/video-subtitle";

type FrameResult = {
  number: number;
  position: number;
  startMs: number;
  endMs: number;
  sampleMs: number;
  text: string;
  extractMs: number;
  renderMs: number;
  cleanMs: number;
  totalMs: number;
  bytes: number;
  cleanBytes: number;
  width: number;
  height: number;
  burnedFile: string;
  cleanFile: string;
  error: string | null;
};

const VALUE_FLAGS = new Set([
  "--file",
  "--srt",
  "--track",
  "--count",
  "--out",
  "--offset-ms",
  "--font",
  "--family",
  "--weight",
  "--max-dimension",
  "--quality",
]);
const BOOLEAN_FLAGS = new Set(["--no-burn", "--no-clean"]);

function usage(): never {
  console.log(`Usage: bun run video:frame-test --file <video> [options]

Options:
  --file <path>          Video file (required)
  --srt <path>           External SRT. If omitted, the embedded English track is used.
  --track <index>        Absolute ffprobe stream index for the subtitle track
  --count <n>            Number of frames to sample (default 20)
  --out <dir>            Output directory (default /tmp/wordkeep-frame-test)
  --offset-ms <n>        Subtitle sync offset (default 0)
  --font <path>          TTF font used to burn subtitles (default: bundled Roboto)
  --family <name>        Font family name (default Roboto)
  --weight <100-900>     Font weight (default 600)
  --max-dimension <px>   Maximum image dimension (default 1280)
  --quality <1-100>      WebP quality (default 80)
  --no-burn              Do not burn subtitles
  --no-clean             Do not write the clean comparison image`);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const index = Bun.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Bun.argv[index + 1];
  if (!value || value.startsWith("--")) usage();
  return value;
}

function integerFlag(name: string, fallback: number, minimum = 0): number {
  const raw = flagValue(name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum) {
    console.error(`${name} must be an integer of at least ${minimum}.`);
    usage();
  }
  return parsed;
}

for (let index = 2; index < Bun.argv.length; index += 1) {
  const argument = Bun.argv[index]!;
  if (VALUE_FLAGS.has(argument)) {
    const value = Bun.argv[index + 1];
    if (!value || value.startsWith("--")) {
      console.error(`${argument} requires a value.`);
      usage();
    }
    index += 1;
    continue;
  }
  if (BOOLEAN_FLAGS.has(argument)) continue;
  console.error(`Unknown argument: ${argument}`);
  usage();
}

const fileArgument = flagValue("--file");
if (!fileArgument) usage();
const filePath = resolve(fileArgument);
const outputDirectory = resolve(flagValue("--out") ?? "/tmp/wordkeep-frame-test");
const requestedCount = integerFlag("--count", 20, 1);
const offsetMs = integerFlag("--offset-ms", 0);
const maximumDimension = integerFlag("--max-dimension", 1_280, 320);
const quality = integerFlag("--quality", 80, 1);
const burnSubtitle = !Bun.argv.includes("--no-burn");
const writeClean = !Bun.argv.includes("--no-clean");
const bundledFont = fileURLToPath(new URL("../assets/fonts/Roboto-Variable.ttf", import.meta.url));
const fallbackFont = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
const fontPath = flagValue("--font")
  ?? Bun.env.VIDEO_FONT_PATH
  ?? (existsSync(bundledFont) ? bundledFont : fallbackFont);
const fontFamily = flagValue("--family") ?? "Roboto";
const fontWeight = flagValue("--weight") ?? "600";
if (!/^[1-9]00$/.test(fontWeight)) {
  console.error("--weight must be one of 100, 200, ... 900.");
  usage();
}
const requestedTrackRaw = flagValue("--track");
const requestedTrack = requestedTrackRaw === undefined ? undefined : Number(requestedTrackRaw);
if (requestedTrack !== undefined && (!Number.isInteger(requestedTrack) || requestedTrack < 0)) {
  console.error("--track must be a non-negative integer stream index.");
  usage();
}

const startedAt = performance.now();
const probe = await probeVideo(filePath);
const selectedTrack = pickSubtitleTrack(probe, requestedTrack);

let srtText: string;
let subtitleLabel: string;
const srtPath = flagValue("--srt");
if (srtPath) {
  srtText = await Bun.file(resolve(srtPath)).text();
  subtitleLabel = basename(resolve(srtPath));
} else {
  if (!selectedTrack) {
    throw new Error("No text subtitle track was found. Pass --srt with an external subtitle file.");
  }
  if (!selectedTrack.textBased) {
    throw new Error(`Subtitle track ${selectedTrack.index} is ${selectedTrack.codec}, not a text track.`);
  }
  srtText = await extractSubtitleTrack(filePath, selectedTrack.index);
  subtitleLabel = `#${selectedTrack.index} ${selectedTrack.codec}${selectedTrack.language ? ` (${selectedTrack.language})` : ""}`;
}

const parsed = parseSrtDocument(srtText);
if (parsed.cues.length === 0) throw new Error("The subtitle file contains no cues.");
const cues = applyCueOffset(parsed.cues, offsetMs);
if (cues.length === 0) throw new Error("No cues remain after applying the offset.");

const selectedCues = selectCues(cues, requestedCount);
await mkdir(resolve(outputDirectory, "burned"), { recursive: true });
await mkdir(resolve(outputDirectory, "clean"), { recursive: true });

console.log(`File: ${basename(filePath)}`);
console.log(`Subtitle: ${subtitleLabel} · ${cues.length} cues${offsetMs === 0 ? "" : ` · offset ${offsetMs} ms`}`);
console.log(`Video: ${probe.videoCodec} ${probe.width}x${probe.height} · ${formatTimecode(probe.durationMs)} · HDR ${probe.isHdr ? "yes" : "no"}`);
console.log(`Sampling ${selectedCues.length} cues into ${outputDirectory}`);

const results: FrameResult[] = [];
for (const [index, cue] of selectedCues.entries()) {
  const number = index + 1;
  const padded = number.toString().padStart(2, "0");
  const sampleMs = sampleTimeMs(cue.startMs, cue.endMs);
  const burnedFile = `burned/frame-${padded}.webp`;
  const cleanFile = `clean/frame-${padded}.webp`;
  const result: FrameResult = {
    number,
    position: cue.position,
    startMs: cue.startMs,
    endMs: cue.endMs,
    sampleMs,
    text: normalizeSubtitleText(cue.text),
    extractMs: 0,
    renderMs: 0,
    cleanMs: 0,
    totalMs: 0,
    bytes: 0,
    cleanBytes: 0,
    width: 0,
    height: 0,
    burnedFile,
    cleanFile,
    error: null,
  };

  try {
    const frameStart = performance.now();
    const png = await extractFramePng(filePath, sampleMs);
    const extracted = performance.now();
    const burned = burnSubtitle
      ? await renderVideoFrame(png, {
          subtitleText: cue.text,
          fontPath,
          fontFamily,
          fontWeight,
          maximumDimension,
          quality,
        })
      : await renderVideoFrame(png, { maximumDimension, quality });
    const rendered = performance.now();
    const clean = writeClean
      ? await renderVideoFrame(png, { maximumDimension, quality })
      : null;
    const finished = performance.now();

    await Bun.write(resolve(outputDirectory, burnedFile), burned.bytes);
    if (clean) await Bun.write(resolve(outputDirectory, cleanFile), clean.bytes);

    result.extractMs = Math.round(extracted - frameStart);
    result.renderMs = Math.round(rendered - extracted);
    result.cleanMs = Math.round(finished - rendered);
    result.totalMs = Math.round(finished - frameStart);
    result.bytes = burned.bytes.byteLength;
    result.cleanBytes = clean?.bytes.byteLength ?? 0;
    result.width = burned.width;
    result.height = burned.height;
    console.log(
      `[${number.toString().padStart(2, "0")}/${selectedCues.length}] ${formatTimecode(sampleMs)} ` +
      `${result.extractMs} ms extract · ${result.renderMs} ms burn · ${(result.bytes / 1_024).toFixed(0)} KB · ${result.text.replace(/\n/g, " / ").slice(0, 72)}`,
    );
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    console.error(`[${number.toString().padStart(2, "0")}/${selectedCues.length}] ${formatTimecode(sampleMs)} failed: ${result.error}`);
  }
  results.push(result);
}

const totalMs = Math.round(performance.now() - startedAt);
const report = {
  generatedAt: new Date().toISOString(),
  file: basename(filePath),
  durationMs: probe.durationMs,
  videoCodec: probe.videoCodec,
  width: probe.width,
  height: probe.height,
  isHdr: probe.isHdr,
  subtitleLabel,
  subtitleStyle: `${fontFamily} ${fontWeight}`,
  cueCount: cues.length,
  offsetMs,
  burnSubtitle,
  writeClean,
  sampleCount: selectedCues.length,
  totalMs,
  frames: results,
};
await Bun.write(resolve(outputDirectory, "report.json"), JSON.stringify(report, null, 2));
await Bun.write(resolve(outputDirectory, "index.html"), renderHtml(report));

const completed = results.filter((frame) => frame.error === null);
const averageMs = completed.length === 0
  ? 0
  : Math.round(completed.reduce((sum, frame) => sum + frame.totalMs, 0) / completed.length);
console.log(
  `Done: ${completed.length}/${results.length} frames in ${(totalMs / 1_000).toFixed(1)} s ` +
  `(${averageMs} ms average).`,
);
console.log(`Open ${resolve(outputDirectory, "index.html")}`);

function selectCues(cues: VideoCue[], count: number): VideoCue[] {
  const wanted = Math.min(count, cues.length);
  if (wanted === 0) return [];
  if (wanted === 1) return [cues[Math.floor(cues.length / 2)]!];
  const selected: VideoCue[] = [];
  const seen = new Set<number>();
  for (let index = 0; index < wanted; index += 1) {
    const cueIndex = Math.round((index * (cues.length - 1)) / (wanted - 1));
    if (seen.has(cueIndex)) continue;
    seen.add(cueIndex);
    selected.push(cues[cueIndex]!);
  }
  return selected;
}

function renderHtml(report: {
  generatedAt: string;
  file: string;
  durationMs: number;
  videoCodec: string;
  width: number;
  height: number;
  isHdr: boolean;
  subtitleLabel: string;
  subtitleStyle: string;
  cueCount: number;
  offsetMs: number;
  burnSubtitle: boolean;
  writeClean: boolean;
  sampleCount: number;
  totalMs: number;
  frames: FrameResult[];
}): string {
  const cards = report.frames.map((frame) => {
    const image = frame.error
      ? `<div class="error">${escapeHtml(frame.error)}</div>`
      : `<img src="${frame.burnedFile}" alt="Cue ${frame.position + 1}" loading="lazy">`;
    const clean = frame.error || !report.writeClean
      ? ""
      : `<details><summary>Clean frame</summary><img src="${frame.cleanFile}" alt="Cue ${frame.position + 1} without subtitles" loading="lazy"></details>`;
    return `<article class="card">
      <header><strong>#${frame.position + 1}</strong><span>${formatTimecode(frame.sampleMs)}</span><span>${formatTimecode(frame.startMs)} → ${formatTimecode(frame.endMs)}</span></header>
      ${image}
      <p>${escapeHtml(frame.text).replace(/\n/g, "<br>")}</p>
      <footer>${frame.error ? "failed" : `${(frame.bytes / 1_024).toFixed(0)} KB · ${frame.totalMs} ms`}</footer>
      ${clean}
    </article>`;
  }).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wordkeep frame test · ${escapeHtml(report.file)}</title>
<style>
  :root { color-scheme: dark; --ink: #0b0b0c; --muted: #9a9a9a; --line: #2a2a2c; --paper: #141416; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--ink); color: #f4f4f4; font: 14px/1.45 ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 1400px; margin: 0 auto; padding: 28px 18px 60px; }
  h1 { margin: 0 0 6px; font-size: clamp(1.4rem, 4vw, 2.2rem); letter-spacing: -0.03em; }
  .meta { color: var(--muted); font-family: ui-monospace, monospace; font-size: 12px; }
  .grid { display: grid; grid-template-columns: 1fr; gap: 16px; margin-top: 24px; }
  @media (min-width: 760px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (min-width: 1180px) { .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  .card { border: 1px solid var(--line); background: var(--paper); border-radius: 14px; overflow: hidden; }
  .card header { display: flex; flex-wrap: wrap; gap: 8px 14px; padding: 10px 12px; border-bottom: 1px solid var(--line); font-family: ui-monospace, monospace; font-size: 11px; color: var(--muted); }
  .card header strong { color: #f4f4f4; }
  .card img { display: block; width: 100%; height: auto; background: #000; }
  .card p { margin: 0; padding: 10px 12px 6px; font-size: 13px; }
  .card footer { padding: 4px 12px 12px; color: var(--muted); font-family: ui-monospace, monospace; font-size: 10px; }
  details { border-top: 1px solid var(--line); padding: 8px 12px 12px; }
  summary { cursor: pointer; color: var(--muted); font-family: ui-monospace, monospace; font-size: 11px; }
  details img { margin-top: 8px; border-radius: 8px; }
  .error { padding: 24px; color: #ff8b8b; font-family: ui-monospace, monospace; font-size: 12px; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(report.file)}</h1>
  <div class="meta">${escapeHtml(report.subtitleLabel)} · ${report.cueCount} cues · ${escapeHtml(report.subtitleStyle)} · ${report.sampleCount} sampled · ${report.videoCodec} ${report.width}×${report.height} · HDR ${report.isHdr ? "yes" : "no"}${report.offsetMs ? ` · offset ${report.offsetMs} ms` : ""}</div>
  <div class="meta">Burn ${report.burnSubtitle ? "on" : "off"} · ${(report.totalMs / 1_000).toFixed(1)} s total · generated ${escapeHtml(report.generatedAt)}</div>
  <section class="grid">${cards}</section>
</main>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
