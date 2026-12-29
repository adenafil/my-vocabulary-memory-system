import type { VideoSubtitleTrack } from "@/types/api";
import { BlobReader, type RandomAccessReader } from "./random-access-reader";
import { blobChunkSource, SequentialReader } from "./sequential-reader";

/**
 * Reads text subtitle tracks straight out of a Matroska container.
 *
 * ffmpeg.wasm has to pull every video and audio packet through WASM before it
 * can write a subtitle track. That is why a large film can take an hour on a
 * phone even though the subtitle itself is only a few hundred kilobytes.
 *
 * The track table is read directly, then the clusters are streamed once from
 * start to finish in browser-sized chunks. Every requested subtitle track is
 * collected during that single pass, so video and audio blocks are consumed
 * sequentially instead of triggering a separate Blob read per header. The film
 * is still local: nothing leaves the device and ffmpeg.wasm stays the fallback.
 */

const DEFAULT_TIMESTAMP_SCALE_NS = 1_000_000;
const MAX_SUBTITLE_BLOCK_BYTES = 10 * 1024 * 1024;
const MAX_BLOCK_HEADER_BYTES = 11;
const MAX_ELEMENT_HEADER_BYTES = 12;
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  SEEK_HEAD: 0x114d9b74,
  SEEK: 0x4dbb,
  SEEK_ID: 0x53ab,
  SEEK_POSITION: 0x53ac,
  INFO: 0x1549a966,
  TIMESTAMP_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_NUMBER: 0xd7,
  TRACK_TYPE: 0x83,
  CODEC_ID: 0x86,
  LANGUAGE: 0x22b59c,
  NAME: 0x536e,
  FLAG_DEFAULT: 0x88,
  FLAG_FORCED: 0x55aa,
  DEFAULT_DURATION: 0x23e383,
  TRACK_TIMECODE_SCALE: 0x23314f,
  CONTENT_ENCODINGS: 0x6d80,
  CONTENT_ENCODING: 0x6240,
  CONTENT_ENCODING_SCOPE: 0x5032,
  CONTENT_ENCODING_TYPE: 0x5033,
  CONTENT_COMPRESSION: 0x5034,
  CONTENT_COMP_ALGO: 0x4254,
  CONTENT_COMP_SETTINGS: 0x4255,
  CONTENT_ENCRYPTION: 0x5035,
  CLUSTER: 0x1f43b675,
  CLUSTER_TIMESTAMP: 0xe7,
  SIMPLE_BLOCK: 0xa3,
  BLOCK_GROUP: 0xa0,
  BLOCK: 0xa1,
  BLOCK_DURATION: 0x9b,
  CUES: 0x1c53bb6b,
  TAGS: 0x1254c367,
  ATTACHMENTS: 0x1941a469,
  CHAPTERS: 0x1043a770,
} as const;

const TOP_LEVEL_TERMINATORS = new Set<number>([
  ID.CLUSTER,
  ID.CUES,
  ID.TAGS,
  ID.ATTACHMENTS,
  ID.CHAPTERS,
  ID.SEEK_HEAD,
  ID.INFO,
  ID.TRACKS,
]);

const TRACK_TYPE_VIDEO = 0x01;
const TRACK_TYPE_AUDIO = 0x02;
const TRACK_TYPE_SUBTITLE = 0x11;
const TRACK_TYPE_METADATA = 0x20;

const DIRECT_CODECS = new Map<string, string>([
  ["S_TEXT/UTF8", "subrip"],
  ["S_TEXT/ASCII", "subrip"],
  ["S_TEXT/ASS", "ass"],
  ["S_TEXT/SSA", "ssa"],
  ["S_TEXT/WEBVTT", "webvtt"],
]);

export type DirectSubtitleProgress =
  | { phase: "probing" }
  | { phase: "extracting"; ratio: number | null; cueCount: number };

export type DirectSubtitleBatchProgress =
  | { phase: "probing" }
  | { phase: "extracting"; ratio: number | null; cueCounts: ReadonlyMap<number, number> };

export type MkvSubtitleExtraction =
  | { kind: "srt"; text: string; filename: string }
  | { kind: "image" }
  | { kind: "unsupported" };

export type MkvSubtitleTrackExtraction =
  | { kind: "srt"; text: string }
  | { kind: "image" }
  | { kind: "unsupported" }
  | { kind: "failed"; message: string };

type FrameCompression = "none" | "zlib" | "headerstrip" | "unsupported";

type MkvTrack = {
  number: number;
  index: number;
  type: "video" | "audio" | "subtitle" | "metadata";
  codecId: string;
  codec: string;
  language: string | null;
  title: string | null;
  default: boolean;
  forced: boolean;
  textBased: boolean;
  extractable: boolean;
  compression: FrameCompression;
  defaultDurationMs: number | null;
  timecodeScaleFactor: number;
};

type MkvInfo = {
  timestampScaleNs: number;
  durationTicks: number | null;
};

type MkvStructure = {
  segmentDataStart: number;
  segmentEnd: number;
  info: MkvInfo;
  tracks: MkvTrack[];
  firstClusterOffset: number | null;
};

type Cue = {
  startMs: number;
  durationMs: number | null;
  text: string;
};

type HeaderFields = {
  id: number;
  size: number | null;
  headerSize: number;
};

type ElementHeader = HeaderFields & {
  dataOffset: number;
};

type BlockHead = {
  trackNumber: number;
  blockTime: number;
  flags: number;
  headerLength: number;
};

class MkvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MkvParseError";
  }
}

class MkvUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MkvUnsupportedError";
  }
}

const structureCache = new WeakMap<Blob, Promise<MkvStructure | null>>();
const extractionCache = new WeakMap<Blob, Map<number, Promise<MkvSubtitleTrackExtraction>>>();

export async function listMkvSubtitleTracks(
  file: File,
  onProgress?: (progress: DirectSubtitleProgress) => void,
): Promise<VideoSubtitleTrack[] | null> {
  onProgress?.({ phase: "probing" });
  const structure = await readFileStructure(file);
  if (!structure) return null;
  return publicSubtitleTracks(structure);
}

export async function extractMkvSubtitleSrt(
  file: File,
  trackIndex: number,
  onProgress?: (progress: DirectSubtitleProgress) => void,
): Promise<MkvSubtitleExtraction | null> {
  const results = await extractMkvSubtitleTracksSrt(file, [trackIndex], (progress) => {
    if (progress.phase === "probing") {
      onProgress?.(progress);
      return;
    }
    onProgress?.({
      phase: "extracting",
      ratio: progress.ratio,
      cueCount: progress.cueCounts.get(trackIndex) ?? 0,
    });
  });
  const result = results.get(trackIndex);
  if (!result) return null;
  if (result.kind === "failed") {
    if (import.meta.env.DEV) {
      console.warn("[mkv-subtitles] Direct read failed; falling back to ffmpeg.wasm.", result.message);
    }
    return null;
  }
  if (result.kind !== "srt") return result;
  return {
    kind: "srt",
    text: result.text,
    filename: `${file.name.replace(/\.[^.]+$/, "")}.srt`,
  };
}

/**
 * Extracts every requested subtitle track during one sequential pass over the
 * film. Tracks that are cached from an earlier request are returned without
 * opening the file again; any new tracks share a single stream scan.
 */
export async function extractMkvSubtitleTracksSrt(
  file: Blob,
  trackIndices: readonly number[],
  onProgress?: (progress: DirectSubtitleBatchProgress) => void,
): Promise<Map<number, MkvSubtitleTrackExtraction>> {
  const requested = [...new Set(trackIndices)];
  onProgress?.({ phase: "probing" });
  const structure = await readFileStructure(file);
  if (!structure) {
    const unavailable: MkvSubtitleTrackExtraction = {
      kind: "failed",
      message: "This file is not a readable Matroska container.",
    };
    return new Map(requested.map((index) => [index, unavailable]));
  }

  let trackCache = extractionCache.get(file);
  if (!trackCache) {
    trackCache = new Map();
    extractionCache.set(file, trackCache);
  }

  const tracksByIndex = new Map(
    structure.tracks
      .filter((track) => track.type === "subtitle")
      .map((track) => [track.index, track]),
  );
  const results = new Map<number, MkvSubtitleTrackExtraction>();
  const pending: Array<Promise<void>> = [];
  const missingTracks: MkvTrack[] = [];

  for (const index of requested) {
    const cached = trackCache.get(index);
    if (cached) {
      pending.push(cached.then((result) => {
        results.set(index, result);
      }));
      continue;
    }

    const track = tracksByIndex.get(index);
    if (!track) {
      const result: MkvSubtitleTrackExtraction = {
        kind: "failed",
        message: "Subtitle track not found.",
      };
      trackCache.set(index, Promise.resolve(result));
      results.set(index, result);
      continue;
    }
    if (!track.textBased) {
      const result: MkvSubtitleTrackExtraction = { kind: "image" };
      trackCache.set(index, Promise.resolve(result));
      results.set(index, result);
      continue;
    }
    if (!track.extractable) {
      const result: MkvSubtitleTrackExtraction = { kind: "unsupported" };
      trackCache.set(index, Promise.resolve(result));
      results.set(index, result);
      continue;
    }
    missingTracks.push(track);
  }

  if (missingTracks.length > 0) {
    const scan = scanTracksFromStream(file, structure, missingTracks, onProgress);
    for (const track of missingTracks) {
      const resultPromise = scan.then((outcomes) => (
        outcomes.get(track.index) ?? {
          kind: "failed" as const,
          message: "Subtitle track could not be extracted.",
        }
      ));
      trackCache.set(track.index, resultPromise);
      pending.push(resultPromise.then((result) => {
        results.set(track.index, result);
      }));
    }
  }

  await Promise.all(pending);
  return new Map(requested.map((index) => [
    index,
    results.get(index) ?? { kind: "failed", message: "Subtitle track could not be extracted." },
  ]));
}

function readFileStructure(file: Blob): Promise<MkvStructure | null> {
  const cached = structureCache.get(file);
  if (cached) return cached;

  const promise = safeDirect(() => readStructure(new BlobReader(file)));
  structureCache.set(file, promise);
  void promise.then(
    (structure) => {
      if (!structure) structureCache.delete(file);
    },
    () => structureCache.delete(file),
  );
  return promise;
}

export async function listMkvSubtitleTracksFromReader(
  reader: RandomAccessReader,
  onProgress?: (progress: DirectSubtitleProgress) => void,
): Promise<VideoSubtitleTrack[] | null> {
  const structure = await readStructure(reader, onProgress);
  if (!structure) return null;
  return publicSubtitleTracks(structure);
}

function publicSubtitleTracks(structure: MkvStructure): VideoSubtitleTrack[] {
  return structure.tracks
    .filter((track) => track.type === "subtitle")
    .map(toPublicTrack);
}

