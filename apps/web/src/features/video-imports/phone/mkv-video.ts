import { BlobReader, type RandomAccessReader } from "./random-access-reader";
import { blobChunkSource, SequentialReader } from "./sequential-reader";

/**
 * Builds a lightweight index of the video track straight from a Matroska
 * container. The payloads are skipped in one sequential pass; only byte
 * offsets, PTS values, and keyframe flags are kept. WebCodecs can then read
 * and decode just the GOPs that contain subtitle cues.
 */

const DEFAULT_TIMESTAMP_SCALE_NS = 1_000_000;
const MAX_ELEMENT_HEADER_BYTES = 12;
const MAX_BLOCK_HEADER_BYTES = 11;

const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  SEEK_HEAD: 0x114d9b74,
  SEEK: 0x4dbb,
  SEEK_ID: 0x53ab,
  SEEK_POSITION: 0x53ac,
  INFO: 0x1549a966,
  TIMESTAMP_SCALE: 0x2ad7b1,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_NUMBER: 0xd7,
  TRACK_TYPE: 0x83,
  CODEC_ID: 0x86,
  CODEC_PRIVATE: 0x63a2,
  TRACK_TIMECODE_SCALE: 0x23314f,
  FLAG_DEFAULT: 0x88,
  VIDEO: 0xe0,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  CLUSTER: 0x1f43b675,
  CLUSTER_TIMESTAMP: 0xe7,
  SIMPLE_BLOCK: 0xa3,
  BLOCK_GROUP: 0xa0,
  BLOCK: 0xa1,
  REFERENCE_BLOCK: 0xfb,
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
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

export type MkvVideoSample = {
  /** Absolute byte offset of the encoded frame inside the file. */
  offset: number;
  size: number;
  timestampUs: number;
  keyframe: boolean;
};

export type MkvVideoTrackInfo = {
  trackNumber: number;
  codecId: string;
  codecPrivate: Uint8Array | null;
  width: number | null;
  height: number | null;
  timecodeScaleFactor: number;
};

export type MkvVideoHeader = {
  track: MkvVideoTrackInfo;
  timestampScaleNs: number;
  segmentDataStart: number;
  segmentEnd: number;
  firstClusterOffset: number;
};

export type MkvVideoIndex = MkvVideoHeader & {
  samples: MkvVideoSample[];
};

export type WebCodecsVideoConfig = {
  codec: string;
  description?: Uint8Array;
  codedWidth: number;
  codedHeight: number;
};

type HeaderFields = {
  id: number;
  size: number | null;
  headerSize: number;
};

type ElementHeader = HeaderFields & { dataOffset: number };
type StreamHeader = ElementHeader;
type BlockHead = {
  trackNumber: number;
  blockTime: number;
  flags: number;
  headerLength: number;
};

type VideoStructure = {
  segmentDataStart: number;
  segmentEnd: number;
  timestampScaleNs: number;
  firstClusterOffset: number | null;
  track: MkvVideoTrackInfo | null;
};

type ParsedTrack = {
  trackNumber: number | null;
  trackType: number;
  codecId: string | null;
  codecPrivate: Uint8Array | null;
  width: number | null;
  height: number | null;
  flagDefault: boolean;
  timecodeScaleFactor: number;
};

class MkvVideoUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MkvVideoUnsupportedError";
  }
}

class MkvVideoParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MkvVideoParseError";
  }
}

const headerCache = new WeakMap<Blob, Promise<MkvVideoHeader>>();
const samplesCache = new WeakMap<Blob, Promise<MkvVideoSample[]>>();
const indexCache = new WeakMap<Blob, Promise<MkvVideoIndex>>();

export function readMkvVideoHeader(file: Blob): Promise<MkvVideoHeader> {
  const cached = headerCache.get(file);
  if (cached) return cached;
  const promise = scanMkvVideoHeader(file);
  headerCache.set(file, promise);
  void promise.catch(() => headerCache.delete(file));
  return promise;
}

export function readMkvVideoSamples(
  file: Blob,
  header: MkvVideoHeader,
): Promise<MkvVideoSample[]> {
  const cached = samplesCache.get(file);
  if (cached) return cached;
  const promise = scanMkvVideoSamples(file, header);
  samplesCache.set(file, promise);
  void promise.catch(() => samplesCache.delete(file));
  return promise;
}

