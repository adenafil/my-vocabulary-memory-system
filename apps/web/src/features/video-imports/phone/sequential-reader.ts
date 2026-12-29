/**
 * Forward-only reading over a byte source in sequential chunks.
 *
 * Phone browsers handle one sequential read of a large file much faster than
 * thousands of tiny Blob.slice() round trips. This reader keeps a small unread
 * tail, asks the source for the next chunk only when parsing needs more bytes,
 * and discards skipped payloads without buffering them.
 */

const FALLBACK_CHUNK_SIZE = 1024 * 1024;

export interface ByteChunkSource {
  chunks(startOffset: number): AsyncIterable<Uint8Array>;
}

export function blobChunkSource(blob: Blob, fallbackChunkSize = FALLBACK_CHUNK_SIZE): ByteChunkSource {
  if (typeof blob.stream === "function") {
    return {
      chunks(startOffset) {
        return streamBlobChunks(blob.slice(startOffset));
      },
    };
  }

  return {
    chunks(startOffset) {
      return sliceBlobChunks(blob, startOffset, fallbackChunkSize);
    },
  };
}

async function* streamBlobChunks(blob: Blob): AsyncGenerator<Uint8Array> {
  const stream = blob.stream();
  const reader = stream.getReader();
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return;
      }
      if (value && value.byteLength > 0) yield value;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function* sliceBlobChunks(
  blob: Blob,
  startOffset: number,
  chunkSize: number,
): AsyncGenerator<Uint8Array> {
  let offset = startOffset;
  while (offset < blob.size) {
    const end = Math.min(blob.size, offset + chunkSize);
    const bytes = await readBlobBytes(blob.slice(offset, end));
    offset = end;
    if (bytes.byteLength > 0) yield bytes;
  }
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(new Uint8Array(reader.result));
      else reject(new Error("The file chunk could not be read."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The file chunk could not be read."));
    reader.readAsArrayBuffer(blob);
  });
}

export class SequentialReader {
  private readonly iterator: AsyncIterator<Uint8Array>;
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private eof = false;
  private cursor: number;

  constructor(
    source: ByteChunkSource,
    private readonly startOffset: number,
    private readonly limit: number,
  ) {
    this.cursor = startOffset;
    this.iterator = source.chunks(startOffset)[Symbol.asyncIterator]();
  }

  get position(): number {
    return this.cursor;
  }

  /** Returns up to `length` buffered bytes without consuming them. */
  async peek(length: number): Promise<Uint8Array> {
    await this.fill(length);
    return this.buffer.subarray(0, Math.min(length, this.buffer.byteLength));
  }

  /** Reads and consumes up to `length` bytes. */
  async read(length: number): Promise<Uint8Array> {
    if (length <= 0) return new Uint8Array(0);
    await this.fill(length);
    const count = Math.min(length, this.buffer.byteLength);
    if (count === 0) return new Uint8Array(0);
    const bytes = this.buffer.slice(0, count);
    this.consumeBuffered(count);
    return bytes;
  }

  /** Consumes bytes already returned by peek(). */
  advance(length: number): void {
    if (length <= 0) return;
    if (length > this.buffer.byteLength) {
      throw new Error("Cannot advance past buffered bytes.");
    }
    this.consumeBuffered(length);
  }

  /** Consumes bytes without keeping payloads in the buffer. */
  async skip(length: number): Promise<void> {
    let remaining = length;
    if (remaining <= 0) return;

    const buffered = Math.min(remaining, this.buffer.byteLength);
    if (buffered > 0) {
      this.consumeBuffered(buffered);
      remaining -= buffered;
    }

    while (remaining > 0) {
      const chunk = await this.pullChunk();
      if (!chunk) throw new Error("Unexpected end of file.");
      if (chunk.byteLength <= remaining) {
        remaining -= chunk.byteLength;
        this.cursor += chunk.byteLength;
      } else {
        this.cursor += remaining;
        this.buffer = chunk.subarray(remaining);
        remaining = 0;
      }
    }
  }

  async close(): Promise<void> {
    if (this.iterator.return) await this.iterator.return();
  }

  private consumeBuffered(length: number): void {
    this.cursor += length;
    this.buffer = this.buffer.subarray(length);
  }

  private async fill(length: number): Promise<void> {
    while (this.buffer.byteLength < length && !this.eof) {
      const chunk = await this.pullChunk();
      if (!chunk) break;
      this.buffer = concatBytes(this.buffer, chunk);
    }
  }

  private async pullChunk(): Promise<Uint8Array | null> {
    while (!this.eof) {
      const loadedEnd = this.cursor + this.buffer.byteLength;
      const room = this.limit - loadedEnd;
      if (room <= 0) {
        this.eof = true;
        return null;
      }
      const next = await this.iterator.next();
      if (next.done) {
        this.eof = true;
        return null;
      }
      const chunk = next.value;
      if (chunk.byteLength === 0) continue;
      return chunk.byteLength > room ? chunk.subarray(0, room) : chunk;
    }
    return null;
  }
}

function concatBytes(
  left: Uint8Array<ArrayBufferLike>,
  right: Uint8Array<ArrayBufferLike>,
): Uint8Array<ArrayBufferLike> {
  if (left.byteLength === 0) return right;
  const merged = new Uint8Array(left.byteLength + right.byteLength);
  merged.set(left, 0);
  merged.set(right, left.byteLength);
  return merged;
}