async function safeDirect<T>(action: () => Promise<T | null>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn("[mkv-subtitles] Direct read failed; falling back to ffmpeg.wasm.", error);
    }
    return null;
  }
}

function toPublicTrack(track: MkvTrack): VideoSubtitleTrack {
  return {
    index: track.index,
    codec: track.codec,
    language: track.language,
    title: track.title,
    textBased: track.textBased,
    forced: track.forced,
    default: track.default,
  };
}

async function readStructure(
  reader: RandomAccessReader,
  onProgress?: (progress: DirectSubtitleProgress) => void,
): Promise<MkvStructure | null> {
  onProgress?.({ phase: "probing" });

  let cursor = 0;
  let segment: ElementHeader | null = null;
  while (cursor < reader.size) {
    const header = await readElementHeader(reader, cursor, reader.size);
    if (header.id === ID.SEGMENT) {
      segment = header;
      break;
    }
    if (header.size === null) return null;
    cursor = header.dataOffset + header.size;
  }

  if (!segment) return null;
  const segmentDataStart = segment.dataOffset;
  const segmentEnd = segment.size === null
    ? reader.size
    : Math.min(reader.size, segment.dataOffset + segment.size);
  if (segmentEnd <= segmentDataStart) return null;

  let info: MkvInfo = {
    timestampScaleNs: DEFAULT_TIMESTAMP_SCALE_NS,
    durationTicks: null,
  };
  let tracks: MkvTrack[] | null = null;
  let firstClusterOffset: number | null = null;
  const seekEntries = new Map<number, number>();

  cursor = segmentDataStart;
  while (cursor < segmentEnd) {
    const header = await readElementHeader(reader, cursor, segmentEnd);

    if (header.id === ID.CLUSTER) {
      if (firstClusterOffset === null) firstClusterOffset = cursor;
      if (tracks) break;

      const trackPosition = seekEntries.get(ID.TRACKS);
      if (trackPosition !== undefined) {
        const seekOffset = segmentDataStart + trackPosition;
        const seekHeader = await readElementHeader(reader, seekOffset, segmentEnd);
        if (seekHeader.id === ID.TRACKS) tracks = await parseTracks(reader, seekHeader);
        if (tracks) break;
      }
      if (header.size === null) return null;
      cursor = header.dataOffset + header.size;
      continue;
    }
    if (header.size === null) return null;
    const dataEnd = header.dataOffset + header.size;

    if (header.id === ID.INFO) {
      info = await parseInfo(reader, header);
    } else if (header.id === ID.TRACKS) {
      tracks = await parseTracks(reader, header);
    } else if (header.id === ID.SEEK_HEAD) {
      await parseSeekHead(reader, header, seekEntries);
    }

    if (tracks && firstClusterOffset !== null) break;
    cursor = dataEnd;
  }

  if (!tracks) return null;

  return {
    segmentDataStart,
    segmentEnd,
    info,
    tracks,
    firstClusterOffset,
  };
}

async function parseInfo(reader: RandomAccessReader, header: ElementHeader): Promise<MkvInfo> {
  let timestampScaleNs = DEFAULT_TIMESTAMP_SCALE_NS;
  let durationTicks: number | null = null;
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);

  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) throw new MkvParseError("Info child has no size.");
    const childEnd = child.dataOffset + child.size;
    if (child.id === ID.TIMESTAMP_SCALE) {
      const value = readUint(await readExact(reader, child.dataOffset, child.size));
      if (value > 0) timestampScaleNs = value;
    } else if (child.id === ID.DURATION) {
      durationTicks = readFloat(await readExact(reader, child.dataOffset, child.size));
    }
    cursor = childEnd;
  }

  return { timestampScaleNs, durationTicks };
}

async function parseSeekHead(
  reader: RandomAccessReader,
  header: ElementHeader,
  entries: Map<number, number>,
): Promise<void> {
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);

  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) return;
    const childEnd = child.dataOffset + child.size;

    if (child.id === ID.SEEK) {
      let seekId: number | null = null;
      let seekPosition: number | null = null;
      let seekCursor = child.dataOffset;
      while (seekCursor < childEnd) {
        const sub = await readElementHeader(reader, seekCursor, childEnd);
        if (sub.size === null) break;
        if (sub.id === ID.SEEK_ID) {
          seekId = readRawUint(await readExact(reader, sub.dataOffset, sub.size));
        } else if (sub.id === ID.SEEK_POSITION) {
          seekPosition = readUint(await readExact(reader, sub.dataOffset, sub.size));
        }
        seekCursor = sub.dataOffset + sub.size;
      }
      if (seekId !== null && seekPosition !== null) entries.set(seekId, seekPosition);
    }

    cursor = childEnd;
  }
}

async function parseTracks(
  reader: RandomAccessReader,
  header: ElementHeader,
): Promise<MkvTrack[]> {
  const tracks: MkvTrack[] = [];
  let streamIndex = 0;
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);

  while (cursor < end) {
    const entry = await readElementHeader(reader, cursor, end);
    if (entry.size === null) throw new MkvParseError("Track entry has no size.");
    if (entry.id === ID.TRACK_ENTRY) {
      const track = await parseTrackEntry(reader, entry);
      if (track) {
        tracks.push({ ...track, index: streamIndex });
        streamIndex += 1;
      }
    }
    cursor = entry.dataOffset + entry.size;
  }

  return tracks;
}

