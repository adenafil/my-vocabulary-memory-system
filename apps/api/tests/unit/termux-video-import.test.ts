import { afterEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/termux-video-import.mjs");
const directories: string[] = [];

const FFMPEG_STUB = `#!/bin/sh
map=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "-map" ]; then map="$arg"; fi
  prev="$arg"
done
case "$map" in
  0:1) printf '1\\n00:00:01,000 --> 00:00:02,000\\nHello\\n\\n2\\n00:00:03,000 --> 00:00:04,000\\nWorld\\n' ;;
  0:3) printf '1\\n00:00:05,000 --> 00:00:06,000\\nHalo\\n' ;;
  *) echo "no such stream: $map" >&2; exit 1 ;;
esac
`;

const FFPROBE_STUB = `#!/bin/sh
cat <<'JSON'
{"format":{"duration":"3600"},"streams":[
{"index":0,"codec_type":"video","codec_name":"h264","width":1280,"height":720},
{"index":1,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"eng","title":"English"},"disposition":{"default":1,"forced":0}},
{"index":2,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle","tags":{"language":"jpn"},"disposition":{}},
{"index":3,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"ind"},"disposition":{"forced":1}},
{"index":4,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"fra"},"disposition":{}}
]}
JSON
`;

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "wordkeep-termux-srt-"));
  directories.push(directory);
  const bin = join(directory, "bin");
  await mkdir(bin);
  const ffmpeg = join(bin, "ffmpeg");
  const ffprobe = join(bin, "ffprobe");
  await writeFile(ffmpeg, FFMPEG_STUB, "utf8");
  await writeFile(ffprobe, FFPROBE_STUB, "utf8");
  await chmod(ffmpeg, 0o755);
  await chmod(ffprobe, 0o755);
  const video = join(directory, "Film 2026.mkv");
  await writeFile(video, "fake mkv");
  return { directory, video, ffmpeg, ffprobe };
}

function runCli(args: string[], env: Record<string, string>): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, WORDKEEP_API_BASE: "", WORDKEEP_API_KEY: "", ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("termux-video-import srt", () => {
  test("extracts every text track, reports cue counts, and keeps going after failures", async () => {
    const { directory, video, ffmpeg, ffprobe } = await setup();
    const outDir = join(directory, "subtitles");

    const result = await runCli(["srt", video, "--out-dir", outDir, "--json"], {
      FFMPEG_PATH: ffmpeg,
      FFPROBE_PATH: ffprobe,
    });

    expect(result.code).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed).toMatchObject({
      file: "Film 2026.mkv",
      outDir,
      extracted: 2,
      fullestTrackIndex: 1,
    });
    expect(parsed.tracks.map((track: { index: number; status: string }) => [track.index, track.status]))
      .toEqual([[1, "extracted"], [2, "skipped"], [3, "extracted"], [4, "failed"]]);
    expect(parsed.tracks[0]).toMatchObject({
      filename: "Film 2026.track1.eng.srt",
      cueCount: 2,
      firstStartMs: 1_000,
      lastStartMs: 3_000,
    });
    expect(parsed.tracks[1].message).toMatch(/image-based/i);
    expect(parsed.tracks[3].message).toMatch(/no such stream/i);

    const files = await readdir(outDir);
    expect(files.sort()).toEqual(["Film 2026.track1.eng.srt", "Film 2026.track3.ind.srt"]);
    expect(await readFile(join(outDir, "Film 2026.track1.eng.srt"), "utf8")).toContain("Hello");
  });

  test("defaults to the film folder and prints the SRT table", async () => {
    const { directory, video, ffmpeg, ffprobe } = await setup();

    const result = await runCli(["srt", video], {
      FFMPEG_PATH: ffmpeg,
      FFPROBE_PATH: ffprobe,
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`Out:  ${directory}`);
    expect(result.stdout).toContain("2 cues · 00:00:01 → 00:00:03");
    expect(result.stdout).toContain("→ Film 2026.track1.eng.srt");
    expect(result.stdout).toContain("skipped: Image-based subtitle track; skipped.");
    expect(result.stdout).toContain("could not extract:");
    expect(result.stdout).toContain(`Wrote 2 SRT files to ${directory}.`);
    expect(result.stdout).toContain("Longest: track 1 · 2 cues");
    expect(await readFile(join(directory, "Film 2026.track3.ind.srt"), "utf8")).toContain("Halo");
  });
});
