/**
 * Random-access reads over a File without copying it into memory.
 *
 * The phone importer keeps the film on the device. Reading small ranges from
 * the File lets the MKV parser walk the container structure without handing
 * the whole film to WASM.
 */
export interface RandomAccessReader {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export class BlobReader implements RandomAccessReader {
  constructor(private readonly blob: Blob) {}

  get size(): number {
    return this.blob.size;
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    if (!Number.isFinite(offset) || !Number.isFinite(length) || offset < 0 || length < 0) {
      throw new Error("Invalid read range.");
    }
    if (length === 0 || offset >= this.blob.size) return new Uint8Array(0);

    const end = Math.min(this.blob.size, offset + length);
    const slice = this.blob.slice(offset, end);
    return new Uint8Array(await readBlobArray(slice));
  }
}

async function readBlobArray(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();

  // Older engines (and jsdom) only expose FileReader. Phones have
  // Blob.arrayBuffer, but the fallback keeps the reader testable and safe.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The file slice could not be read."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The file slice could not be read."));
    reader.readAsArrayBuffer(blob);
  });
}
