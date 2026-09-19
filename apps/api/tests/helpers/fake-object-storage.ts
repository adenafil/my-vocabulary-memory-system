import type {
  ObjectMetadata,
  ObjectStorage,
} from "../../src/infrastructure/storage/object-storage";

type StoredObject = {
  bytes: Uint8Array;
  metadata: ObjectMetadata;
};

export class FakeObjectStorage implements ObjectStorage {
  readonly objects = new Map<string, StoredObject>();
  failPutAt: number | null = null;
  private putCount = 0;

  reset(): void {
    this.objects.clear();
    this.failPutAt = null;
    this.putCount = 0;
  }

  async put(objectKey: string, bytes: Uint8Array, metadata: ObjectMetadata): Promise<void> {
    this.putCount += 1;
    if (this.failPutAt === this.putCount) throw new Error("Simulated object upload failure.");
    this.objects.set(objectKey, { bytes: bytes.slice(), metadata });
  }

  async exists(objectKey: string): Promise<boolean> {
    return this.objects.has(objectKey);
  }

  async delete(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  async createTemporaryReadUrl(objectKey: string, ttlSeconds: number): Promise<string> {
    if (!this.objects.has(objectKey)) throw new Error("Object does not exist.");
    return `https://storage.test/${encodeURIComponent(objectKey)}?ttl=${ttlSeconds}`;
  }
}