export function readMkvVideoIndex(file: Blob): Promise<MkvVideoIndex> {
  const cached = indexCache.get(file);
  if (cached) return cached;
  const promise = (async () => {
    const header = await readMkvVideoHeader(file);
    const samples = await readMkvVideoSamples(file, header);
    return { ...header, samples };
  })();
  indexCache.set(file, promise);
  void promise.catch(() => indexCache.delete(file));
  return promise;
}

export function webCodecsConfigForVideoTrack(
  track: MkvVideoTrackInfo,
  fallbackWidth: number,
  fallbackHeight: number,
): WebCodecsVideoConfig | null {
  const codedWidth = track.width && track.width > 0 ? track.width : fallbackWidth;
  const codedHeight = track.height && track.height > 0 ? track.height : fallbackHeight;
  if (codedWidth <= 0 || codedHeight <= 0) return null;

  const codecPrivate = track.codecPrivate;
  switch (track.codecId) {
    case "V_MPEG4/ISO/AVC": {
      if (!codecPrivate || codecPrivate.byteLength < 4 || codecPrivate[0] !== 1) return null;
      const codec = `avc1.${hex2(codecPrivate[1]!)}${hex2(codecPrivate[2]!)}${hex2(codecPrivate[3]!)}`;
      return { codec, description: codecPrivate, codedWidth, codedHeight };
    }
    case "V_MPEGH/ISO/HEVC": {
      if (!codecPrivate) return null;
      const codec = hevcCodecString(codecPrivate);
      if (!codec) return null;
      return { codec, description: codecPrivate, codedWidth, codedHeight };
    }
    case "V_VP8":
      return { codec: "vp8", codedWidth, codedHeight };
    case "V_VP9":
      return { codec: "vp09.00.10.08", codedWidth, codedHeight };
    case "V_AV1": {
      if (!codecPrivate) return { codec: "av01.0.04M.08", codedWidth, codedHeight };
      if (codecPrivate.byteLength < 4) return null;
      const codec = av1CodecString(codecPrivate);
      if (!codec) return null;
      return { codec, description: codecPrivate, codedWidth, codedHeight };
    }
    default:
      return null;
  }
}

async function scanMkvVideoHeader(file: Blob): Promise<MkvVideoHeader> {
  const reader = new BlobReader(file);
  const structure = await readVideoStructure(reader);
  if (!structure.track) throw new MkvVideoUnsupportedError("This Matroska file has no video track.");
  if (structure.firstClusterOffset === null) {
    throw new MkvVideoParseError("This Matroska file has no video clusters.");
  }
  return {
    track: structure.track,
    timestampScaleNs: structure.timestampScaleNs,
    segmentDataStart: structure.segmentDataStart,
    segmentEnd: structure.segmentEnd,
    firstClusterOffset: structure.firstClusterOffset,
  };
}

async function scanMkvVideoSamples(
  file: Blob,
  header: MkvVideoHeader,
): Promise<MkvVideoSample[]> {
  const samples: MkvVideoSample[] = [];
  const reader = new SequentialReader(
    blobChunkSource(file),
    header.firstClusterOffset,
    header.segmentEnd,
  );
  try {
    await scanClusters(
      reader,
      header.timestampScaleNs,
      header.track,
      samples,
      header.segmentEnd,
    );
  } finally {
    await reader.close().catch(() => undefined);
  }

  if (samples.length === 0) {
    throw new MkvVideoParseError("No video samples were found in this Matroska file.");
  }
  return samples;
}

