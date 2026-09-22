import type {
  ObjectMetadata,
  ObjectStorage,
  StoredObject,
} from "../../src/infrastructure/storage/object-storage";

type FakeStoredObject = {
  bytes: Uint8Array;
  metadata: ObjectMetadata;
};

export class FakeObjectStorage implements ObjectStorage {
  readonly objects = new Map<string, FakeStoredObject>();
  failPutAt: number | null = null;
  failDeleteAt: number | null = null;
  private putCount = 0;
  private deleteCount = 0;

  reset(): void {
    this.objects.clear();
    this.failPutAt = null;
    this.failDeleteAt = null;
    this.putCount = 0;
    this.deleteCount = 0;
  }

  async put(objectKey: string, bytes: Uint8Array, metadata: ObjectMetadata): Promise<void> {
    this.putCount += 1;
    if (this.failPutAt === this.putCount) throw new Error("Simulated object upload failure.");
    this.objects.set(objectKey, { bytes: bytes.slice(), metadata });
  }

  async get(objectKey: string): Promise<StoredObject> {
    const stored = this.objects.get(objectKey);
    if (!stored) throw new Error(`Object ${objectKey} does not exist.`);
    return {
      bytes: stored.bytes.slice(),
      contentType: stored.metadata.contentType,
      contentLength: stored.metadata.contentLength ?? stored.bytes.byteLength,
    };
  }

  async exists(objectKey: string): Promise<boolean> {
    return this.objects.has(objectKey);
  }

  async delete(objectKey: string): Promise<void> {
    this.deleteCount += 1;
    if (this.failDeleteAt === this.deleteCount) throw new Error("Simulated object deletion failure.");
    this.objects.delete(objectKey);
  }

  async createTemporaryReadUrl(objectKey: string, ttlSeconds: number): Promise<string> {
    if (!this.objects.has(objectKey)) throw new Error("Object does not exist.");
    return `https://storage.test/${encodeURIComponent(objectKey)}?ttl=${ttlSeconds}`;
  }
}