async function parseTrackEntry(
  reader: RandomAccessReader,
  entry: ElementHeader,
): Promise<Omit<MkvTrack, "index"> | null> {
  let trackNumber: number | null = null;
  let trackType = 0;
  let codecId: string | null = null;
  let language = "eng";
  let title: string | null = null;
  let flagDefault = true;
  let flagForced = false;
  let defaultDurationNs: number | null = null;
  let timecodeScaleFactor = 1;
  let compression: FrameCompression = "none";

  let cursor = entry.dataOffset;
  const end = entry.dataOffset + (entry.size ?? 0);
  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) throw new MkvParseError("Track child has no size.");
    const childEnd = child.dataOffset + child.size;

    switch (child.id) {
      case ID.TRACK_NUMBER:
        trackNumber = readUint(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.TRACK_TYPE:
        trackType = readUint(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.CODEC_ID:
        codecId = decodeString(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.LANGUAGE:
        language = decodeString(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.NAME:
        title = decodeString(await readExact(reader, child.dataOffset, child.size)) || null;
        break;
      case ID.FLAG_DEFAULT:
        flagDefault = readUint(await readExact(reader, child.dataOffset, child.size)) !== 0;
        break;
      case ID.FLAG_FORCED:
        flagForced = readUint(await readExact(reader, child.dataOffset, child.size)) !== 0;
        break;
      case ID.DEFAULT_DURATION:
        defaultDurationNs = readUint(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.TRACK_TIMECODE_SCALE:
        timecodeScaleFactor = readFloat(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.CONTENT_ENCODINGS:
        compression = await parseCompression(reader, child);
        break;
    }

    cursor = childEnd;
  }

  if (trackNumber === null || codecId === null) return null;
  if (!isStreamTrackType(trackType)) return null;

  const type = trackTypeName(trackType);
  if (!type) return null;
  if (timecodeScaleFactor < 0.01) timecodeScaleFactor = 1;

  return {
    number: trackNumber,
    type,
    codecId,
    codec: codecName(codecId),
    language: normalizeLanguage(language),
    title: title?.trim() || null,
    default: flagDefault,
    forced: flagForced,
    textBased: isTextCodec(codecId),
    extractable: DIRECT_CODECS.has(codecId),
    compression,
    defaultDurationMs: defaultDurationNs !== null ? defaultDurationNs / 1_000_000 : null,
    timecodeScaleFactor,
  };
}

async function parseCompression(
  reader: RandomAccessReader,
  header: ElementHeader,
): Promise<FrameCompression> {
  const encodings: ElementHeader[] = [];
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);

  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) throw new MkvParseError("Content encoding has no size.");
    if (child.id === ID.CONTENT_ENCODING) encodings.push(child);
    cursor = child.dataOffset + child.size;
  }

  if (encodings.length === 0) return "none";
  if (encodings.length > 1) return "unsupported";

  const encoding = encodings[0]!;
  let scope = 1;
  let encodingType = 0;
  let algorithm = 0;
  let settings: Uint8Array | null = null;
  let encrypted = false;

  cursor = encoding.dataOffset;
  const encodingEnd = encoding.dataOffset + (encoding.size ?? 0);
  while (cursor < encodingEnd) {
    const child = await readElementHeader(reader, cursor, encodingEnd);
    if (child.size === null) throw new MkvParseError("Content encoding child has no size.");
    const childEnd = child.dataOffset + child.size;

    if (child.id === ID.CONTENT_ENCODING_SCOPE) {
      scope = readUint(await readExact(reader, child.dataOffset, child.size));
    } else if (child.id === ID.CONTENT_ENCODING_TYPE) {
      encodingType = readUint(await readExact(reader, child.dataOffset, child.size));
    } else if (child.id === ID.CONTENT_ENCRYPTION) {
      encrypted = true;
    } else if (child.id === ID.CONTENT_COMPRESSION) {
      let compressionCursor = child.dataOffset;
      while (compressionCursor < childEnd) {
        const compression = await readElementHeader(reader, compressionCursor, childEnd);
        if (compression.size === null) break;
        if (compression.id === ID.CONTENT_COMP_ALGO) {
          algorithm = readUint(await readExact(reader, compression.dataOffset, compression.size));
        } else if (compression.id === ID.CONTENT_COMP_SETTINGS) {
          settings = await readExact(reader, compression.dataOffset, compression.size);
        }
        compressionCursor = compression.dataOffset + compression.size;
      }
    }

    cursor = childEnd;
  }

  if (encrypted || encodingType !== 0) return "unsupported";
  if ((scope & 1) === 0) return "none";

  // 0 = zlib, 3 = header stripping. Text subtitle frames do not need their
  // codec-private header reconstructed, so header stripping is a no-op here.
  if (algorithm === 3) return settings && settings.length > 0 ? "unsupported" : "headerstrip";
  if (algorithm === 0) return "zlib";
  return "unsupported";
}

type TrackScanState = {
  active: Map<number, MkvTrack>;
  cues: Map<number, Cue[]>;
  outcomes: Map<number, MkvSubtitleTrackExtraction>;
};

type StreamHeader = HeaderFields & { dataOffset: number };

type TargetBlock = {
  head: BlockHead;
  payload: Uint8Array;
  track: MkvTrack;
};

async function scanTracksFromStream(
  file: Blob,
  structure: MkvStructure,
  tracks: MkvTrack[],
  onProgress?: (progress: DirectSubtitleBatchProgress) => void,
): Promise<Map<number, MkvSubtitleTrackExtraction>> {
  const state: TrackScanState = {
    active: new Map(tracks.map((track) => [track.number, track])),
    cues: new Map(tracks.map((track) => [track.number, []])),
    outcomes: new Map(),
  };
  const segmentSpan = Math.max(1, structure.segmentEnd - structure.segmentDataStart);
  const ratioAt = (position: number) => (
    Math.min(1, Math.max(0, (position - structure.segmentDataStart) / segmentSpan))
  );
  const cueCounts = () => new Map(tracks.map((track) => [
    track.index,
    state.cues.get(track.number)?.length ?? 0,
  ]));
  const emit = (ratio: number) => {
    onProgress?.({ phase: "extracting", ratio, cueCounts: cueCounts() });
  };

  let lastReportAt = Date.now();
  emit(0);

  if (structure.firstClusterOffset !== null) {
    const reader = new SequentialReader(
      blobChunkSource(file),
      structure.firstClusterOffset,
      structure.segmentEnd,
    );
    try {
      await scanClustersStream(reader, structure, state, () => {
        const now = Date.now();
        if (now - lastReportAt < 150) return;
        lastReportAt = now;
        emit(ratioAt(reader.position));
      });
      emit(1);
    } catch (error) {
      const failure = extractionFailure(error);
      for (const track of tracks) {
        if (!state.outcomes.has(track.index)) state.outcomes.set(track.index, failure);
      }
      if (import.meta.env.DEV) {
        console.warn("[mkv-subtitles] Stream extraction failed.", error);
      }
    } finally {
      await reader.close().catch(() => undefined);
    }
  } else {
    emit(1);
  }

  const results = new Map<number, MkvSubtitleTrackExtraction>();
  for (const track of tracks) {
    const outcome = state.outcomes.get(track.index);
    results.set(track.index, outcome ?? {
      kind: "srt",
      text: buildSrt(state.cues.get(track.number) ?? [], structure.info),
    });
  }
  return results;
}

async function scanClustersStream(
  reader: SequentialReader,
  structure: MkvStructure,
  state: TrackScanState,
  onCluster: () => void,
): Promise<void> {
  while (reader.position < structure.segmentEnd) {
    const header = await consumeStreamHeader(reader, structure.segmentEnd);
    if (header.id === ID.CLUSTER) {
      if (header.size === null) {
        await scanClusterStream(
          reader,
          structure.segmentEnd,
          true,
          structure.info.timestampScaleNs,
          state,
        );
      } else {
        await scanClusterStream(
          reader,
          header.dataOffset + header.size,
          false,
          structure.info.timestampScaleNs,
          state,
        );
      }
      onCluster();
      continue;
    }
    await skipStreamElement(reader, header);
  }
}

async function scanClusterStream(
  reader: SequentialReader,
  limit: number,
  unknownSize: boolean,
  timestampScaleNs: number,
  state: TrackScanState,
): Promise<void> {
  let clusterTimecode: number | null = null;

  while (reader.position < limit) {
    const header = await readStreamHeader(reader, limit);
    if (unknownSize && TOP_LEVEL_TERMINATORS.has(header.id)) return;
    reader.advance(header.headerSize);

    if (header.id === ID.CLUSTER_TIMESTAMP) {
      if (header.size === null) throw new MkvUnsupportedError("Unknown-size cluster timestamp.");
      clusterTimecode = readUint(await readStreamExact(reader, header.size));
    } else if (header.id === ID.SIMPLE_BLOCK) {
      if (clusterTimecode === null) throw new MkvParseError("Cluster block has no timestamp.");
      const block = await readTargetBlock(reader, header, state);
      if (block) {
        await appendDecodedBlock(
          state,
          block.track,
          block.payload,
          block.head.flags,
          clusterTimecode,
          block.head.blockTime,
          timestampScaleNs,
          null,
        );
      }
    } else if (header.id === ID.BLOCK_GROUP) {
      if (clusterTimecode === null) throw new MkvParseError("Cluster block has no timestamp.");
      if (header.size === null) throw new MkvUnsupportedError("Unknown-size block group.");
      await scanBlockGroupStream(
        reader,
        header.dataOffset + header.size,
        clusterTimecode,
        timestampScaleNs,
        state,
      );
    } else {
      await skipStreamElement(reader, header);
    }
  }
}

async function scanBlockGroupStream(
  reader: SequentialReader,
  end: number,
  clusterTimecode: number,
  timestampScaleNs: number,
  state: TrackScanState,
): Promise<void> {
  let pending: TargetBlock | null = null;
  let durationTicks: number | null = null;

  while (reader.position < end) {
    const child = await consumeStreamHeader(reader, end);
    if (child.id === ID.BLOCK) {
      const block = await readTargetBlock(reader, child, state);
      if (block) pending = block;
    } else if (child.id === ID.BLOCK_DURATION) {
      if (child.size === null) throw new MkvUnsupportedError("Unknown-size block duration.");
      durationTicks = readUint(await readStreamExact(reader, child.size));
    } else {
      await skipStreamElement(reader, child);
    }
  }

  if (!pending) return;
  const track = pending.track;
  if (!state.active.has(track.number)) return;
  const durationMs = durationTicks !== null && durationTicks > 0
    ? (durationTicks * timestampScaleNs * track.timecodeScaleFactor) / 1_000_000
    : null;

  await appendDecodedBlock(
    state,
    track,
    pending.payload,
    pending.head.flags,
    clusterTimecode,
    pending.head.blockTime,
    timestampScaleNs,
    durationMs,
  );
}

async function readTargetBlock(
  reader: SequentialReader,
  header: StreamHeader,
  state: TrackScanState,
): Promise<TargetBlock | null> {
  if (header.size === null) throw new MkvUnsupportedError("Unknown-size block.");
  const size = header.size;
  if (size < 4) {
    await reader.skip(size);
    return null;
  }

  const prefixLength = Math.min(MAX_BLOCK_HEADER_BYTES, size);
  const prefix = await readStreamExact(reader, prefixLength);
  const head = parseBlockHead(prefix, 0, prefixLength);
  const remaining = size - prefixLength;
  const track = state.active.get(head.trackNumber);
  if (!track) {
    await reader.skip(remaining);
    return null;
  }
  if (size > MAX_SUBTITLE_BLOCK_BYTES) {
    await reader.skip(remaining);
    failTrack(state, head.trackNumber, new MkvUnsupportedError("Subtitle block is too large."));
    return null;
  }

  const rest = remaining > 0 ? await readStreamExact(reader, remaining) : new Uint8Array(0);
  return {
    head,
    track,
    payload: joinBlockPayload(prefix.subarray(head.headerLength), rest),
  };
}

async function appendDecodedBlock(
  state: TrackScanState,
  track: MkvTrack,
  payload: Uint8Array,
  flags: number,
  clusterTimecode: number,
  blockTime: number,
  timestampScaleNs: number,
  durationMs: number | null,
): Promise<void> {
  if (!state.active.has(track.number)) return;

  try {
    const frames = splitBlockFrames(payload, flags);
    const startMs = blockStartMs(clusterTimecode, blockTime, timestampScaleNs, track);
    // ffmpeg falls back to SimpleBlock/TrackEntry DefaultDuration when a
    // BlockGroup has no explicit BlockDuration.
    const cueDurationMs = durationMs !== null && durationMs > 0
      ? durationMs
      : track.defaultDurationMs;
    const cues: Cue[] = [];
    for (const frame of frames) {
      const text = await decodeSubtitleFrame(track, frame);
      if (text) cues.push({ startMs, durationMs: cueDurationMs, text });
    }
    if (!state.active.has(track.number)) return;
    state.cues.get(track.number)?.push(...cues);
  } catch (error) {
    failTrack(state, track.number, error);
  }
}

function failTrack(state: TrackScanState, trackNumber: number, error: unknown): void {
  const track = state.active.get(trackNumber);
  if (!track) return;
  state.active.delete(trackNumber);
  state.cues.delete(trackNumber);
  state.outcomes.set(track.index, extractionFailure(error));
}

function extractionFailure(error: unknown): MkvSubtitleTrackExtraction {
  if (error instanceof MkvUnsupportedError) return { kind: "unsupported" };
  return {
    kind: "failed",
    message: error instanceof Error ? error.message : String(error),
  };
}

function joinBlockPayload(prefix: Uint8Array, rest: Uint8Array): Uint8Array {
  if (rest.byteLength === 0) return prefix;
  if (prefix.byteLength === 0) return rest;
  const payload = new Uint8Array(prefix.byteLength + rest.byteLength);
  payload.set(prefix, 0);
  payload.set(rest, prefix.byteLength);
  return payload;
}

async function readStreamHeader(reader: SequentialReader, limit: number): Promise<StreamHeader> {
  const remaining = limit - reader.position;
  if (remaining <= 0) throw new MkvParseError("Unexpected end of container.");
  const bytes = await reader.peek(Math.min(MAX_ELEMENT_HEADER_BYTES, remaining));
  const header = parseHeader(bytes, 0, bytes.byteLength);
  const dataOffset = reader.position + header.headerSize;
  if (header.size !== null && dataOffset + header.size > limit) {
    throw new MkvParseError("Element extends past its parent.");
  }
  return { ...header, dataOffset };
}

async function consumeStreamHeader(reader: SequentialReader, limit: number): Promise<StreamHeader> {
  const header = await readStreamHeader(reader, limit);
  reader.advance(header.headerSize);
  return header;
}

async function skipStreamElement(reader: SequentialReader, header: StreamHeader): Promise<void> {
  if (header.size === null) throw new MkvUnsupportedError("Unknown-size element.");
  await reader.skip(header.dataOffset + header.size - reader.position);
}

async function readStreamExact(reader: SequentialReader, length: number): Promise<Uint8Array> {
  if (length <= 0) return new Uint8Array(0);
  const bytes = await reader.read(length);
  if (bytes.byteLength !== length) throw new MkvParseError("Unexpected end of file.");
  return bytes;
}

function parseBlockHead(bytes: Uint8Array, offset: number, end: number): BlockHead {
  const trackLength = vintLength(bytes[offset] ?? 0);
  if (trackLength < 1 || trackLength > 8 || offset + trackLength + 3 > end) {
    throw new MkvParseError("Block header is truncated.");
  }
  return {
    trackNumber: readVintValue(bytes, offset, trackLength),
    blockTime: readInt16(bytes, offset + trackLength),
    flags: bytes[offset + trackLength + 2] ?? 0,
    headerLength: trackLength + 3,
  };
}

function splitBlockFrames(payload: Uint8Array, flags: number): Uint8Array[] {
  const lacing = (flags & 0x06) >> 1;
  if (lacing === 0) return [payload];

  let cursor = 0;
  const countByte = payload[cursor];
  if (countByte === undefined) throw new MkvParseError("Laced block is empty.");
  cursor += 1;
  const frameCount = countByte + 1;
  const sizes: number[] = [];

  if (lacing === 2) {
    const frameSize = Math.floor((payload.length - cursor) / frameCount);
    if (frameSize <= 0) throw new MkvParseError("Fixed lacing has no frame data.");
    for (let index = 0; index < frameCount - 1; index += 1) sizes.push(frameSize);
    sizes.push(payload.length - cursor - frameSize * (frameCount - 1));
  } else if (lacing === 1) {
    for (let index = 0; index < frameCount - 1; index += 1) {
      let size = 0;
      for (;;) {
        const byte = payload[cursor];
        if (byte === undefined) throw new MkvParseError("Xiph lacing is truncated.");
        cursor += 1;
        size += byte;
        if (byte !== 255) break;
      }
      sizes.push(size);
    }
    const used = sizes.reduce((total, size) => total + size, 0);
    sizes.push(payload.length - cursor - used);
  } else if (lacing === 3) {
    let previous = 0;
    for (let index = 0; index < frameCount - 1; index += 1) {
      const length = vintLength(payload[cursor] ?? 0);
      if (length < 1 || cursor + length > payload.length) {
        throw new MkvParseError("EBML lacing is truncated.");
      }
      const unsigned = readVintValue(payload, cursor, length);
      // The first size is unsigned. Later sizes are signed differences from
      // the previous frame, biased by half the VINT range.
      const size = index === 0
        ? unsigned
        : previous + unsigned - (2 ** (7 * length - 1) - 1);
      sizes.push(size);
      previous = size;
      cursor += length;
    }
    const used = sizes.reduce((total, size) => total + size, 0);
    sizes.push(payload.length - cursor - used);
  } else {
    throw new MkvUnsupportedError("Unsupported block lacing.");
  }

  const frames: Uint8Array[] = [];
  let offset = cursor;
  for (const size of sizes) {
    if (size < 0 || offset + size > payload.length) {
      throw new MkvParseError("Laced block frame is out of bounds.");
    }
    frames.push(payload.subarray(offset, offset + size));
    offset += size;
  }
  return frames;
}

async function decodeSubtitleFrame(track: MkvTrack, frame: Uint8Array): Promise<string | null> {
  let bytes = frame;
  if (track.compression === "zlib") {
    bytes = await inflate(bytes);
  } else if (track.compression === "unsupported") {
    throw new MkvUnsupportedError("Unsupported subtitle compression.");
  }

  const raw = utf8Decoder.decode(bytes);
  switch (track.codecId) {
    case "S_TEXT/UTF8":
    case "S_TEXT/ASCII":
      return normalizeSrtText(raw);
    case "S_TEXT/ASS":
    case "S_TEXT/SSA":
      return normalizeAssText(raw);
    case "S_TEXT/WEBVTT":
      return normalizeWebVttText(raw);
    default:
      throw new MkvUnsupportedError("Unsupported subtitle codec.");
  }
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new MkvUnsupportedError("This browser cannot decompress the subtitle track.");
  }
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);
  const input = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(copied);
      controller.close();
    },
  });
  const stream = input.pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function normalizeSrtText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function normalizeAssText(raw: string): string {
  const fields = raw.split(",");
  const text = fields.length >= 9 ? fields.slice(8).join(",") : raw;
  return text
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\N/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

function normalizeWebVttText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      if (/^WEBVTT\b/i.test(trimmed)) return false;
      if (/^\d+$/.test(trimmed)) return false;
      if (/\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(trimmed)) return false;
      return true;
    })
    .join("\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_match, entity: string) => {
      switch (entity) {
        case "amp": return "&";
        case "lt": return "<";
        case "gt": return ">";
        case "quot": return "\"";
        case "apos": return "'";
        case "nbsp": return " ";
        case "#39": return "'";
        default: return `&${entity};`;
      }
    });

  return normalizeSrtText(text);
}