async function readVideoStructure(reader: RandomAccessReader): Promise<VideoStructure> {
  let cursor = 0;
  let segment: ElementHeader | null = null;
  while (cursor < reader.size) {
    const header = await readElementHeader(reader, cursor, reader.size);
    if (header.id === ID.SEGMENT) {
      segment = header;
      break;
    }
    if (header.size === null) throw new MkvVideoParseError("Invalid EBML header size.");
    cursor = header.dataOffset + header.size;
  }
  if (!segment) throw new MkvVideoParseError("This file is not a Matroska container.");

  const segmentDataStart = segment.dataOffset;
  const segmentEnd = segment.size === null
    ? reader.size
    : Math.min(reader.size, segment.dataOffset + segment.size);
  if (segmentEnd <= segmentDataStart) {
    throw new MkvVideoParseError("The Matroska segment is empty.");
  }

  let timestampScaleNs = DEFAULT_TIMESTAMP_SCALE_NS;
  let tracks: ParsedTrack[] | null = null;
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
        const trackOffset = segmentDataStart + trackPosition;
        const trackHeader = await readElementHeader(reader, trackOffset, segmentEnd);
        if (trackHeader.id === ID.TRACKS) tracks = await parseTracks(reader, trackHeader);
        if (tracks) break;
      }
      if (header.size === null) break;
      cursor = header.dataOffset + header.size;
      continue;
    }
    if (header.size === null) throw new MkvVideoParseError("Unknown-size top-level element.");
    const dataEnd = header.dataOffset + header.size;

    if (header.id === ID.INFO) {
      timestampScaleNs = await parseTimestampScale(reader, header);
    } else if (header.id === ID.TRACKS) {
      tracks = await parseTracks(reader, header);
    } else if (header.id === ID.SEEK_HEAD) {
      await parseSeekHead(reader, header, seekEntries);
    }

    if (tracks && firstClusterOffset !== null) break;
    cursor = dataEnd;
  }

  return {
    segmentDataStart,
    segmentEnd,
    timestampScaleNs,
    firstClusterOffset,
    track: pickVideoTrack(tracks ?? []),
  };
}

function pickVideoTrack(tracks: ParsedTrack[]): MkvVideoTrackInfo | null {
  const videoTracks = tracks.filter((track) =>
    track.trackType === TRACK_TYPE_VIDEO
    && track.trackNumber !== null
    && track.codecId !== null,
  );
  if (videoTracks.length === 0) return null;
  const track = videoTracks.find((candidate) => candidate.flagDefault) ?? videoTracks[0]!;
  return {
    trackNumber: track.trackNumber!,
    codecId: track.codecId!,
    codecPrivate: track.codecPrivate,
    width: track.width,
    height: track.height,
    timecodeScaleFactor: track.timecodeScaleFactor >= 0.01 ? track.timecodeScaleFactor : 1,
  };
}

async function parseTimestampScale(
  reader: RandomAccessReader,
  header: ElementHeader,
): Promise<number> {
  let timestampScaleNs = DEFAULT_TIMESTAMP_SCALE_NS;
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);
  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) throw new MkvVideoParseError("Info child has no size.");
    if (child.id === ID.TIMESTAMP_SCALE) {
      const value = readRawUint(await readExact(reader, child.dataOffset, child.size));
      if (value > 0) timestampScaleNs = value;
    }
    cursor = child.dataOffset + child.size;
  }
  return timestampScaleNs;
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
          seekPosition = readRawUint(await readExact(reader, sub.dataOffset, sub.size));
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
): Promise<ParsedTrack[]> {
  const tracks: ParsedTrack[] = [];
  let cursor = header.dataOffset;
  const end = header.dataOffset + (header.size ?? 0);
  while (cursor < end) {
    const entry = await readElementHeader(reader, cursor, end);
    if (entry.size === null) throw new MkvVideoParseError("Track entry has no size.");
    if (entry.id === ID.TRACK_ENTRY) tracks.push(await parseTrackEntry(reader, entry));
    cursor = entry.dataOffset + entry.size;
  }
  return tracks;
}

