/**
 * Test-only Matroska writer. It produces just enough EBML for the direct
 * subtitle reader: an EBML header, a Segment with Info and Tracks, then
 * clusters containing SimpleBlocks and BlockGroups.
 */

const encoder = new TextEncoder();

export type FixtureTrack = {
  number: number;
  type: 1 | 2 | 17 | 32;
  codecId: string;
  language?: string;
  name?: string;
  default?: boolean;
  forced?: boolean;
  compression?: "zlib";
  codecPrivate?: Uint8Array;
  width?: number;
  height?: number;
  timecodeScale?: number;
};

export type FixtureBlock = {
  trackNumber: number;
  timeMs: number;
  payload: Uint8Array | string;
  /** When set, write a BlockGroup with this duration in milliseconds. */
  durationMs?: number;
  /** Mark a SimpleBlock as a keyframe. */
  keyframe?: boolean;
  /** Write a BlockGroup with a ReferenceBlock, making it a delta frame. */
  referenceBlock?: boolean;
  /** Lace the given frames into one block. */
  frames?: string[];
  /** Lacing scheme for `frames`; defaults to Xiph. */
  lacing?: "xiph" | "ebml";
};

export type MkvFixtureOptions = {
  tracks: FixtureTrack[];
  blocks: FixtureBlock[];
  durationMs?: number | null;
  timestampScaleNs?: number;
  /** Write clusters with the EBML unknown size, as streaming writers often do. */
  unknownClusterSize?: boolean;
};

const UNKNOWN_SIZE_BYTES = new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);

export function textBytes(value: string): Uint8Array {
  return encoder.encode(value);
}

export function buildMkv(options: MkvFixtureOptions): Uint8Array {
  const timestampScaleNs = options.timestampScaleNs ?? 1_000_000;
  const infoChildren = [
    element(0x2ad7b1, uintBytes(timestampScaleNs)),
  ];
  if (options.durationMs !== null && options.durationMs !== undefined) {
    const durationTicks = Math.round((options.durationMs * 1_000_000) / timestampScaleNs);
    infoChildren.push(element(0x4489, float64Bytes(durationTicks)));
  }

  const info = element(0x1549a966, concat(infoChildren));
  const tracks = element(0x1654ae6b, concat(options.tracks.map(trackEntry)));
  const clusters = buildClusters(options.blocks, timestampScaleNs, options.unknownClusterSize ?? false);
  const segment = element(0x18538067, concat([info, tracks, ...clusters]));
  const header = element(0x1a45dfa3, element(0x4282, textBytes("matroska")));

  return concat([header, segment]);
}

function buildClusters(
  blocks: FixtureBlock[],
  timestampScaleNs: number,
  unknownSize: boolean,
): Uint8Array[] {
  const groups = new Map<number, FixtureBlock[]>();
  for (const block of blocks) {
    const clusterMs = Math.floor(block.timeMs / 5_000) * 5_000;
    const group = groups.get(clusterMs);
    if (group) group.push(block);
    else groups.set(clusterMs, [block]);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([clusterMs, groupBlocks]) => {
      const clusterTicks = Math.round((clusterMs * 1_000_000) / timestampScaleNs);
      const children = [element(0xe7, uintBytes(clusterTicks))];
      for (const block of groupBlocks) {
        children.push(blockElement(block, clusterMs, timestampScaleNs));
      }
      const payload = concat(children);
      if (unknownSize) {
        return concat([minimalBytes(0x1f43b675), UNKNOWN_SIZE_BYTES, payload]);
      }
      return element(0x1f43b675, payload);
    });
}

function blockElement(block: FixtureBlock, clusterMs: number, timestampScaleNs: number): Uint8Array {
  const relativeTicks = Math.round(((block.timeMs - clusterMs) * 1_000_000) / timestampScaleNs);
  const frames = block.frames?.map(textBytes);
  const lacing = block.lacing ?? "xiph";
  const payload = frames
    ? lacedPayload(frames, lacing)
    : typeof block.payload === "string"
      ? textBytes(block.payload)
      : block.payload;
  const flags = (frames ? (lacing === "ebml" ? 0x06 : 0x02) : 0)
    | (block.keyframe ? 0x80 : 0);
  const blockBytes = blockPayload(block.trackNumber, relativeTicks, payload, flags);

  if (block.durationMs !== undefined || block.referenceBlock) {
    const children = [element(0xa1, blockBytes)];
    if (block.durationMs !== undefined) {
      const durationTicks = Math.round((block.durationMs * 1_000_000) / timestampScaleNs);
      children.push(element(0x9b, uintBytes(durationTicks)));
    }
    if (block.referenceBlock) children.push(element(0xfb, uintBytes(1)));
    return element(0xa0, concat(children));
  }
  return element(0xa3, blockBytes);
}