function buildSrt(cues: Cue[], info: MkvInfo): string {
  const sorted = cues.toSorted((left, right) => left.startMs - right.startMs);
  const durationMs = info.durationTicks !== null && info.durationTicks > 0
    ? (info.durationTicks * info.timestampScaleNs) / 1_000_000
    : null;

  const lines: string[] = [];
  let cueNumber = 1;

  for (let index = 0; index < sorted.length; index += 1) {
    const cue = sorted[index]!;
    let endMs = cue.durationMs !== null && cue.durationMs > 0
      ? cue.startMs + cue.durationMs
      : 0;

    if (endMs <= cue.startMs) {
      const next = sorted[index + 1];
      endMs = next && next.startMs > cue.startMs ? next.startMs : cue.startMs + 3_000;
    }

    if (durationMs !== null && durationMs > cue.startMs) {
      endMs = Math.min(endMs, durationMs);
    }
    if (endMs <= cue.startMs) endMs = cue.startMs + 1_000;

    lines.push(
      String(cueNumber),
      `${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(endMs)}`,
      cue.text,
      "",
    );
    cueNumber += 1;
  }

  return lines.join("\n");
}

function formatSrtTimestamp(milliseconds: number): string {
  const total = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1_000);
  const millis = total % 1_000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

function blockStartMs(
  clusterTimecode: number,
  blockTime: number,
  timestampScaleNs: number,
  track: MkvTrack,
): number {
  const ticks = clusterTimecode + blockTime;
  const milliseconds = (ticks * timestampScaleNs * track.timecodeScaleFactor) / 1_000_000;
  return Math.max(0, Math.round(milliseconds));
}

