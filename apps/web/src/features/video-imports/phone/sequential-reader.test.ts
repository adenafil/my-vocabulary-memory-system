import { describe, expect, test } from "vitest";
import { blobChunkSource, SequentialReader, type ByteChunkSource } from "./sequential-reader";

function chunkSource(data: Uint8Array, chunkSizes: number[]): ByteChunkSource {
  return {
    async *chunks(startOffset) {
      let offset = startOffset;
      let index = 0;
      while (offset < data.byteLength) {
        const size = chunkSizes[index % chunkSizes.length]!;
        const end = Math.min(data.byteLength, offset + size);
        yield data.slice(offset, end);
        offset = end;
        index += 1;
      }
    },
  };
}

describe("sequential reader", () => {
  test("peeks and reads across chunk boundaries", async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const reader = new SequentialReader(chunkSource(data, [2, 3, 1]), 0, data.byteLength);

    expect([...await reader.peek(4)]).toEqual([1, 2, 3, 4]);
    reader.advance(2);
    expect(reader.position).toBe(2);
    expect([...await reader.read(3)]).toEqual([3, 4, 5]);
    expect(reader.position).toBe(5);
    expect([...await reader.read(2)]).toEqual([6]);
    expect(await reader.read(1)).toHaveLength(0);
  });

  test("skips large payloads without retaining them", async () => {
    const data = Uint8Array.from({ length: 20 }, (_, index) => index + 1);
    const reader = new SequentialReader(chunkSource(data, [4, 4, 4]), 0, data.byteLength);

    await reader.skip(10);

    expect(reader.position).toBe(10);
    expect([...await reader.read(5)]).toEqual([11, 12, 13, 14, 15]);
  });

  test("never reads beyond its limit", async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const reader = new SequentialReader(chunkSource(data, [4]), 1, 5);

    expect([...await reader.peek(10)]).toEqual([2, 3, 4, 5]);
    expect([...await reader.read(10)]).toEqual([2, 3, 4, 5]);
    expect(reader.position).toBe(5);
  });

  test("falls back to sequential slices when Blob.stream is unavailable", async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const slices: Array<[number, number]> = [];
    const blob = {
      size: data.byteLength,
      slice(start = 0, end = data.byteLength) {
        slices.push([start, end]);
        const part = data.slice(start, end);
        return { arrayBuffer: async () => part.buffer };
      },
    } as unknown as Blob;
    const reader = new SequentialReader(blobChunkSource(blob, 2), 1, 6);

    expect([...await reader.read(10)]).toEqual([2, 3, 4, 5, 6]);
    expect(slices).toEqual([[1, 3], [3, 5], [5, 6]]);
  });

  test("uses the Blob stream when the browser provides one", async () => {
    const starts: number[] = [];
    let streamed = false;
    const stream = () => {
      streamed = true;
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
          controller.enqueue(new Uint8Array([4, 5, 6]));
          controller.close();
        },
      });
    };
    const blob = {
      size: 6,
      stream,
      slice(start: number) {
        starts.push(start);
        return { stream };
      },
    } as unknown as Blob;
    const reader = new SequentialReader(blobChunkSource(blob), 0, 6);

    expect([...await reader.read(6)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(streamed).toBe(true);
    expect(starts).toEqual([0]);
    await reader.close();
  });

  test("cancels a stream when reading stops early", async () => {
    let cancelled = false;
    const stream = () => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
      },
      cancel() {
        cancelled = true;
      },
    });
    const blob = {
      size: 100,
      stream,
      slice() {
        return { stream };
      },
    } as unknown as Blob;
    const reader = new SequentialReader(blobChunkSource(blob), 0, 100);

    expect([...await reader.read(3)]).toEqual([1, 2, 3]);
    await reader.close();
    expect(cancelled).toBe(true);
  });
});