function blockPayload(trackNumber: number, relativeTicks: number, payload: Uint8Array, flags: number): Uint8Array {
  const time = new Uint8Array(2);
  new DataView(time.buffer).setInt16(0, relativeTicks, false);
  return concat([
    vintBytes(trackNumber),
    time,
    new Uint8Array([flags]),
    payload,
  ]);
}

function lacedPayload(frames: Uint8Array[], lacing: "xiph" | "ebml"): Uint8Array {
  const count = new Uint8Array([frames.length - 1]);
  const sizes: number[] = [];
  if (lacing === "xiph") {
    for (let index = 0; index < frames.length - 1; index += 1) {
      let remaining = frames[index]!.byteLength;
      while (remaining >= 255) {
        sizes.push(255);
        remaining -= 255;
      }
      sizes.push(remaining);
    }
  } else {
    let previous = 0;
    for (let index = 0; index < frames.length - 1; index += 1) {
      const size = frames[index]!.byteLength;
      if (index === 0) {
        sizes.push(...vintSizeBytes(size));
      } else {
        const difference = size - previous;
        const bias = 2 ** 6 - 1;
        if (difference + bias < 0 || difference + bias >= 0x7f) {
          throw new Error("Fixture EBML lacing only supports one-byte signed sizes.");
        }
        sizes.push(0x80 | (difference + bias));
      }
      previous = size;
    }
  }
  return concat([count, new Uint8Array(sizes), ...frames]);
}

function vintSizeBytes(value: number): number[] {
  if (value < 0 || value >= 0x7f) throw new Error(`Unsupported fixture VINT: ${value}`);
  return [0x80 | value];
}

function trackEntry(track: FixtureTrack): Uint8Array {
  const children = [
    element(0xd7, uintBytes(track.number)),
    element(0x83, uintBytes(track.type)),
    element(0x86, textBytes(track.codecId)),
  ];
  if (track.language !== undefined) children.push(element(0x22b59c, textBytes(track.language)));
  if (track.name !== undefined) children.push(element(0x536e, textBytes(track.name)));
  if (track.default !== undefined) children.push(element(0x88, uintBytes(track.default ? 1 : 0)));
  if (track.forced !== undefined) children.push(element(0x55aa, uintBytes(track.forced ? 1 : 0)));
  if (track.compression === "zlib") {
    children.push(element(0x6d80, element(0x6240, element(0x5034, element(0x4254, uintBytes(0))))));
  }
  if (track.codecPrivate) children.push(element(0x63a2, track.codecPrivate));
  if (track.timecodeScale !== undefined) {
    children.push(element(0x23314f, float64Bytes(track.timecodeScale)));
  }
  if (track.width !== undefined || track.height !== undefined) {
    const videoChildren: Uint8Array[] = [];
    if (track.width !== undefined) videoChildren.push(element(0xb0, uintBytes(track.width)));
    if (track.height !== undefined) videoChildren.push(element(0xba, uintBytes(track.height)));
    children.push(element(0xe0, concat(videoChildren)));
  }
  return element(0xae, concat(children));
}

function element(id: number, payload: Uint8Array): Uint8Array {
  return concat([minimalBytes(id), sizeBytes(payload.byteLength), payload]);
}

function sizeBytes(value: number): Uint8Array {
  if (value < 0x7f) return new Uint8Array([0x80 | value]);
  if (value < 0x3fff) return new Uint8Array([0x40 | (value >> 8), value & 0xff]);
  if (value < 0x1fffff) {
    return new Uint8Array([0x20 | (value >> 16), (value >> 8) & 0xff, value & 0xff]);
  }
  if (value < 0x0fffffff) {
    return new Uint8Array([
      0x10 | (value >> 24),
      (value >> 16) & 0xff,
      (value >> 8) & 0xff,
      value & 0xff,
    ]);
  }
  throw new Error("Fixture is too large for this writer.");
}

function vintBytes(value: number): Uint8Array {
  if (value < 1 || value >= 0x7f) throw new Error(`Unsupported fixture track number: ${value}`);
  return new Uint8Array([0x80 | value]);
}

function uintBytes(value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Unsupported fixture integer: ${value}`);
  if (value === 0) return new Uint8Array([0]);
  const bytes: number[] = [];
  let remaining = value;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  }
  return new Uint8Array(bytes);
}

function float64Bytes(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, false);
  return bytes;
}

function minimalBytes(value: number): Uint8Array {
  return uintBytes(value);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}