function isStreamTrackType(trackType: number): boolean {
  return trackType === TRACK_TYPE_VIDEO
    || trackType === TRACK_TYPE_AUDIO
    || trackType === TRACK_TYPE_SUBTITLE
    || trackType === TRACK_TYPE_METADATA;
}

function trackTypeName(trackType: number): MkvTrack["type"] | null {
  switch (trackType) {
    case TRACK_TYPE_VIDEO: return "video";
    case TRACK_TYPE_AUDIO: return "audio";
    case TRACK_TYPE_SUBTITLE: return "subtitle";
    case TRACK_TYPE_METADATA: return "metadata";
    default: return null;
  }
}

function codecName(codecId: string): string {
  const direct = DIRECT_CODECS.get(codecId);
  if (direct) return direct;
  if (codecId.startsWith("S_TEXT/")) return codecId.slice("S_TEXT/".length).toLowerCase();

  switch (codecId) {
    case "S_HDMV/PGS": return "hdmv_pgs_subtitle";
    case "S_VOBSUB": return "dvd_subtitle";
    case "S_DVBSUB": return "dvb_subtitle";
    case "S_HDMV/TEXTST": return "hdmv_text_subtitle";
    case "S_KATE": return "kate";
    default: return "unknown";
  }
}

function isTextCodec(codecId: string): boolean {
  return codecId.startsWith("S_TEXT/")
    || codecId === "S_HDMV/TEXTST"
    || codecId === "S_KATE";
}