async function parseTrackEntry(
  reader: RandomAccessReader,
  entry: ElementHeader,
): Promise<ParsedTrack> {
  const track: ParsedTrack = {
    trackNumber: null,
    trackType: 0,
    codecId: null,
    codecPrivate: null,
    width: null,
    height: null,
    flagDefault: true,
    timecodeScaleFactor: 1,
  };
  let cursor = entry.dataOffset;
  const end = entry.dataOffset + (entry.size ?? 0);
  while (cursor < end) {
    const child = await readElementHeader(reader, cursor, end);
    if (child.size === null) throw new MkvVideoParseError("Track child has no size.");
    const childEnd = child.dataOffset + child.size;
    switch (child.id) {
      case ID.TRACK_NUMBER:
        track.trackNumber = readRawUint(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.TRACK_TYPE:
        track.trackType = readRawUint(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.CODEC_ID:
        track.codecId = decodeString(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.CODEC_PRIVATE:
        track.codecPrivate = await readExact(reader, child.dataOffset, child.size);
        break;
      case ID.FLAG_DEFAULT:
        track.flagDefault = readRawUint(await readExact(reader, child.dataOffset, child.size)) !== 0;
        break;
      case ID.TRACK_TIMECODE_SCALE:
        track.timecodeScaleFactor = readFloat(await readExact(reader, child.dataOffset, child.size));
        break;
      case ID.VIDEO: {
        let videoCursor = child.dataOffset;
        while (videoCursor < childEnd) {
          const videoChild = await readElementHeader(reader, videoCursor, childEnd);
          if (videoChild.size === null) throw new MkvVideoParseError("Video child has no size.");
          if (videoChild.id === ID.PIXEL_WIDTH) {
            track.width = readRawUint(await readExact(reader, videoChild.dataOffset, videoChild.size));
          } else if (videoChild.id === ID.PIXEL_HEIGHT) {
            track.height = readRawUint(await readExact(reader, videoChild.dataOffset, videoChild.size));
          }
          videoCursor = videoChild.dataOffset + videoChild.size;
        }
        break;
      }
      default:
        break;
    }
    cursor = childEnd;
  }
  return track;
}

async function scanClusters(
  reader: SequentialReader,
  timestampScaleNs: number,
  track: MkvVideoTrackInfo,
  samples: MkvVideoSample[],
  segmentEnd: number,
): Promise<void> {
  while (reader.position < segmentEnd) {
    const header = await consumeStreamHeader(reader, segmentEnd);
    if (header.id === ID.CLUSTER) {
      const unknownSize = header.size === null;
      const clusterEnd = unknownSize ? segmentEnd : header.dataOffset + header.size!;
      await scanCluster(reader, clusterEnd, unknownSize, timestampScaleNs, track, samples);
      continue;
    }
    await skipStreamElement(reader, header);
  }
}

async function scanCluster(
  reader: SequentialReader,
  clusterEnd: number,
  unknownSize: boolean,
  timestampScaleNs: number,
  track: MkvVideoTrackInfo,
  samples: MkvVideoSample[],
): Promise<void> {
  let clusterTimecode: number | null = null;
  while (reader.position < clusterEnd) {
    const header = await readStreamHeader(reader, clusterEnd);
    if (unknownSize && TOP_LEVEL_TERMINATORS.has(header.id)) return;
    reader.advance(header.headerSize);

    if (header.id === ID.CLUSTER_TIMESTAMP) {
      if (header.size === null) throw new MkvVideoUnsupportedError("Unknown-size cluster timestamp.");
      clusterTimecode = readRawUint(await readStreamExact(reader, header.size));
    } else if (header.id === ID.SIMPLE_BLOCK) {
      if (clusterTimecode === null) throw new MkvVideoParseError("Cluster block has no timestamp.");
      await readSimpleBlock(reader, header, clusterTimecode, timestampScaleNs, track, samples);
    } else if (header.id === ID.BLOCK_GROUP) {
      if (clusterTimecode === null) throw new MkvVideoParseError("Cluster block has no timestamp.");
      if (header.size === null) throw new MkvVideoUnsupportedError("Unknown-size block group.");
      await readBlockGroup(reader, header.dataOffset + header.size, clusterTimecode, timestampScaleNs, track, samples);
    } else {
      await skipStreamElement(reader, header);
    }
  }
}

async function readSimpleBlock(
  reader: SequentialReader,
  header: StreamHeader,
  clusterTimecode: number,
  timestampScaleNs: number,
  track: MkvVideoTrackInfo,
  samples: MkvVideoSample[],
): Promise<void> {
  if (header.size === null) throw new MkvVideoUnsupportedError("Unknown-size simple block.");
  if (header.size < 4) {
    await reader.skip(header.size);
    return;
  }
  const prefixLength = Math.min(MAX_BLOCK_HEADER_BYTES, header.size);
  const prefix = await readStreamExact(reader, prefixLength);
  const head = parseBlockHead(prefix, 0, prefixLength);
  const remaining = header.size - prefixLength;
  if (head.trackNumber !== track.trackNumber) {
    await reader.skip(remaining);
    return;
  }
  if (((head.flags & 0x06) >> 1) !== 0) {
    throw new MkvVideoUnsupportedError("Laced video blocks are not supported.");
  }
  const frameSize = header.size - head.headerLength;
  if (frameSize > 0) {
    samples.push({
      offset: header.dataOffset + head.headerLength,
      size: frameSize,
      timestampUs: ticksToMicroseconds(
        clusterTimecode + head.blockTime,
        timestampScaleNs,
        track.timecodeScaleFactor,
      ),
      keyframe: (head.flags & 0x80) !== 0,
    });
  }
  await reader.skip(remaining);
}

type PendingVideoBlock = {
  offset: number;
  size: number;
  blockTime: number;
};

async function readBlockGroup(
  reader: SequentialReader,
  end: number,
  clusterTimecode: number,
  timestampScaleNs: number,
  track: MkvVideoTrackInfo,
  samples: MkvVideoSample[],
): Promise<void> {
  let hasReferenceBlock = false;
  const pending: PendingVideoBlock[] = [];

  while (reader.position < end) {
    const child = await consumeStreamHeader(reader, end);
    if (child.id === ID.BLOCK) {
      if (child.size === null) throw new MkvVideoUnsupportedError("Unknown-size block.");
      if (child.size < 4) {
        await skipStreamElement(reader, child);
        continue;
      }
      const prefixLength = Math.min(MAX_BLOCK_HEADER_BYTES, child.size);
      const prefix = await readStreamExact(reader, prefixLength);
      const head = parseBlockHead(prefix, 0, prefixLength);
      const remaining = child.size - prefixLength;
      if (head.trackNumber !== track.trackNumber) {
        await reader.skip(remaining);
        continue;
      }
      if (((head.flags & 0x06) >> 1) !== 0) {
        throw new MkvVideoUnsupportedError("Laced video blocks are not supported.");
      }
      const frameSize = child.size - head.headerLength;
      if (frameSize > 0) {
        pending.push({
          offset: child.dataOffset + head.headerLength,
          size: frameSize,
          blockTime: head.blockTime,
        });
      }
      await reader.skip(remaining);
    } else if (child.id === ID.REFERENCE_BLOCK) {
      hasReferenceBlock = true;
      await skipStreamElement(reader, child);
    } else {
      await skipStreamElement(reader, child);
    }
  }

  for (const block of pending) {
    samples.push({
      offset: block.offset,
      size: block.size,
      timestampUs: ticksToMicroseconds(
        clusterTimecode + block.blockTime,
        timestampScaleNs,
        track.timecodeScaleFactor,
      ),
      keyframe: !hasReferenceBlock,
    });
  }
}

function ticksToMicroseconds(
  ticks: number,
  timestampScaleNs: number,
  timecodeScaleFactor: number,
): number {
  return Math.round((ticks * timestampScaleNs * timecodeScaleFactor) / 1_000);
}

function parseBlockHead(bytes: Uint8Array, offset: number, end: number): BlockHead {
  const trackLength = vintLength(bytes[offset] ?? 0);
  if (trackLength < 1 || trackLength > 8 || offset + trackLength + 3 > end) {
    throw new MkvVideoParseError("Block header is truncated.");
  }
  return {
    trackNumber: readVintValue(bytes, offset, trackLength),
    blockTime: readInt16(bytes, offset + trackLength),
    flags: bytes[offset + trackLength + 2] ?? 0,
    headerLength: trackLength + 3,
  };
}

async function readStreamHeader(reader: SequentialReader, limit: number): Promise<StreamHeader> {
  const remaining = limit - reader.position;
  if (remaining <= 0) throw new MkvVideoParseError("Unexpected end of container.");
  const bytes = await reader.peek(Math.min(MAX_ELEMENT_HEADER_BYTES, remaining));
  const header = parseHeader(bytes, 0, bytes.byteLength);
  const dataOffset = reader.position + header.headerSize;
  if (header.size !== null && dataOffset + header.size > limit) {
    throw new MkvVideoParseError("Element extends past its parent.");
  }
  return { ...header, dataOffset };
}

async function consumeStreamHeader(reader: SequentialReader, limit: number): Promise<StreamHeader> {
  const header = await readStreamHeader(reader, limit);
  reader.advance(header.headerSize);
  return header;
}

async function skipStreamElement(reader: SequentialReader, header: StreamHeader): Promise<void> {
  if (header.size === null) throw new MkvVideoUnsupportedError("Unknown-size element.");
  const remaining = header.dataOffset + header.size - reader.position;
  await reader.skip(Math.max(0, remaining));
}

async function readStreamExact(reader: SequentialReader, length: number): Promise<Uint8Array> {
  if (length <= 0) return new Uint8Array(0);
  const bytes = await reader.read(length);
  if (bytes.byteLength !== length) throw new MkvVideoParseError("Unexpected end of file.");
  return bytes;
}

async function readElementHeader(
  reader: RandomAccessReader,
  offset: number,
  limit: number,
): Promise<ElementHeader> {
  const available = Math.min(MAX_ELEMENT_HEADER_BYTES, limit - offset);
  if (available <= 0) throw new MkvVideoParseError("Unexpected end of the file.");
  const bytes = await readExact(reader, offset, available);
  const header = parseHeader(bytes, 0, bytes.length);
  const dataOffset = offset + header.headerSize;
  if (header.size !== null && dataOffset + header.size > limit) {
    throw new MkvVideoParseError("Element extends past its parent.");
  }
  return { ...header, dataOffset };
}

function parseHeader(bytes: Uint8Array, offset: number, limit: number): HeaderFields {
  const idLength = vintLength(bytes[offset] ?? 0);
  if (idLength < 1 || idLength > 4) throw new MkvVideoParseError("Invalid EBML element id.");
  if (offset + idLength + 1 > limit) throw new MkvVideoParseError("EBML element id is truncated.");

  const sizeLength = vintLength(bytes[offset + idLength] ?? 0);
  if (sizeLength < 1 || sizeLength > 8) throw new MkvVideoParseError("Invalid EBML element size.");
  if (offset + idLength + sizeLength > limit) throw new MkvVideoParseError("EBML element size is truncated.");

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
  if (bytes.byteLength !== length) throw new MkvVideoParseError("Unexpected end of the file.");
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
  const firstValueMask = 0xff >> length;
  if (((bytes[offset] ?? 0) & firstValueMask) !== firstValueMask) return false;
  for (let index = 1; index < length; index += 1) {
    if (bytes[offset + index] !== 0xff) return false;
  }
  return true;
}

function readVintValue(bytes: Uint8Array, offset: number, length: number): number {
  const firstValueMask = 0xff >> length;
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
  throw new MkvVideoParseError("Unsupported float size.");
}

function decodeString(bytes: Uint8Array): string {
  return utf8Decoder.decode(bytes).replace(/\u0000+$/g, "").trim();
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, "0").toUpperCase();
}

function hevcCodecString(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 13) return null;
  const profileSpace = ["", "A", "B", "C"][(bytes[1]! >> 6) & 0x03] ?? "";
  const tier = (bytes[1]! & 0x20) !== 0 ? "H" : "L";
  const profileIdc = bytes[1]! & 0x1f;
  const compatibility = reverseBits32(
    ((bytes[2]! << 24) | (bytes[3]! << 16) | (bytes[4]! << 8) | bytes[5]!) >>> 0,
  );
  const compatibilityHex = compatibility.toString(16).toUpperCase();

  let constraintEnd = 12;
  while (constraintEnd > 6 && bytes[constraintEnd - 1] === 0) constraintEnd -= 1;
  let constraintHex = "";
  for (let index = 6; index < constraintEnd; index += 1) {
    constraintHex += hex2(bytes[index]!);
  }

  const level = bytes[12]!;
  const suffix = constraintHex ? `.${constraintHex}` : "";
  return `hvc1.${profileSpace}${profileIdc}.${compatibilityHex}.${tier}${level}${suffix}`;
}

function reverseBits32(value: number): number {
  let result = 0;
  let remaining = value >>> 0;
  for (let index = 0; index < 32; index += 1) {
    result = ((result << 1) | (remaining & 1)) >>> 0;
    remaining >>>= 1;
  }
  return result;
}

function av1CodecString(bytes: Uint8Array): string | null {
  if ((bytes[0]! & 0x80) === 0 || (bytes[0]! & 0x7f) !== 1) return null;
  const profile = (bytes[1]! >> 5) & 0x07;
  const level = bytes[1]! & 0x1f;
  const tier = (bytes[2]! & 0x80) !== 0 ? "H" : "M";
  const highBitDepth = (bytes[2]! & 0x40) !== 0;
  const twelveBit = (bytes[2]! & 0x20) !== 0;
  const bitDepth = twelveBit ? 12 : highBitDepth ? 10 : 8;
  return `av01.${profile}.${String(level).padStart(2, "0")}${tier}.${String(bitDepth).padStart(2, "0")}`;
}