function normalizeLanguage(language: string): string | null {
  const value = language.trim();
  if (!value || value.toLowerCase() === "und") return null;
  return value;
}

async function readElementHeader(
  reader: RandomAccessReader,
  offset: number,
  limit: number,
): Promise<ElementHeader> {
  const available = Math.min(MAX_ELEMENT_HEADER_BYTES, limit - offset);
  if (available <= 0) throw new MkvParseError("Unexpected end of the file.");
  const bytes = await readExact(reader, offset, available);
  const header = parseHeader(bytes, 0, bytes.length);
  const dataOffset = offset + header.headerSize;
  if (header.size !== null && dataOffset + header.size > limit) {
    throw new MkvParseError("Element extends past its parent.");
  }
  return { ...header, dataOffset };
}

function parseHeader(bytes: Uint8Array, offset: number, limit: number): HeaderFields {
  const idLength = vintLength(bytes[offset] ?? 0);
  if (idLength < 1 || idLength > 4) throw new MkvParseError("Invalid EBML element id.");
  if (offset + idLength + 1 > limit) throw new MkvParseError("EBML element id is truncated.");

  const sizeLength = vintLength(bytes[offset + idLength] ?? 0);
  if (sizeLength < 1 || sizeLength > 8) throw new MkvParseError("Invalid EBML element size.");
  if (offset + idLength + sizeLength > limit) throw new MkvParseError("EBML element size is truncated.");

  const sizeOffset = offset + idLength;
  return {
    id: readRawUint(bytes.subarray(offset, offset + idLength)),
    size: isUnknownSize(bytes, sizeOffset, sizeLength)
      ? null
      : readVintValue(bytes, sizeOffset, sizeLength),
    headerSize: idLength + sizeLength,
  };
}

async function readExact(
  reader: RandomAccessReader,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  const bytes = await reader.read(offset, length);
  if (bytes.byteLength !== length) throw new MkvParseError("Unexpected end of the file.");
  return bytes;
}

function vintLength(firstByte: number): number {
  if (firstByte === 0) return 0;
  let length = 1;
  let mask = 0x80;
  while ((firstByte & mask) === 0) {
    length += 1;
    mask >>= 1;
  }
  return length <= 8 ? length : 0;
}

function isUnknownSize(bytes: Uint8Array, offset: number, length: number): boolean {
  const firstValueMask = 0xFF >> length;
  if (((bytes[offset] ?? 0) & firstValueMask) !== firstValueMask) return false;
  for (let index = 1; index < length; index += 1) {
    if (bytes[offset + index] !== 0xFF) return false;
  }
  return true;
}

function readVintValue(bytes: Uint8Array, offset: number, length: number): number {
  const firstValueMask = 0xFF >> length;
  let value = (bytes[offset] ?? 0) & firstValueMask;
  for (let index = 1; index < length; index += 1) {
    value = value * 256 + (bytes[offset + index] ?? 0);
  }
  return value;
}

function readRawUint(bytes: Uint8Array): number {
  let value = 0;
  for (const byte of bytes) value = value * 256 + byte;
  return value;
}

function readUint(bytes: Uint8Array): number {
  return readRawUint(bytes);
}

function readInt16(bytes: Uint8Array, offset: number): number {
  const value = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
  return value >= 0x8000 ? value - 0x10000 : value;
}

function readFloat(bytes: Uint8Array): number {
  if (bytes.byteLength === 4) {
    return new DataView(bytes.buffer, bytes.byteOffset, 4).getFloat32(0, false);
  }
  if (bytes.byteLength === 8) {
    return new DataView(bytes.buffer, bytes.byteOffset, 8).getFloat64(0, false);
  }
  throw new MkvParseError("Unsupported float size.");
}

function decodeString(bytes: Uint8Array): string {
  return utf8Decoder.decode(bytes).replace(/\u0000+$/g, "").trim();
}
